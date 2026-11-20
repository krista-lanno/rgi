import { asc, eq } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { getFundamentals, getValuationView } from "./fundamentals";
import { getBars, getQuote, getMacroSeries } from "./market";
import { findDrawdowns, changeSince, diagnoseDecline, drawdownSeries, type Bar } from "../calc/market";
import { pctChange, ttm, percentile } from "../calc/valuation";
import type { JobResult } from "./jobs";

type Status = "healthy" | "watch" | "concerning" | "critical" | "insufficient_data";
type Update = { latestValue: string; previousValue: string | null; direction: "up" | "down" | "flat" | "unknown"; status: Status; dataDate: string; sourceUrl: string | null; notes?: string };

const pct = (n: number | null | undefined, d = 1) => (n == null ? "n/a" : `${n.toFixed(d)}%`);
const bn = (n: number | null | undefined) => (n == null ? "n/a" : `$${(n / 1e9).toFixed(1)}bn`);
const dir = (cur: number | null, prev: number | null, tol = 0.5): Update["direction"] => (cur == null || prev == null ? "unknown" : Math.abs(cur - prev) < tol ? "flat" : cur > prev ? "up" : "down");

/** Thresholds are deliberately simple and shown to the user on the Risk Radar. */
export const THRESHOLDS = {
  revenue_growth: "Healthy >= 20% YoY, Watch 5-20%, Concerning 0-5%, Critical < 0%",
  datacenter_growth: "Healthy >= 20% YoY, Watch 5-20%, Concerning 0-5%, Critical < 0%",
  gross_margin: "Compared with a year ago: Watch if down > 2 pts, Concerning > 5 pts, Critical > 10 pts",
  operating_margin: "Compared with a year ago: Watch if down > 3 pts, Concerning > 7 pts, Critical > 15 pts",
  free_cash_flow: "Healthy if positive and not falling YoY; Watch if falling; Critical if negative",
  cash_conversion: "Healthy >= 80%, Watch 60-80%, Concerning 40-60%, Critical < 40%",
  receivables_vs_revenue: "Days sales outstanding vs a year ago: Watch +7 days, Concerning +15 days, Critical +30 days",
  inventory_vs_revenue: "Inventory growth minus revenue growth (YoY): Watch > 20 pts, Concerning > 50 pts, Critical > 100 pts",
  valuation: "Trailing P/E vs NVIDIA's own quarterly history: Watch above 80th percentile, Concerning above 95th",
};

export async function computeAutoIndicators(): Promise<JobResult> {
  const view = await getFundamentals("NVDA");
  const qs = view.quarters;
  const db = await getDb();
  const updates: Record<string, Update> = {};
  if (qs.length >= 5) {
    const i = qs.length - 1;
    const q = qs[i];
    const date = q.periodEnd;
    const url = q.meta.revenue?.sourceUrl ?? null;
    const yoy = (m: string, j: number) => pctChange(qs[j]?.values[m], qs[j - 4]?.values[m]);
    const growthStatus = (g: number | null): Status => (g == null ? "insufficient_data" : g >= 20 ? "healthy" : g >= 5 ? "watch" : g >= 0 ? "concerning" : "critical");

    const rg = yoy("revenue", i), rgPrev = yoy("revenue", i - 1);
    updates.revenue_growth = { latestValue: `${pct(rg)} (FY${q.fiscalYear} Q${q.fiscalQuarter}, revenue ${bn(q.values.revenue)})`, previousValue: rgPrev != null ? `${pct(rgPrev)} prior quarter` : null, direction: dir(rg, rgPrev, 2), status: growthStatus(rg), dataDate: date, sourceUrl: url };

    const dg = yoy("datacenter_revenue", i), dgPrev = yoy("datacenter_revenue", i - 1);
    if (q.values.datacenter_revenue != null) {
      updates.datacenter_growth = { latestValue: dg != null ? `${pct(dg)} (Data Center ${bn(q.values.datacenter_revenue)})` : `Data Center ${bn(q.values.datacenter_revenue)}; year-ago figure missing`, previousValue: dgPrev != null ? `${pct(dgPrev)} prior quarter` : null, direction: dir(dg, dgPrev, 2), status: growthStatus(dg), dataDate: date, sourceUrl: q.meta.datacenter_revenue?.sourceUrl ?? null };
    }

    const margin = (num: string, j: number) => (qs[j]?.values[num] != null && qs[j]?.values.revenue ? (qs[j].values[num]! / qs[j].values.revenue!) * 100 : null);
    const gm = margin("gross_profit", i), gmY = margin("gross_profit", i - 4), gmQ = margin("gross_profit", i - 1);
    if (gm != null) {
      const drop = gmY != null ? gmY - gm : null;
      updates.gross_margin = { latestValue: pct(gm), previousValue: gmQ != null ? `${pct(gmQ)} prior quarter, ${pct(gmY)} a year ago` : null, direction: dir(gm, gmQ), status: drop == null ? "insufficient_data" : drop > 10 ? "critical" : drop > 5 ? "concerning" : drop > 2 ? "watch" : "healthy", dataDate: date, sourceUrl: url };
    }
    const om = margin("operating_income", i), omY = margin("operating_income", i - 4), omQ = margin("operating_income", i - 1);
    if (om != null) {
      const drop = omY != null ? omY - om : null;
      updates.operating_margin = { latestValue: pct(om), previousValue: omQ != null ? `${pct(omQ)} prior quarter, ${pct(omY)} a year ago` : null, direction: dir(om, omQ), status: drop == null ? "insufficient_data" : drop > 15 ? "critical" : drop > 7 ? "concerning" : drop > 3 ? "watch" : "healthy", dataDate: date, sourceUrl: url };
    }

    const fcf = (j: number) => {
      const o = ttm(qs, "operating_cash_flow", j), c = ttm(qs, "capex", j);
      return o != null && c != null ? o - c : null;
    };
    const f = fcf(i), fY = fcf(i - 4);
    if (f != null) updates.free_cash_flow = { latestValue: `${bn(f)} (TTM)`, previousValue: fY != null ? `${bn(fY)} a year earlier` : null, direction: dir(f, fY, 1e8), status: f < 0 ? "critical" : fY != null && f < fY ? "watch" : "healthy", dataDate: date, sourceUrl: q.meta.operating_cash_flow?.sourceUrl ?? url };

    const conv = (j: number) => {
      const o = ttm(qs, "operating_cash_flow", j), n = ttm(qs, "net_income", j);
      return o != null && n && n > 0 ? (o / n) * 100 : null;
    };
    const cc = conv(i), ccY = conv(i - 4);
    if (cc != null) updates.cash_conversion = { latestValue: pct(cc, 0), previousValue: ccY != null ? `${pct(ccY, 0)} a year earlier` : null, direction: dir(cc, ccY, 2), status: cc >= 80 ? "healthy" : cc >= 60 ? "watch" : cc >= 40 ? "concerning" : "critical", dataDate: date, sourceUrl: url };

    const dso = (j: number) => (qs[j]?.values.receivables != null && qs[j]?.values.revenue ? (qs[j].values.receivables! / qs[j].values.revenue!) * 91 : null);
    const d0 = dso(i), dY = dso(i - 4);
    if (d0 != null) {
      const diff = dY != null ? d0 - dY : null;
      updates.receivables_vs_revenue = { latestValue: `${d0.toFixed(0)} days (receivables ${bn(q.values.receivables)})`, previousValue: dY != null ? `${dY.toFixed(0)} days a year ago` : null, direction: dir(d0, dY, 1), status: diff == null ? "insufficient_data" : diff > 30 ? "critical" : diff > 15 ? "concerning" : diff > 7 ? "watch" : "healthy", dataDate: date, sourceUrl: url };
    }

    const invG = yoy("inventory", i);
    if (invG != null && rg != null) {
      const gap = invG - rg;
      updates.inventory_vs_revenue = { latestValue: `Inventory ${pct(invG, 0)} vs revenue ${pct(rg, 0)} YoY (inventory ${bn(q.values.inventory)})`, previousValue: null, direction: dir(invG, rg, 5), status: gap > 100 ? "critical" : gap > 50 ? "concerning" : gap > 20 ? "watch" : "healthy", dataDate: date, sourceUrl: url };
    }
  }

  const quote = await getQuote("NVDA");
  const { valuation, history } = await getValuationView(quote?.price ?? null);
  if (valuation.trailingPE != null && history.length >= 8) {
    const p = percentile(history.map((h) => h.pe), valuation.trailingPE)!;
    const med = [...history.map((h) => h.pe)].sort((a, b) => a - b)[Math.floor(history.length / 2)];
    updates.valuation = { latestValue: `Trailing P/E ${valuation.trailingPE.toFixed(1)} (${p.toFixed(0)}th percentile of own history)`, previousValue: `Historical median ${med.toFixed(1)} over ${history.length} quarters`, direction: "unknown", status: p > 95 ? "concerning" : p > 80 ? "watch" : "healthy", dataDate: new Date().toISOString().slice(0, 10), sourceUrl: null, notes: "Uses current price and SEC-reported net income. Historical P/E is approximate (quarter-end price x diluted shares / TTM net income)." };
  }

  const now = new Date();
  for (const [key, u] of Object.entries(updates)) {
    await db.update(s.riskIndicators).set({ ...u, source: "Computed from SEC filings", updatedAt: now }).where(eq(s.riskIndicators.key, key));
  }
  return { items: Object.keys(updates).length };
}

export async function getIndicators() {
  const db = await getDb();
  return db.select().from(s.riskIndicators).orderBy(asc(s.riskIndicators.id));
}

export async function getHistoricalCases() {
  const db = await getDb();
  return db.select().from(s.historicalCases).orderBy(asc(s.historicalCases.id));
}

export async function getDrawdownAnalysis() {
  const daily = await getBars("NVDA", "1day");
  const bars: Bar[] = daily.map((b) => ({ ts: b.ts, close: b.close }));
  const episodes = findDrawdowns(bars, 20).reverse();
  const series = drawdownSeries(bars);
  const quote = await getQuote("NVDA");
  const latest = quote?.price ?? bars[bars.length - 1]?.close ?? null;
  const ath = bars.length ? bars.reduce((a, b) => (b.close > a.close ? b : a)) : null;
  const yearHigh = bars.filter((b) => b.ts.getTime() > Date.now() - 365 * 86_400_000).reduce<Bar | null>((a, b) => (!a || b.close > a.close ? b : a), null);
  const currentFromAth = ath && latest ? (latest / ath.close - 1) * 100 : null;
  const currentFrom52w = yearHigh && latest ? (latest / yearHigh.close - 1) * 100 : null;

  // market vs company-specific
  const soxx = (await getBars("SOXX", "1day", 120)).map((b) => ({ ts: b.ts, close: b.close }));
  const macro = await getMacroSeries(["NASDAQCOM"], 120);
  const nasdaq = (macro.NASDAQCOM ?? []).map((o) => ({ ts: new Date(`${o.date}T00:00:00Z`), close: o.value }));
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  const threeMonthsAgo = new Date(Date.now() - 91 * 86_400_000);
  const diag1m = diagnoseDecline(changeSince(bars, monthAgo, latest ?? undefined), changeSince(nasdaq, monthAgo), changeSince(soxx, monthAgo), "the last month");
  const diag3m = diagnoseDecline(changeSince(bars, threeMonthsAgo, latest ?? undefined), changeSince(nasdaq, threeMonthsAgo), changeSince(soxx, threeMonthsAgo), "the last 3 months");
  return {
    episodes,
    series,
    bars: bars.length,
    firstDate: bars[0]?.ts ?? null,
    lastDate: bars[bars.length - 1]?.ts ?? null,
    latest,
    ath,
    currentFromAth,
    currentFrom52w,
    yearHigh,
    diag1m,
    diag3m,
  };
}
