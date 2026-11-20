import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { secCompanyFacts, secRecentFilings, secFilingIndex, secFetchText, parseDataCenterRevenue, NVDA_CIK } from "../providers/sec";
import { parseCompanyFacts, filingUrl } from "../providers/sec-parse";
import { markSource } from "./sources";
import { errMsg } from "../providers/http";
import { computeValuation, historicalPE, pctChange, type QuarterRow } from "../calc/valuation";
import type { JobResult } from "./jobs";

export const PEER_CIKS: Record<string, number> = { AMD: 2488, AVGO: 1730168, INTC: 50863 };

export async function storeParsed(symbol: string, cik: number, rows: ReturnType<typeof parseCompanyFacts>) {
  const db = await getDb();
  const now = new Date();
  const values = rows.map((r) => ({
    symbol,
    metric: r.metric,
    periodType: r.periodType,
    fiscalYear: r.fiscalYear,
    fiscalQuarter: r.fiscalQuarter,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    value: r.value,
    unit: r.unit,
    derived: r.derived,
    source: "sec_edgar",
    sourceUrl: filingUrl(cik, r.accn),
    form: r.form,
    filedAt: r.filedAt,
    retrievedAt: now,
    note: r.note ?? null,
  }));
  for (let i = 0; i < values.length; i += 400) {
    await db
      .insert(s.financialMetrics)
      .values(values.slice(i, i + 400))
      .onConflictDoUpdate({
        target: [s.financialMetrics.symbol, s.financialMetrics.metric, s.financialMetrics.periodType, s.financialMetrics.periodEnd, s.financialMetrics.source],
        set: { value: sql`excluded.value`, fiscalYear: sql`excluded.fiscal_year`, fiscalQuarter: sql`excluded.fiscal_quarter`, derived: sql`excluded.derived`, sourceUrl: sql`excluded.source_url`, form: sql`excluded.form`, filedAt: sql`excluded.filed_at`, retrievedAt: now, note: sql`excluded.note` },
      });
  }
  return values.length;
}

export async function refreshFundamentals(opts: { peers?: boolean } = {}): Promise<JobResult> {
  let n = 0;
  const errors: string[] = [];
  try {
    const facts = await secCompanyFacts(NVDA_CIK);
    n += await storeParsed("NVDA", NVDA_CIK, parseCompanyFacts(facts));
    await markSource("sec_companyfacts", { ok: true });
  } catch (e) {
    await markSource("sec_companyfacts", { ok: false, error: e });
    return { items: 0, status: "error", message: errMsg(e) };
  }
  try {
    n += await refreshDataCenterFromReleases();
  } catch (e) {
    errors.push(`Data Center parsing: ${errMsg(e)}`);
  }
  if (opts.peers !== false) {
    for (const [sym, cik] of Object.entries(PEER_CIKS)) {
      try {
        n += await storeParsed(sym, cik, parseCompanyFacts(await secCompanyFacts(cik)));
      } catch (e) {
        errors.push(`${sym}: ${errMsg(e)}`);
      }
    }
  }
  return { items: n, status: errors.length ? "partial" : "success", message: errors.join(" | ") || undefined };
}

/** Finds earnings 8-Ks (Item 2.02), opens the press-release exhibit and extracts Data Center revenue. */
async function refreshDataCenterFromReleases(limit = 8): Promise<number> {
  const db = await getDb();
  const filings = (await secRecentFilings(NVDA_CIK)).filter((f) => f.form === "8-K" && f.items.includes("2.02")).slice(0, limit);
  await markSource("sec_filings", { ok: true });
  const quarters = await db
    .select({ periodEnd: s.financialMetrics.periodEnd, fy: s.financialMetrics.fiscalYear, fq: s.financialMetrics.fiscalQuarter })
    .from(s.financialMetrics)
    .where(and(eq(s.financialMetrics.symbol, "NVDA"), eq(s.financialMetrics.metric, "revenue"), eq(s.financialMetrics.periodType, "quarter")))
    .orderBy(desc(s.financialMetrics.periodEnd));
  const existing = new Set(
    (await db.select({ u: s.financialMetrics.sourceUrl }).from(s.financialMetrics).where(and(eq(s.financialMetrics.metric, "datacenter_revenue"), eq(s.financialMetrics.source, "earnings_release")))).map((r) => r.u),
  );
  let n = 0;
  for (const f of filings) {
    const docs = await secFilingIndex(NVDA_CIK, f.accession);
    const ex = docs.find((d) => /ex-?99[._-]?1|ex991|exhibit991/i.test(d.name) && /\.htm/.test(d.name)) ?? docs.find((d) => /\.htm/.test(d.name) && /99/.test(d.name));
    if (!ex || existing.has(ex.url)) continue;
    const value = parseDataCenterRevenue(await secFetchText(ex.url));
    if (value == null) continue;
    // The release reports the most recent quarter that ended before the filing date.
    const q = quarters.find((q) => q.periodEnd < f.filingDate && Date.parse(f.filingDate) - Date.parse(q.periodEnd) < 75 * 86_400_000);
    if (!q || q.fq == null) continue;
    await db
      .insert(s.financialMetrics)
      .values({ symbol: "NVDA", metric: "datacenter_revenue", periodType: "quarter", fiscalYear: q.fy, fiscalQuarter: q.fq, periodEnd: q.periodEnd, value, unit: "USD", source: "earnings_release", sourceUrl: ex.url, form: "8-K", filedAt: f.filingDate, note: "Parsed from the earnings press release (exhibit 99.1). Verify against the release if it looks off." })
      .onConflictDoUpdate({ target: [s.financialMetrics.symbol, s.financialMetrics.metric, s.financialMetrics.periodType, s.financialMetrics.periodEnd, s.financialMetrics.source], set: { value, sourceUrl: ex.url, retrievedAt: new Date() } });
    n++;
  }
  return n;
}

export async function addManualMetric(input: { metric: string; fiscalYear: number; fiscalQuarter: number; periodEnd: string; value: number; sourceUrl: string; note?: string }) {
  const db = await getDb();
  await db
    .insert(s.financialMetrics)
    .values({ symbol: "NVDA", metric: input.metric, periodType: "quarter", fiscalYear: input.fiscalYear, fiscalQuarter: input.fiscalQuarter, periodEnd: input.periodEnd, value: input.value, unit: "USD", source: "manual", sourceUrl: input.sourceUrl, note: input.note ?? "Entered manually" })
    .onConflictDoUpdate({ target: [s.financialMetrics.symbol, s.financialMetrics.metric, s.financialMetrics.periodType, s.financialMetrics.periodEnd, s.financialMetrics.source], set: { value: input.value, sourceUrl: input.sourceUrl, note: input.note ?? "Entered manually", retrievedAt: new Date() } });
}

// ---------------------------------------------------------------- read model

export type MetricMeta = { source: string; sourceUrl: string | null; derived: boolean; note: string | null; filedAt: string | null };

export type FundamentalsView = {
  quarters: (QuarterRow & { meta: Record<string, MetricMeta> })[];
  annual: QuarterRow[];
  instants: { sharesOutstanding: number | null; sharesAsOf: string | null };
  lastRetrievedAt: Date | null;
  lastFiledAt: string | null;
};

const SOURCE_PRIORITY: Record<string, number> = { sec_edgar: 0, earnings_release: 1, manual: 2 };

export async function getFundamentals(symbol = "NVDA"): Promise<FundamentalsView> {
  const db = await getDb();
  const rows = await db.select().from(s.financialMetrics).where(eq(s.financialMetrics.symbol, symbol)).orderBy(asc(s.financialMetrics.periodEnd));
  const qMap = new Map<string, QuarterRow & { meta: Record<string, MetricMeta> }>();
  const aMap = new Map<number, QuarterRow>();
  let sharesOutstanding: number | null = null;
  let sharesAsOf: string | null = null;
  let lastRetrievedAt: Date | null = null;
  let lastFiledAt: string | null = null;

  const keyFor = (fy: number, fq: number) => `${fy}-${fq}`;
  // instants are attached to quarters via fiscal labels
  for (const r of rows) {
    if (!lastRetrievedAt || r.retrievedAt > lastRetrievedAt) lastRetrievedAt = r.retrievedAt;
    if (r.filedAt && (!lastFiledAt || r.filedAt > lastFiledAt)) lastFiledAt = r.filedAt;
    if (r.metric === "shares_outstanding") {
      if (!sharesAsOf || r.periodEnd > sharesAsOf) {
        sharesOutstanding = r.value;
        sharesAsOf = r.periodEnd;
      }
      continue;
    }
    if (r.periodType === "annual") {
      const a = aMap.get(r.fiscalYear) ?? { fiscalYear: r.fiscalYear, fiscalQuarter: 0, periodEnd: r.periodEnd, values: {}, derived: {} };
      a.values[r.metric] = r.value;
      aMap.set(r.fiscalYear, a);
      continue;
    }
    if (r.fiscalQuarter == null) continue;
    const k = keyFor(r.fiscalYear, r.fiscalQuarter);
    const q = qMap.get(k) ?? { fiscalYear: r.fiscalYear, fiscalQuarter: r.fiscalQuarter, periodEnd: r.periodEnd, values: {}, derived: {}, meta: {} };
    if (r.periodType === "quarter" && r.periodEnd > q.periodEnd) q.periodEnd = r.periodEnd;
    const cur = q.meta[r.metric];
    if (!cur || (SOURCE_PRIORITY[r.source] ?? 9) <= (SOURCE_PRIORITY[cur.source] ?? 9)) {
      q.values[r.metric] = r.value;
      q.derived[r.metric] = r.derived;
      q.meta[r.metric] = { source: r.source, sourceUrl: r.sourceUrl, derived: r.derived, note: r.note, filedAt: r.filedAt };
    }
    qMap.set(k, q);
  }
  const quarters = [...qMap.values()].filter((q) => q.values.revenue != null || q.values.net_income != null).sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
  return { quarters, annual: [...aMap.values()].sort((a, b) => a.fiscalYear - b.fiscalYear), instants: { sharesOutstanding, sharesAsOf }, lastRetrievedAt, lastFiledAt };
}

export type MetricCard = {
  key: string;
  label: string;
  unit: "usd" | "pct" | "eps" | "days";
  latest: number | null;
  prevQuarter: number | null;
  prevYear: number | null;
  qoq: number | null;
  yoy: number | null;
  direction: "up" | "down" | "flat" | "unknown";
  periodLabel: string | null;
  explanation: string;
  flag: string | null;
  meta: MetricMeta | null;
};

export const METRIC_EXPLANATIONS: Record<string, string> = {
  revenue: "Total sales in the quarter. The headline measure of how fast the business is growing.",
  revenue_growth: "How much revenue grew compared with the same quarter a year ago.",
  datacenter_revenue: "Sales of AI and data-center chips and systems. This is most of NVIDIA's business and the core of the AI thesis.",
  gross_margin: "Share of revenue left after production costs. A sustained decline could indicate pricing pressure, higher costs or a less favourable product mix.",
  operating_margin: "Share of revenue left after all operating costs, including R&D. Shows how efficiently growth turns into profit.",
  net_income: "Profit after all costs and taxes (GAAP).",
  eps_diluted: "Net income per share, counting all shares that could be issued. What the P/E ratio is based on.",
  free_cash_flow: "Operating cash flow minus capital spending: the cash the business actually generates. Profits that do not turn into cash deserve scrutiny.",
  cash: "Cash, equivalents and marketable securities: the financial cushion.",
  debt: "Outstanding long-term debt.",
  inventory: "Chips and components not yet sold. Rising inventory can be preparation for a launch, or a warning sign if it grows faster than sales while demand weakens.",
  receivables: "Money customers owe for products already delivered. If it grows much faster than revenue, customers may be paying more slowly.",
};

function card(view: FundamentalsView, key: string, label: string, unit: MetricCard["unit"], get: (q: QuarterRow, i: number) => number | null, metaKey?: string): MetricCard {
  const qs = view.quarters;
  const i = qs.length - 1;
  const at = (j: number) => (j >= 0 && qs[j] ? get(qs[j], j) : null);
  const latest = at(i);
  const prevQuarter = at(i - 1);
  const prevYear = at(i - 4);
  const isPct = unit === "pct";
  const qoq = isPct ? (latest != null && prevQuarter != null ? latest - prevQuarter : null) : pctChange(latest, prevQuarter);
  const yoy = isPct ? (latest != null && prevYear != null ? latest - prevYear : null) : pctChange(latest, prevYear);
  const ref = yoy ?? qoq;
  const direction = ref == null ? "unknown" : Math.abs(ref) < (isPct ? 0.5 : 2) ? "flat" : ref > 0 ? "up" : "down";
  const q = qs[i];
  return {
    key,
    label,
    unit,
    latest,
    prevQuarter,
    prevYear,
    qoq,
    yoy,
    direction,
    periodLabel: q ? `FY${q.fiscalYear} Q${q.fiscalQuarter}` : null,
    explanation: METRIC_EXPLANATIONS[key] ?? "",
    flag: null,
    meta: q ? ((q as FundamentalsView["quarters"][number]).meta[metaKey ?? key] ?? null) : null,
  };
}

export function metricCards(view: FundamentalsView): MetricCard[] {
  const v = (m: string) => (q: QuarterRow) => q.values[m] ?? null;
  const ratio = (a: string, b: string) => (q: QuarterRow) => (q.values[a] != null && q.values[b] ? (q.values[a]! / q.values[b]!) * 100 : null);
  const cards = [
    card(view, "revenue", "Revenue", "usd", v("revenue")),
    card(view, "datacenter_revenue", "Data Center revenue", "usd", v("datacenter_revenue")),
    card(view, "gross_margin", "Gross margin", "pct", ratio("gross_profit", "revenue"), "gross_profit"),
    card(view, "operating_margin", "Operating margin", "pct", ratio("operating_income", "revenue"), "operating_income"),
    card(view, "net_income", "Net income", "usd", v("net_income")),
    card(view, "eps_diluted", "EPS (diluted)", "eps", v("eps_diluted")),
    card(view, "free_cash_flow", "Free cash flow", "usd", (q) => (q.values.operating_cash_flow != null && q.values.capex != null ? q.values.operating_cash_flow - q.values.capex : null), "operating_cash_flow"),
    card(view, "cash", "Cash & securities", "usd", (q) => (q.values.cash != null ? q.values.cash + (q.values.marketable_securities ?? 0) : null)),
    card(view, "debt", "Debt", "usd", v("debt")),
    card(view, "inventory", "Inventory", "usd", v("inventory")),
    card(view, "receivables", "Accounts receivable", "usd", v("receivables")),
  ];
  // Flags: highlight unusual developments without assuming they are negative
  const rev = cards[0];
  const inv = cards.find((c) => c.key === "inventory")!;
  const ar = cards.find((c) => c.key === "receivables")!;
  const gm = cards.find((c) => c.key === "gross_margin")!;
  if (inv.yoy != null && rev.yoy != null && inv.yoy > rev.yoy + 20) inv.flag = `Inventory grew ${inv.yoy.toFixed(0)}% YoY vs revenue ${rev.yoy.toFixed(0)}%. Could be a product-launch build-up; becomes a concern if demand weakens.`;
  if (ar.yoy != null && rev.yoy != null && ar.yoy > rev.yoy + 20) ar.flag = `Receivables grew ${ar.yoy.toFixed(0)}% YoY vs revenue ${rev.yoy.toFixed(0)}%. Worth watching for slower customer payments.`;
  if (gm.qoq != null && gm.qoq < -2) gm.flag = `Gross margin fell ${Math.abs(gm.qoq).toFixed(1)} points vs last quarter. Check whether management explained it (mix, ramp costs, charges).`;
  if (rev.yoy != null && rev.yoy < 10 && rev.yoy > -1000) rev.flag = `Revenue growth has slowed to ${rev.yoy.toFixed(0)}% YoY.`;
  return cards;
}

export async function getValuationView(price: number | null) {
  const view = await getFundamentals("NVDA");
  const last = view.quarters[view.quarters.length - 1];
  const instants = {
    sharesOutstanding: view.instants.sharesOutstanding,
    cash: last?.values.cash ?? null,
    securities: last?.values.marketable_securities ?? null,
    debt: last?.values.debt ?? null,
  };
  const valuation = computeValuation(price, view.quarters, instants);
  const db = await getDb();
  const bars = await db.select({ ts: s.priceBars.ts, close: s.priceBars.close }).from(s.priceBars).where(and(eq(s.priceBars.symbol, "NVDA"), inArray(s.priceBars.interval, ["1day"]))).orderBy(asc(s.priceBars.ts));
  const closeAt = (iso: string) => {
    const t = Date.parse(iso);
    let best: number | null = null;
    for (const b of bars) {
      if (b.ts.getTime() <= t + 86_400_000) best = b.close;
      else break;
    }
    return best;
  };
  const history = historicalPE(view.quarters, closeAt);
  return { view, valuation, history };
}

export async function getPeerValuations() {
  const db = await getDb();
  const out: { symbol: string; trailingPE: number | null; priceToSales: number | null; price: number | null; asOf: Date | null }[] = [];
  for (const sym of Object.keys(PEER_CIKS)) {
    const [q] = await db.select().from(s.quotes).where(eq(s.quotes.symbol, sym));
    const v = await getFundamentals(sym);
    if (!v.quarters.length) continue;
    const last = v.quarters[v.quarters.length - 1];
    const val = computeValuation(q?.price ?? null, v.quarters, { sharesOutstanding: v.instants.sharesOutstanding, cash: last.values.cash ?? null, securities: last.values.marketable_securities ?? null, debt: last.values.debt ?? null });
    out.push({ symbol: sym, trailingPE: val.trailingPE, priceToSales: val.priceToSales, price: q?.price ?? null, asOf: q?.asOf ?? null });
  }
  return out;
}
