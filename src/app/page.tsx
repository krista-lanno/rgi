import Link from "next/link";
import { Card, CardTitle, Badge, FreshnessBadge, Delta, Stat, EmptyState, Notice, LinkButton } from "@/components/ui";
import { OutlookCard, NewsItem, MetricTile } from "@/components/dashboard";
import { PriceChart } from "@/components/charts";
import { getPortfolioState } from "@/lib/services/strategy";
import { getBars, getMacroSeries, macroFreshness, getQuote } from "@/lib/services/market";
import { getValuationView, metricCards } from "@/lib/services/fundamentals";
import { getDrawdownAnalysis } from "@/lib/services/risk";
import { listEvents } from "@/lib/services/news";
import { latestOutlook } from "@/lib/ai/analyst";
import { aiStatus } from "@/lib/ai/provider";
import { performance } from "@/lib/calc/market";
import { fmtCompact, fmtDateTime, fmtMoney, fmtNum, fmtPct, fmtUsd, humanize } from "@/lib/format";
import { sourceHealth } from "@/lib/services/sources";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const [ps, outlook, events, dd, macro, soxx, tdHealth] = await Promise.all([
    getPortfolioState(),
    latestOutlook(),
    listEvents({ days: 7 }, 4),
    getDrawdownAnalysis(),
    getMacroSeries(["NASDAQCOM", "SP500", "DGS10", "VIXCLS"], 45),
    getQuote("SOXX"),
    sourceHealth("twelvedata"),
  ]);
  const quote = ps.quote;
  const daily = (await getBars("NVDA", "1day", 400)).map((b) => ({ ts: b.ts, close: b.close }));
  const perf = performance(daily, quote?.price ?? null);
  const { view, valuation } = await getValuationView(quote?.price ?? null);
  const cards = metricCards(view);
  const ai = aiStatus();
  const pick = (k: string) => cards.find((c) => c.key === k)!;
  const levels = ps.stages.filter((s) => s.triggerLevel && s.status !== "completed" && s.status !== "skipped").map((s) => ({ price: s.triggerLevel!, label: `${s.name} review level` }));

  const m = (id: string) => macro[id] ?? [];
  const lastVal = (id: string) => m(id)[m(id).length - 1]?.value ?? null;
  const monthChange = (id: string) => {
    const arr = m(id);
    if (arr.length < 2) return null;
    const base = arr.find((o) => Date.parse(o.date) >= Date.now() - 31 * 86_400_000) ?? arr[0];
    return (arr[arr.length - 1].value / base.value - 1) * 100;
  };
  const soxx1m = (await getBars("SOXX", "1day", 40)).map((b) => ({ ts: b.ts, close: b.close }));
  const soxxPerf = performance(soxx1m, soxx?.price ?? null);

  return (
    <div className="space-y-6">
      {!ps.settings.onboardedAt && (
        <Notice tone="lavender" title="Welcome. Let's set up your plan first.">
          Configure your budget, horizon and strategy in a minute. <Link href="/setup" className="text-lavender underline">Start setup →</Link>
        </Notice>
      )}
      {ps.exposure.level === "concentration_warning" && (
        <Notice tone="crit" title="Concentration risk">
          {ps.exposure.message}
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* A. Stock overview */}
        <Card className="order-1">
          <CardTitle sub="NVIDIA Corporation · NASDAQ: NVDA" right={quote ? <FreshnessBadge f={quote.freshness} source={quote.source} /> : <Badge tone="muted">No data</Badge>}>NVDA</CardTitle>
          {quote ? (
            <>
              <div className="flex items-end gap-3">
                <div className="tabular font-display text-5xl tracking-tight text-ink">{fmtUsd(quote.price)}</div>
                <div className="pb-1.5 text-sm">
                  <Delta value={quote.changePct} digits={2} />
                  <div className="text-xs text-faint">today · USD</div>
                </div>
              </div>
              <div className="mt-1 text-[11px] text-faint">
                Price time {fmtDateTime(quote.asOf)} · market {humanize(quote.marketStatus.session)}
                {quote.marketStatus.source === "estimated" && " (estimated, holidays not included)"} · {quote.source}
                {tdHealth?.failing && <span className="text-warn"> · last refresh failed: data may be outdated</span>}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-x-4 gap-y-4">
                <Stat label="1 week" value={<Delta value={perf.week} />} />
                <Stat label="1 month" value={<Delta value={perf.month} />} />
                <Stat label="YTD" value={<Delta value={perf.ytd} />} />
                <Stat label="52w high" value={fmtUsd(quote.fiftyTwoWeekHigh)} />
                <Stat label="52w low" value={fmtUsd(quote.fiftyTwoWeekLow)} />
                <Stat label="From all-time high" value={<Delta value={dd.currentFromAth} />} sub={dd.ath ? `high ${fmtUsd(dd.ath.close)} (${dd.ath.ts.toISOString().slice(0, 10)}, close)` : "needs history"} />
                <Stat label="Volume" value={fmtCompact(quote.volume, "")} />
                <Stat label="1 year" value={<Delta value={perf.year} />} />
                <Stat label="Prev. close" value={fmtUsd(quote.prevClose)} />
              </div>
              {!daily.length && <p className="mt-3 text-xs text-warn">Performance figures need price history: refresh with a Twelve Data key or import a CSV.</p>}
            </>
          ) : (
            <EmptyState title="No price data yet" action={<LinkButton href="/settings" size="sm">Set up data sources</LinkButton>}>
              Add a Twelve Data or Finnhub API key, then press Refresh data. Nothing is shown until real data has been retrieved.
            </EmptyState>
          )}
        </Card>

        {/* D. AI outlook (prominent) */}
        <Card className="order-2 lg:col-span-2" accent="lavender">
          <CardTitle sub="Skeptical, source-backed assessment of your thesis and plan">AI investment outlook</CardTitle>
          <OutlookCard row={outlook} ai={ai} compact />
        </Card>

        {/* Important news */}
        <Card className="order-3 lg:order-6 lg:col-span-2">
          <CardTitle sub="The few developments that matter most this week" right={<LinkButton href="/newsroom" size="sm" variant="ghost">Newsroom →</LinkButton>}>Important news</CardTitle>
          {events.length ? (
            <div className="space-y-3">{events.map((e) => <NewsItem key={e.id} ev={e} />)}</div>
          ) : (
            <EmptyState title="No news retrieved yet">News sources are refreshed every 30 minutes by the scheduler, or press Refresh data. SEC filings and RSS feeds need no API key; SEC requires SEC_USER_AGENT.</EmptyState>
          )}
        </Card>

        {/* Strategy snapshot */}
        <Card className="order-4 lg:order-3" accent="champagne">
          <CardTitle sub={ps.strategy?.name} right={<LinkButton href="/strategy" size="sm" variant="ghost">Plan →</LinkButton>}>My strategy</CardTitle>
          {ps.strategy && ps.budget ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <Stat label="Invested" value={fmtMoney(ps.budget.investedInStrategy, ps.strategy.currency, 0)} sub={`of ${fmtMoney(ps.strategy.totalBudget, ps.strategy.currency, 0)}`} />
                <Stat label="Remaining" value={fmtMoney(ps.budget.remainingBudget, ps.strategy.currency, 0)} sub={ps.budget.reserveOk ? "reserve intact" : "below minimum reserve"} />
                <Stat label="Shares" value={fmtNum(ps.position.shares, 4)} sub={ps.position.avgPriceUsd ? `avg ${fmtUsd(ps.position.avgPriceUsd)}` : undefined} />
                <Stat label="Return" value={<Delta value={ps.position.returnPct} />} sub={ps.position.returnBasis ? `in ${ps.position.returnBasis}` : "no position"} />
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full bg-gradient-to-r from-lavender to-rose" style={{ width: `${Math.min(100, (ps.budget.investedInStrategy / Math.max(1, ps.strategy.totalBudget)) * 100)}%` }} />
              </div>
              {ps.nextStage && (
                <div className="rounded-xl border border-line-soft bg-bg/40 p-3 text-sm">
                  <div className="text-[11px] uppercase tracking-wider text-faint">Next stage</div>
                  <div className="mt-0.5 text-ink">{ps.nextStage.name} · {fmtMoney(ps.nextStage.remaining, ps.strategy.currency, 0)}</div>
                  <div className="mt-1 text-xs text-muted">{ps.nextStage.hint}</div>
                  {ps.nextStage.conditionMet && <Badge tone="champagne" className="mt-2">Condition met: review, don&apos;t auto-buy</Badge>}
                </div>
              )}
              <div className="text-xs text-muted">{ps.exposure.message}</div>
              {ps.reviewDue && <Badge tone="warn">Periodic review due</Badge>}
            </div>
          ) : (
            <EmptyState title="No active strategy" action={<LinkButton href="/setup" size="sm" variant="primary">Set up</LinkButton>} />
          )}
        </Card>

        {/* Chart */}
        <Card className="order-5 lg:order-4 lg:col-span-2">
          <CardTitle sub="Dashed lines: your stage review levels (from the reference price, not predictions)">Price history</CardTitle>
          <PriceChart levels={levels} />
        </Card>

        {/* E. Market context */}
        <Card className="order-7 lg:order-5">
          <CardTitle sub="Is NVIDIA moving alone or with the market?">Market context</CardTitle>
          <div className="grid grid-cols-2 gap-3">
            <MetricTile label="Nasdaq (1M)" value={<Delta value={monthChange("NASDAQCOM")} />} sub={lastVal("NASDAQCOM") ? fmtNum(lastVal("NASDAQCOM"), 0) : "FRED key needed"} />
            <MetricTile label="S&P 500 (1M)" value={<Delta value={monthChange("SP500")} />} sub={lastVal("SP500") ? fmtNum(lastVal("SP500"), 0) : "FRED key needed"} />
            <MetricTile label="Semis SOXX (1M)" value={<Delta value={soxxPerf.month} />} sub={soxx ? fmtUsd(soxx.price) : "Twelve Data needed"} />
            <MetricTile label="US 10Y yield" value={lastVal("DGS10") != null ? `${lastVal("DGS10")!.toFixed(2)}%` : "—"} sub="Higher yields tend to pressure growth valuations" />
            <MetricTile label="VIX" value={fmtNum(lastVal("VIXCLS"), 1)} sub="Volatility gauge: >30 = market stress" />
            <MetricTile label="NVDA (1M)" value={<Delta value={perf.month} />} />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">{dd.diag1m.explanation}</p>
          <p className="mt-2 text-[11px] text-faint">Macro: FRED daily data · {macroFreshness(m("DGS10")).label}. Major macro developments appear in the Newsroom under Market & macro.</p>
        </Card>

        {/* B. Business performance */}
        <Card className="order-8 lg:order-7 lg:col-span-2">
          <CardTitle sub={cards[0].periodLabel ? `Latest reported quarter: ${cards[0].periodLabel} · SEC filings` : "From SEC filings"} right={<LinkButton href="/fundamentals" size="sm" variant="ghost">All fundamentals →</LinkButton>}>Business performance</CardTitle>
          {view.quarters.length ? (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {(["revenue", "datacenter_revenue", "gross_margin", "operating_margin", "free_cash_flow", "eps_diluted"] as const).map((k) => {
                const c = pick(k);
                const value = c.unit === "pct" ? fmtPct(c.latest, 1, false) : c.unit === "eps" ? fmtUsd(c.latest) : fmtCompact(c.latest);
                return (
                  <MetricTile key={k} label={c.label} value={value} sub={<>YoY {c.unit === "pct" ? (c.yoy == null ? "—" : `${c.yoy > 0 ? "+" : ""}${c.yoy.toFixed(1)} pts`) : <Delta value={c.yoy} />}</>} tone={c.flag ? "warn" : undefined} />
                );
              })}
            </div>
          ) : (
            <EmptyState title="No fundamentals yet">Fundamentals come from SEC EDGAR (no key, but SEC_USER_AGENT with your e-mail is required). Run the Fundamentals job in Settings.</EmptyState>
          )}
        </Card>

        {/* C. Valuation */}
        <Card className="order-9 lg:order-8">
          <CardTitle sub="Relative to trailing results; a lower price alone does not make a stock cheap">Valuation</CardTitle>
          <div className="grid grid-cols-2 gap-3">
            <MetricTile label="Trailing P/E" value={fmtNum(valuation.trailingPE, 1)} />
            <MetricTile label="Price / sales" value={fmtNum(valuation.priceToSales, 1)} />
            <MetricTile label="EV / EBITDA" value={fmtNum(valuation.evToEbitda, 1)} />
            <MetricTile label="FCF yield" value={fmtPct(valuation.fcfYieldPct, 2, false)} />
          </div>
          <p className="mt-3 text-xs text-muted">Forward P/E is not shown: no reliable estimates source is configured.{valuation.missing.length ? ` Missing: ${valuation.missing.join(", ")}.` : ""}</p>
          <Link href="/fundamentals?tab=valuation" className="mt-2 inline-block text-xs text-lavender">History & peers →</Link>
        </Card>
      </div>
    </div>
  );
}
