import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import type { SourceRef } from "../db/schema";
import { getQuote, getBars, getMacroSeries, macroFreshness } from "../services/market";
import { getValuationView, getPeerValuations, metricCards } from "../services/fundamentals";
import { getIndicators, getDrawdownAnalysis } from "../services/risk";
import { listEvents, getEvent } from "../services/news";
import { getPortfolioState } from "../services/strategy";
import { performance as perf } from "../calc/market";
import { lastJob } from "../services/jobs";
import { pctChange } from "../calc/valuation";

const r1 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
const bn = (n: number | null | undefined) => (n == null ? null : Math.round(n / 1e7) / 100); // billions, 2dp

/**
 * Retrieval layer: gathers only stored, sourced data and labels freshness. The model never fetches
 * data itself and is told to use nothing outside this object.
 */
export async function buildContext(opts: { focusEventId?: number } = {}) {
  const sources: SourceRef[] = [];
  const addSource = (ref: Omit<SourceRef, "id">) => {
    const existing = sources.find((x) => x.url && x.url === ref.url && x.title === ref.title);
    if (existing) return existing.id;
    const id = `S${sources.length + 1}`;
    sources.push({ id, ...ref });
    return id;
  };
  const gaps: string[] = [];
  const jobState = async (job: string, label: string) => {
    const j = await lastJob(job);
    if (!j) return `${label} has never been run yet`;
    return `${label} last ran ${j.finishedAt?.toISOString() ?? j.startedAt.toISOString()} with status "${j.status}"${j.message && j.status !== "success" ? ` (${j.message.slice(0, 160)})` : ""}`;
  };

  const quote = await getQuote("NVDA");
  const daily = (await getBars("NVDA", "1day", 400)).map((b) => ({ ts: b.ts, close: b.close }));
  let quoteCtx = null;
  if (quote) {
    const src = addSource({ title: `NVDA quote (${quote.source})`, publisher: quote.source, publishedAt: quote.asOf.toISOString() });
    quoteCtx = { sourceId: src, priceUsd: quote.price, dailyChangePct: r1(quote.changePct), freshness: quote.freshness.label, priceTimestamp: quote.asOf.toISOString(), marketSession: quote.marketStatus.session };
    if (quote.freshness.state === "stale") gaps.push("The latest NVDA price is stale.");
  } else gaps.push(`No current NVDA price available. ${await jobState("quotes", "The quotes job")}.`);
  const p = daily.length ? perf(daily, quote?.price ?? null) : null;
  if (!daily.length) gaps.push(`No price history stored. ${await jobState("history", "The price history job")}.`);

  const dd = await getDrawdownAnalysis();

  const { view, valuation, history } = await getValuationView(quote?.price ?? null);
  const cards = metricCards(view);
  const qs = view.quarters.slice(-6);
  let fundSrc: string | null = null;
  const lastQ = view.quarters[view.quarters.length - 1];
  if (lastQ) fundSrc = addSource({ title: `NVIDIA financial statements via SEC EDGAR (latest FY${lastQ.fiscalYear} Q${lastQ.fiscalQuarter}, filed ${lastQ.meta.revenue?.filedAt ?? "?"})`, url: lastQ.meta.revenue?.sourceUrl ?? null, publisher: "SEC EDGAR", publishedAt: lastQ.meta.revenue?.filedAt ?? null });
  else gaps.push(`No fundamentals from SEC EDGAR yet. ${await jobState("fundamentals", "The fundamentals job")}.`);
  const dcMeta = lastQ?.meta.datacenter_revenue;
  const dcSrc = dcMeta ? addSource({ title: `Data Center revenue (${dcMeta.source === "manual" ? "entered manually" : "parsed from earnings release"})`, url: dcMeta.sourceUrl, publisher: dcMeta.source, publishedAt: dcMeta.filedAt }) : null;
  if (!dcMeta) gaps.push("Data Center segment revenue not available.");

  const fundamentals = qs.map((q, idx) => {
    const all = view.quarters;
    const i = all.length - qs.length + idx;
    const v = q.values;
    return {
      period: `FY${q.fiscalYear} Q${q.fiscalQuarter}`,
      periodEnd: q.periodEnd,
      revenueBn: bn(v.revenue),
      revenueYoYPct: r1(pctChange(v.revenue, all[i - 4]?.values.revenue)),
      dataCenterRevenueBn: bn(v.datacenter_revenue),
      grossMarginPct: v.gross_profit != null && v.revenue ? r1((v.gross_profit / v.revenue) * 100) : null,
      operatingMarginPct: v.operating_income != null && v.revenue ? r1((v.operating_income / v.revenue) * 100) : null,
      netIncomeBn: bn(v.net_income),
      epsDiluted: v.eps_diluted ?? null,
      freeCashFlowBn: v.operating_cash_flow != null && v.capex != null ? bn(v.operating_cash_flow - v.capex) : null,
      inventoryBn: bn(v.inventory),
      receivablesBn: bn(v.receivables),
      derivedFields: Object.entries(q.derived).filter(([, d]) => d).map(([k]) => k),
    };
  });
  const peList = history.map((h) => h.pe).sort((a, b) => a - b);
  const valuationCtx = {
    sourceIds: [fundSrc, quoteCtx?.sourceId].filter(Boolean),
    trailingPE: r1(valuation.trailingPE),
    priceToSales: r1(valuation.priceToSales),
    evToEbitda: r1(valuation.evToEbitda),
    fcfYieldPct: r1(valuation.fcfYieldPct),
    forwardPE: null,
    forwardPENote: "Not available: no reliable analyst estimate source configured.",
    historicalTrailingPEMedian: peList.length ? r1(peList[Math.floor(peList.length / 2)]) : null,
    historicalTrailingPERange: peList.length ? [r1(peList[0]), r1(peList[peList.length - 1])] : null,
    missingInputs: valuation.missing,
  };
  const peers = await getPeerValuations();

  const macro = await getMacroSeries(["DGS10", "VIXCLS", "NASDAQCOM", "SP500"], 60);
  const last = (id: string) => macro[id]?.[macro[id].length - 1];
  const macroSrc = macro.DGS10 ? addSource({ title: "FRED daily series (10Y yield, VIX, Nasdaq, S&P 500)", url: "https://fred.stlouisfed.org", publisher: "FRED", publishedAt: last("DGS10")?.date ?? null }) : null;
  const macroCtx = macroSrc
    ? {
        sourceId: macroSrc,
        freshness: macroFreshness(macro.DGS10).label,
        us10yYieldPct: last("DGS10")?.value ?? null,
        vix: last("VIXCLS")?.value ?? null,
        nasdaq1mChangePct: macro.NASDAQCOM?.length ? r1(pctChange(last("NASDAQCOM")?.value, macro.NASDAQCOM.find((o) => Date.parse(o.date) >= Date.now() - 31 * 86_400_000)?.value)) : null,
      }
    : null;
  if (!macroCtx) gaps.push(`No macro data (FRED) available. ${await jobState("macro", "The macro job")}.`);

  const indicators = (await getIndicators()).map((i) => ({ name: i.name, group: i.group, status: i.status, latest: i.latestValue, previous: i.previousValue, dataDate: i.dataDate, auto: i.isAuto, notes: i.notes }));

  const events = await listEvents({ days: 14 }, 25);
  const newsCtx = events.map((e) => {
    const top = e.articles[0];
    const id = addSource({ title: e.title, url: top?.url ?? null, publisher: [...new Set(e.articles.map((a) => a.publisher))].slice(0, 3).join(", "), publishedAt: e.lastPublishedAt.toISOString() });
    return { sourceId: id, title: e.title, date: e.lastPublishedAt.toISOString().slice(0, 10), category: e.category, importance: e.importance, verification: e.verification, primarySource: e.hasPrimarySource, articleCount: e.articleCount, aiSummary: e.aiSummary, excerpt: e.aiSummary ? undefined : top?.originalSummary?.slice(0, 300) };
  });
  if (!events.length) gaps.push(`No news events retrieved in the last 14 days. ${await jobState("news", "The news job")}.`);
  let focus = null;
  if (opts.focusEventId) {
    const ev = await getEvent(opts.focusEventId);
    if (ev) {
      const id = addSource({ title: ev.title, url: ev.articles[0]?.url ?? null, publisher: ev.articles.map((a) => a.publisher).join(", "), publishedAt: ev.lastPublishedAt.toISOString() });
      focus = { sourceId: id, title: ev.title, verification: ev.verification, aiSummary: ev.aiSummary, whyItMatters: ev.whyItMatters, articles: ev.articles.map((a) => ({ headline: a.title, publisher: a.publisher, date: a.publishedAt.toISOString(), excerpt: a.originalSummary?.slice(0, 500) })) };
    }
  }

  const ps = await getPortfolioState();
  const strategyCtx = ps.strategy
    ? {
        currency: ps.strategy.currency,
        totalBudget: ps.strategy.totalBudget,
        investedInPlan: Math.round(ps.budget?.investedInStrategy ?? 0),
        remainingBudget: Math.round(ps.budget?.remainingBudget ?? 0),
        minCashReserve: ps.strategy.minCashReserve,
        referencePriceUsd: ps.strategy.referencePrice,
        referencePriceDate: ps.strategy.referencePriceAt?.toISOString().slice(0, 10) ?? null,
        stages: ps.stages.map((st) => ({ name: st.name, status: st.status, plannedEur: st.plannedAmount, investedEur: Math.round(st.actual), trigger: st.triggerType, reviewLevelUsd: st.triggerLevel ? r1(st.triggerLevel) : null, conditionMet: st.conditionMet, condition: st.fundamentalCondition })),
        nextStage: ps.nextStage?.name ?? null,
        position: { shares: ps.position.shares, avgPriceUsd: r1(ps.position.avgPriceUsd), unrealizedReturnPct: r1(ps.position.returnPct) },
        exposure: { directPct: r1(ps.exposure.directPct), indirectViaEtfsPct: r1(ps.exposure.indirectPct), totalPct: r1(ps.exposure.totalPct), guideline: `${ps.settings.targetAllocationMinPct}-${ps.settings.targetAllocationMaxPct}% direct; warning above ${ps.settings.concentrationWarningPct}%`, level: ps.exposure.level },
        reviewDue: ps.reviewDue,
      }
    : null;

  const db = await getDb();
  const [prev] = await db.select().from(s.aiAssessments).where(eq(s.aiAssessments.kind, "outlook")).orderBy(desc(s.aiAssessments.createdAt)).limit(1);
  const previous = prev
    ? { id: prev.id, date: prev.createdAt.toISOString(), outlook: prev.outlook, riskLevel: prev.riskLevel, thesisStatus: prev.thesisStatus, strategyAction: prev.strategyAction, headline: (prev.payload as { headline?: string }).headline, reasons: (prev.payload as { reasons?: string[] }).reasons }
    : null;

  const context = {
    generatedAt: new Date().toISOString(),
    quote: quoteCtx,
    performancePct: p ? { week: r1(p.week), month: r1(p.month), threeMonth: r1(p.threeMonth), ytd: r1(p.ytd), year: r1(p.year) } : null,
    drawdown: { fromAllTimeHighPct: r1(dd.currentFromAth), from52wHighPct: r1(dd.currentFrom52w), lastMonth: dd.diag1m.explanation, last3Months: dd.diag3m.explanation, pastEpisodes: dd.episodes.slice(0, 6).map((e) => ({ peak: e.peakDate.toISOString().slice(0, 10), trough: e.troughDate.toISOString().slice(0, 10), declinePct: r1(e.declinePct), recoveryDays: e.recoveryDays })) },
    fundamentals: { sourceIds: [fundSrc, dcSrc].filter(Boolean), quarters: fundamentals, flags: cards.filter((c) => c.flag).map((c) => c.flag) },
    valuation: valuationCtx,
    peers: peers.map((x) => ({ symbol: x.symbol, trailingPE: r1(x.trailingPE), priceToSales: r1(x.priceToSales) })),
    macro: macroCtx,
    riskIndicators: indicators,
    news: newsCtx,
    focusEvent: focus,
    investorStrategy: strategyCtx,
    previousAssessment: previous,
    dataGaps: gaps,
  };
  const dataAsOf = quote?.asOf ?? view.lastRetrievedAt ?? null;
  return { context, sources, dataAsOf, previousId: prev?.id ?? null, previous: prev ?? null };
}

export function filterSources(ids: string[], sources: SourceRef[]) {
  const valid = new Set(sources.map((s) => s.id));
  const kept = [...new Set(ids)].filter((id) => valid.has(id));
  return { refs: sources.filter((s) => kept.includes(s.id)), dropped: ids.length - kept.length };
}
