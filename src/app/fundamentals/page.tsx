import Link from "next/link";
import clsx from "clsx";
import { Card, CardTitle, PageHeader, Badge, Delta, Stat, Table, Td, EmptyState, Notice, Disclosure, Field, Input, SourceLink } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { QuarterBars, SimpleLine, PriceChart } from "@/components/charts";
import { getValuationView, getPeerValuations, metricCards, type MetricCard } from "@/lib/services/fundamentals";
import { getBars, getMacroSeries, getQuote } from "@/lib/services/market";
import { annualizedVolatility, changeSince, movingAverage, supportResistance } from "@/lib/calc/market";
import { pctChange } from "@/lib/calc/valuation";
import { fmtCompact, fmtDate, fmtDateTime, fmtNum, fmtPct, fmtUsd } from "@/lib/format";
import { addManualMetricAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Company Fundamentals" };

const TABS = [
  { key: "financials", label: "Financial results" },
  { key: "valuation", label: "Valuation" },
  { key: "price", label: "Price analysis" },
] as const;

function fmtCard(c: MetricCard, v: number | null) {
  if (c.unit === "pct") return fmtPct(v, 1, false);
  if (c.unit === "eps") return fmtUsd(v);
  return fmtCompact(v);
}
function fmtChange(c: MetricCard, v: number | null) {
  if (c.unit === "pct") return v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)} pts`;
  return <Delta value={v} />;
}

const VALUATION_HELP: Record<string, string> = {
  pe: "Trailing P/E: market value divided by the last 12 months of net income. How many years of current profits you pay for. High = the market expects strong growth.",
  ps: "Price-to-sales: market value divided by 12-month revenue. Useful when profits swing, but ignores margins.",
  ev: "EV/EBITDA: enterprise value (market value + debt - cash) divided by operating profit before depreciation. Compares companies with different debt levels.",
  fcf: "Free cash flow yield: 12-month free cash flow divided by market value. Like an earnings yield in cash; higher means cheaper relative to cash generated.",
};

export default async function FundamentalsPage({ searchParams }: { searchParams: Promise<{ tab?: string; period?: string }> }) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "financials";
  const quote = await getQuote("NVDA");
  const { view, valuation, history } = await getValuationView(quote?.price ?? null);
  const cards = metricCards(view);
  const qs = view.quarters;
  const lbl = (q: { fiscalYear: number; fiscalQuarter: number }) => `FY${String(q.fiscalYear).slice(2)} Q${q.fiscalQuarter}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Company Fundamentals"
        sub={view.lastFiledAt ? `Official figures from NVIDIA's SEC filings (latest filed ${fmtDate(view.lastFiledAt)}, retrieved ${fmtDateTime(view.lastRetrievedAt)}).` : "Official figures from NVIDIA's SEC filings."}
        right={
          <div className="flex rounded-xl border border-line bg-surface-2 p-0.5">
            {TABS.map((t) => (
              <Link key={t.key} href={`/fundamentals?tab=${t.key}`} className={clsx("rounded-lg px-3 py-1.5 text-xs", tab === t.key ? "bg-surface-3 text-ink" : "text-muted hover:text-ink")}>
                {t.label}
              </Link>
            ))}
          </div>
        }
      />

      {!qs.length && tab !== "price" && (
        <EmptyState title="No fundamentals retrieved yet">Set SEC_USER_AGENT (your app name and e-mail, required by the SEC) and run the Fundamentals job in Settings. No API key is needed.</EmptyState>
      )}

      {tab === "financials" && qs.length > 0 && (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {cards.map((c) => (
              <Card key={c.key} accent={c.flag ? "warn" : undefined} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-faint">{c.label}</div>
                    <div className="tabular mt-1 font-display text-2xl text-ink">{fmtCard(c, c.latest)}</div>
                    <div className="text-xs text-faint">{c.periodLabel}{c.meta?.derived ? " · derived" : ""}</div>
                  </div>
                  <span className={clsx("text-lg", c.direction === "up" ? "text-up" : c.direction === "down" ? "text-down" : "text-muted")} aria-label={`Direction ${c.direction}`}>{c.direction === "up" ? "↗" : c.direction === "down" ? "↘" : c.direction === "flat" ? "→" : "·"}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-faint">Prev. quarter</span><div className="tabular text-ink-soft">{fmtCard(c, c.prevQuarter)} <span className="ml-1">{fmtChange(c, c.qoq)}</span></div></div>
                  <div><span className="text-faint">Year ago</span><div className="tabular text-ink-soft">{fmtCard(c, c.prevYear)} <span className="ml-1">{fmtChange(c, c.yoy)}</span></div></div>
                </div>
                {c.flag && <p className="mt-2 text-xs text-warn">{c.flag}</p>}
                <p className="mt-2 text-xs leading-relaxed text-muted">{c.explanation}</p>
                <div className="mt-2 text-[11px] text-faint">
                  {c.latest == null ? (c.key === "datacenter_revenue" ? "Segment data is not in SEC's structured data; parsed from earnings releases or entered below." : "Not reported in the latest structured filing data.") : c.meta ? <>Source: <SourceLink href={c.meta.sourceUrl}>{c.meta.source === "sec_edgar" ? `SEC ${c.meta.filedAt ? `filing ${fmtDate(c.meta.filedAt)}` : ""}` : c.meta.source === "earnings_release" ? "earnings release" : "manual entry"}</SourceLink>{c.meta.note ? ` · ${c.meta.note}` : ""}</> : null}
                </div>
              </Card>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardTitle sub="Quarterly, $ billions">Revenue & Data Center</CardTitle>
              <QuarterBars data={qs.slice(-12).map((q) => ({ label: lbl(q), revenue: q.values.revenue != null ? +(q.values.revenue / 1e9).toFixed(2) : null, dc: q.values.datacenter_revenue != null ? +(q.values.datacenter_revenue / 1e9).toFixed(2) : null }))} bars={[{ key: "revenue", label: "Revenue" }, { key: "dc", label: "Data Center" }]} />
            </Card>
            <Card>
              <CardTitle sub="Quarterly, % of revenue">Margins</CardTitle>
              <SimpleLine
                data={qs.slice(-12).map((q) => ({ label: lbl(q), gm: q.values.gross_profit != null && q.values.revenue ? +((q.values.gross_profit / q.values.revenue) * 100).toFixed(1) : null, om: q.values.operating_income != null && q.values.revenue ? +((q.values.operating_income / q.values.revenue) * 100).toFixed(1) : null, nm: q.values.net_income != null && q.values.revenue ? +((q.values.net_income / q.values.revenue) * 100).toFixed(1) : null }))}
                lines={[{ key: "gm", label: "Gross margin" }, { key: "om", label: "Operating margin" }, { key: "nm", label: "Net margin" }]}
                unit="%"
              />
            </Card>
          </div>

          <Card>
            <CardTitle sub="Derived values (e.g. Q4 = full year minus Q1-Q3) are marked with *" right={
              <div className="flex gap-1 text-xs">
                <Link href="/fundamentals?tab=financials" className={clsx("rounded-lg px-2 py-1", sp.period !== "annual" ? "bg-surface-3 text-ink" : "text-muted")}>Quarterly</Link>
                <Link href="/fundamentals?tab=financials&period=annual" className={clsx("rounded-lg px-2 py-1", sp.period === "annual" ? "bg-surface-3 text-ink" : "text-muted")}>Annual</Link>
              </div>
            }>
              Financial statements
            </CardTitle>
            {sp.period === "annual" ? (
              <Table head={["Fiscal year", "Revenue", "YoY", "Gross margin", "Op. income", "Net income", "EPS", "Op. cash flow", "Capex"]}>
                {[...view.annual].reverse().slice(0, 8).map((a, i, arr) => (
                  <tr key={a.fiscalYear}>
                    <Td>FY{a.fiscalYear}</Td>
                    <Td className="tabular">{fmtCompact(a.values.revenue)}</Td>
                    <Td><Delta value={pctChange(a.values.revenue, arr[i + 1]?.values.revenue)} /></Td>
                    <Td className="tabular">{a.values.gross_profit != null && a.values.revenue ? fmtPct((a.values.gross_profit / a.values.revenue) * 100, 1, false) : "—"}</Td>
                    <Td className="tabular">{fmtCompact(a.values.operating_income)}</Td>
                    <Td className="tabular">{fmtCompact(a.values.net_income)}</Td>
                    <Td className="tabular">{fmtUsd(a.values.eps_diluted)}</Td>
                    <Td className="tabular">{fmtCompact(a.values.operating_cash_flow)}</Td>
                    <Td className="tabular">{fmtCompact(a.values.capex)}</Td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Table head={["Quarter", "Period end", "Revenue", "YoY", "Data Center", "Gross margin", "Net income", "EPS", "FCF", "Inventory", "Receivables", "Cash & sec.", "Debt"]}>
                {[...qs].reverse().slice(0, 10).map((q) => {
                  const i = qs.indexOf(q);
                  const v = q.values;
                  const d = (k: string) => (q.derived[k] ? "*" : "");
                  return (
                    <tr key={q.periodEnd}>
                      <Td>{lbl(q)}</Td>
                      <Td className="text-xs text-muted">{fmtDate(q.periodEnd)}</Td>
                      <Td className="tabular">{fmtCompact(v.revenue)}{d("revenue")}</Td>
                      <Td><Delta value={pctChange(v.revenue, qs[i - 4]?.values.revenue)} /></Td>
                      <Td className="tabular">{fmtCompact(v.datacenter_revenue)}</Td>
                      <Td className="tabular">{v.gross_profit != null && v.revenue ? fmtPct((v.gross_profit / v.revenue) * 100, 1, false) : "—"}</Td>
                      <Td className="tabular">{fmtCompact(v.net_income)}{d("net_income")}</Td>
                      <Td className="tabular">{fmtUsd(v.eps_diluted)}{d("eps_diluted")}</Td>
                      <Td className="tabular">{v.operating_cash_flow != null && v.capex != null ? fmtCompact(v.operating_cash_flow - v.capex) : "—"}{d("operating_cash_flow")}</Td>
                      <Td className="tabular">{fmtCompact(v.inventory)}</Td>
                      <Td className="tabular">{fmtCompact(v.receivables)}</Td>
                      <Td className="tabular">{v.cash != null ? fmtCompact(v.cash + (v.marketable_securities ?? 0)) : "—"}</Td>
                      <Td className="tabular">{fmtCompact(v.debt)}</Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>

          <Card>
            <CardTitle sub="If the automatic earnings-release parser misses a quarter, enter it from NVIDIA's press release or CFO commentary">Add Data Center revenue manually</CardTitle>
            <ActionForm action={addManualMetricAction} resetOnSuccess className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <input type="hidden" name="metric" value="datacenter_revenue" />
              <Field label="Fiscal year"><Input name="fiscalYear" type="number" defaultValue={qs[qs.length - 1]?.fiscalYear} required /></Field>
              <Field label="Quarter"><Input name="fiscalQuarter" type="number" min="1" max="4" defaultValue={qs[qs.length - 1]?.fiscalQuarter} required /></Field>
              <Field label="Period end"><Input name="periodEnd" type="date" defaultValue={qs[qs.length - 1]?.periodEnd} required /></Field>
              <Field label="Value ($ billions)"><Input name="valueBn" type="number" step="0.01" min="0" required /></Field>
              <Field label="Source URL" className="sm:col-span-2"><Input name="sourceUrl" type="url" required placeholder="https://nvidianews.nvidia.com/..." /></Field>
              <div><Submit size="sm">Save</Submit></div>
            </ActionForm>
            <p className="mt-2 text-[11px] text-faint">Period end must match the quarter&apos;s end date in the table above so the value lines up.</p>
          </Card>
        </>
      )}

      {tab === "valuation" && qs.length > 0 && <ValuationTab price={quote?.price ?? null} quoteLabel={quote ? `${fmtUsd(quote.price)} (${quote.freshness.label})` : "no current price"} valuation={valuation} history={history} />}
      {tab === "price" && <PriceTab />}
    </div>
  );
}

async function ValuationTab({ quoteLabel, valuation, history }: { price: number | null; quoteLabel: string; valuation: Awaited<ReturnType<typeof getValuationView>>["valuation"]; history: Awaited<ReturnType<typeof getValuationView>>["history"] }) {
  const peers = await getPeerValuations();
  const pes = history.map((h) => h.pe).sort((a, b) => a - b);
  const median = pes.length ? pes[Math.floor(pes.length / 2)] : null;
  const items = [
    { k: "pe", label: "Trailing P/E", v: fmtNum(valuation.trailingPE, 1) },
    { k: "ps", label: "Price / sales", v: fmtNum(valuation.priceToSales, 1) },
    { k: "ev", label: "EV / EBITDA", v: fmtNum(valuation.evToEbitda, 1) },
    { k: "fcf", label: "FCF yield", v: fmtPct(valuation.fcfYieldPct, 2, false) },
  ];
  return (
    <>
      <Notice tone="lavender">A falling share price does not by itself make a stock cheap. A correction makes valuation more attractive only relative to expected earnings, cash generation, growth and risk.</Notice>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {items.map((i) => (
          <Card key={i.k} className="p-4">
            <div className="text-[11px] uppercase tracking-wider text-faint">{i.label}</div>
            <div className="tabular mt-1 font-display text-3xl">{i.v}</div>
            <p className="mt-2 text-xs leading-relaxed text-muted">{VALUATION_HELP[i.k]}</p>
          </Card>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle sub="Approximate: quarter-end close × diluted shares ÷ trailing-12-month net income">Trailing P/E history</CardTitle>
          <SimpleLine data={history.map((h) => ({ label: h.label, pe: +h.pe.toFixed(1) }))} lines={[{ key: "pe", label: "Trailing P/E" }]} refY={median ?? undefined} />
          {pes.length > 0 && <p className="mt-2 text-xs text-muted">Range over {pes.length} quarters: {pes[0].toFixed(0)} to {pes[pes.length - 1].toFixed(0)}, median {median!.toFixed(0)} (dashed line). Today: {fmtNum(valuation.trailingPE, 1)}. Earlier quarters need price history going back that far.</p>}
        </Card>
        <Card>
          <CardTitle sub="SEC financials + latest retrieved prices">Semiconductor peers</CardTitle>
          {peers.length ? (
            <Table head={["", "P/E", "P/S", "Price"]}>
              <tr>
                <Td className="text-lavender">NVDA</Td>
                <Td className="tabular">{fmtNum(valuation.trailingPE, 1)}</Td>
                <Td className="tabular">{fmtNum(valuation.priceToSales, 1)}</Td>
                <Td className="text-xs text-muted">{quoteLabel}</Td>
              </tr>
              {peers.map((p) => (
                <tr key={p.symbol}>
                  <Td>{p.symbol}</Td>
                  <Td className="tabular">{p.trailingPE != null ? fmtNum(p.trailingPE, 1) : <span className="text-muted" title="Negative or missing earnings">n/m</span>}</Td>
                  <Td className="tabular">{fmtNum(p.priceToSales, 1)}</Td>
                  <Td className="text-xs text-muted">{p.price ? `${fmtUsd(p.price)} · ${fmtDate(p.asOf)}` : "no price"}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-muted">Peer data (AMD, Broadcom, Intel) loads with the Fundamentals job.</p>
          )}
          <p className="mt-2 text-[11px] text-faint">n/m = not meaningful (losses). Peers differ in business mix; compare with care.</p>
        </Card>
      </div>
      <Card>
        <CardTitle>What is not shown, and why</CardTitle>
        <ul className="list-disc space-y-1 pl-4 text-sm text-muted">
          <li>Forward P/E and analyst price targets: they need a licensed estimates source (e.g. a paid Financial Modeling Prep or Finnhub plan). They are not shown rather than guessed. See docs/INTEGRATIONS.md.</li>
          <li>{valuation.missing.length ? `Missing inputs right now: ${valuation.missing.join(", ")}.` : "All inputs for the trailing metrics are available."}</li>
        </ul>
      </Card>
    </>
  );
}

async function PriceTab() {
  const [daily, soxx, macro, quote] = await Promise.all([getBars("NVDA", "1day", 800), getBars("SOXX", "1day", 400), getMacroSeries(["NASDAQCOM"], 400), getQuote("NVDA")]);
  const bars = daily.map((b) => ({ ts: b.ts, close: b.close }));
  const price = quote?.price ?? bars[bars.length - 1]?.close ?? null;
  const ma50 = movingAverage(bars, 50).at(-1)?.value ?? null;
  const ma200 = movingAverage(bars, 200).at(-1)?.value ?? null;
  const vol = annualizedVolatility(bars, 30);
  const vol1y = annualizedVolatility(bars, 252);
  const sr = price ? supportResistance(bars, price) : { support: [], resistance: [] };
  const nasdaq = (macro.NASDAQCOM ?? []).map((o) => ({ ts: new Date(`${o.date}T00:00:00Z`), close: o.value }));
  const sx = soxx.map((b) => ({ ts: b.ts, close: b.close }));
  const periods = [
    { label: "1 month", d: 30 },
    { label: "3 months", d: 91 },
    { label: "1 year", d: 365 },
  ];
  return (
    <>
      <Card>
        <CardTitle sub="With 50-day and 200-day moving averages">Price & trend</CardTitle>
        <PriceChart showMA height={340} />
      </Card>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle sub="Technical indicators describe the past, not the future">Trend & volatility</CardTitle>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="50-day MA" value={fmtUsd(ma50)} sub={price && ma50 ? <>price <Delta value={(price / ma50 - 1) * 100} /></> : undefined} />
            <Stat label="200-day MA" value={fmtUsd(ma200)} sub={price && ma200 ? <>price <Delta value={(price / ma200 - 1) * 100} /></> : undefined} />
            <Stat label="Volatility (30d, annualised)" value={fmtPct(vol, 0, false)} />
            <Stat label="Volatility (1y, annualised)" value={fmtPct(vol1y, 0, false)} />
          </div>
          <p className="mt-3 text-xs text-muted">Price above the 200-day average is commonly read as a long-term uptrend; below it as weakness. Volatility of ~50% means swings of that size within a year are normal for this stock.</p>
        </Card>
        <Card>
          <CardTitle sub="Recent swing lows/highs within the last year">Support & resistance (technical estimates)</CardTitle>
          {bars.length > 30 ? (
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-faint">Support below</div>
                {sr.support.length ? sr.support.map((v) => <div key={v} className="tabular text-ink-soft">{fmtUsd(v)}</div>) : <div className="text-muted">none found</div>}
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-faint">Resistance above</div>
                {sr.resistance.length ? sr.resistance.map((v) => <div key={v} className="tabular text-ink-soft">{fmtUsd(v)}</div>) : <div className="text-muted">none found</div>}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted">Needs price history.</p>
          )}
          <p className="mt-3 text-[11px] text-faint">Levels where price previously turned. Markets often ignore them. Not targets and not a bottom estimate.</p>
        </Card>
        <Card>
          <CardTitle sub="NVIDIA vs the Nasdaq and the semiconductor sector">Relative performance</CardTitle>
          <Table head={["Period", "NVDA", "Nasdaq", "SOXX"]}>
            {periods.map((p) => {
              const from = new Date(Date.now() - p.d * 86_400_000);
              return (
                <tr key={p.label}>
                  <Td>{p.label}</Td>
                  <Td><Delta value={changeSince(bars, from, price ?? undefined)} /></Td>
                  <Td><Delta value={changeSince(nasdaq, from)} /></Td>
                  <Td><Delta value={changeSince(sx, from)} /></Td>
                </tr>
              );
            })}
          </Table>
        </Card>
      </div>
      <Card>
        <CardTitle>Price scenarios and the &quot;bottom&quot;</CardTitle>
        <p className="text-sm leading-relaxed text-ink-soft">
          This dashboard does not produce price targets or bottom predictions: the bottom cannot be reliably identified in advance. Instead, use the{" "}
          <Link href="/strategy/scenarios" className="text-lavender">scenario simulator</Link> for hypothetical bull/base/bear paths with explicit assumptions, and ask the{" "}
          <Link href="/analyst" className="text-lavender">AI analyst</Link> whether stabilisation signals are improving (sentiment, earnings revisions, valuation, fundamentals, technical trend, macro, regulatory news).
        </p>
        <Disclosure summary="Analyst price targets" className="mt-3">
          Not available: analyst price targets require a licensed data source. When one is configured, each target will show its source and publication date.
        </Disclosure>
      </Card>
    </>
  );
}
