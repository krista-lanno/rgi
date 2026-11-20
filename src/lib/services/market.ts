import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { tdQuote, tdTimeSeries, twelveDataConfigured, type ProviderBar, type ProviderQuote } from "../providers/twelvedata";
import { fhMarketStatus, fhQuote, finnhubConfigured, type MarketStatus } from "../providers/finnhub";
import { fredObservations, fredConfigured, FRED_SERIES } from "../providers/fred";
import { markSource, isNotConfigured } from "./sources";
import { errMsg, isDbError } from "../providers/http";
import { estimateUsMarketSession, quoteFreshness, ageFreshness, type Freshness } from "../freshness";
import type { JobResult } from "./jobs";

export const PRIMARY = "NVDA";
export const SEMIS_ETF = "SOXX";
export const PEERS = ["AMD", "AVGO", "INTC"] as const;

// ---------------------------------------------------------------- market status (cached in memory)

let statusCache: { at: number; value: MarketStatus } | null = null;

export async function getMarketStatus(): Promise<MarketStatus> {
  if (statusCache && Date.now() - statusCache.at < 5 * 60_000) return statusCache.value;
  if (finnhubConfigured()) {
    try {
      const v = await fhMarketStatus();
      statusCache = { at: Date.now(), value: v };
      return v;
    } catch {
      /* fall through to estimate */
    }
  }
  const session = estimateUsMarketSession();
  const v: MarketStatus = { isOpen: session === "regular", session, holiday: null, source: "estimated" };
  statusCache = { at: Date.now(), value: v };
  return v;
}

// ---------------------------------------------------------------- refresh

async function upsertQuote(q: ProviderQuote) {
  const db = await getDb();
  const values = { ...q, retrievedAt: new Date() };
  await db.insert(s.quotes).values(values).onConflictDoUpdate({ target: s.quotes.symbol, set: values });
}

/** Keeps the last bar per timestamp. A repeated timestamp in one upsert makes Postgres reject the whole batch. */
export function dedupeBars(bars: ProviderBar[]): ProviderBar[] {
  const byTs = new Map<number, ProviderBar>();
  for (const b of bars) byTs.set(b.ts.getTime(), b);
  return [...byTs.values()].sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

export async function upsertBars(symbol: string, interval: string, input: ProviderBar[], source: string) {
  const bars = dedupeBars(input);
  if (!bars.length) return 0;
  const db = await getDb();
  const now = new Date();
  for (let i = 0; i < bars.length; i += 500) {
    const chunk = bars.slice(i, i + 500).map((b) => ({ symbol, interval, ts: b.ts, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume, source, retrievedAt: now }));
    await db
      .insert(s.priceBars)
      .values(chunk)
      .onConflictDoUpdate({
        target: [s.priceBars.symbol, s.priceBars.interval, s.priceBars.ts],
        set: { open: sql`excluded.open`, high: sql`excluded.high`, low: sql`excluded.low`, close: sql`excluded.close`, volume: sql`excluded.volume`, source: sql`excluded.source`, retrievedAt: now },
      });
  }
  return bars.length;
}

async function lastBarDate(symbol: string, interval: string): Promise<Date | null> {
  const db = await getDb();
  const [r] = await db.select({ ts: s.priceBars.ts }).from(s.priceBars).where(and(eq(s.priceBars.symbol, symbol), eq(s.priceBars.interval, interval))).orderBy(desc(s.priceBars.ts)).limit(1);
  return r?.ts ?? null;
}

export async function refreshQuotes(symbols: string[] = [PRIMARY, SEMIS_ETF]): Promise<JobResult> {
  const errors: string[] = [];
  let n = 0;
  for (const sym of symbols) {
    let q: ProviderQuote | null = null;
    if (twelveDataConfigured()) {
      try {
        q = await tdQuote(sym);
        await markSource("twelvedata", { ok: true });
      } catch (e) {
        await markSource("twelvedata", { ok: false, error: e });
        errors.push(errMsg(e));
      }
    }
    if (!q && finnhubConfigured()) {
      try {
        q = await fhQuote(sym);
        await markSource("finnhub", { ok: true });
      } catch (e) {
        await markSource("finnhub", { ok: false, error: e });
        errors.push(errMsg(e));
      }
    }
    if (q) {
      // Fill 52-week range from stored history if the provider did not supply it.
      if (q.fiftyTwoWeekHigh == null) {
        const hl = await rangeFromBars(sym, 365);
        if (hl) Object.assign(q, { fiftyTwoWeekHigh: hl.high, fiftyTwoWeekLow: hl.low });
      }
      await upsertQuote(q);
      n++;
    }
  }
  if (!twelveDataConfigured() && !finnhubConfigured()) return { items: 0, status: "error", message: "No market data provider configured (TWELVE_DATA_API_KEY or FINNHUB_API_KEY)." };
  return { items: n, status: errors.length ? (n ? "partial" : "error") : "success", message: errors.join(" | ") || undefined };
}

export async function refreshHistory(symbols: string[] = [PRIMARY, SEMIS_ETF], opts: { intraday?: boolean } = {}): Promise<JobResult> {
  if (!twelveDataConfigured()) return { items: 0, status: "error", message: "Price history needs TWELVE_DATA_API_KEY (or import a CSV in Settings)." };
  let n = 0;
  const errors: string[] = [];
  for (const sym of symbols) {
    try {
      const last = await lastBarDate(sym, "1day");
      const startDate = last ? new Date(last.getTime() - 7 * 86_400_000).toISOString().slice(0, 10) : undefined;
      n += await upsertBars(sym, "1day", await tdTimeSeries(sym, "1day", { startDate, outputsize: 5000 }), "twelvedata");
      if (sym === PRIMARY) {
        const lastW = await lastBarDate(sym, "1week");
        const startW = lastW ? new Date(lastW.getTime() - 21 * 86_400_000).toISOString().slice(0, 10) : undefined;
        n += await upsertBars(sym, "1week", await tdTimeSeries(sym, "1week", { startDate: startW, outputsize: 5000 }), "twelvedata");
        if (opts.intraday !== false) {
          n += await upsertBars(sym, "5min", await tdTimeSeries(sym, "5min", { outputsize: 200 }), "twelvedata");
          const db = await getDb();
          await db.delete(s.priceBars).where(and(eq(s.priceBars.symbol, sym), eq(s.priceBars.interval, "5min"), lt(s.priceBars.ts, new Date(Date.now() - 6 * 86_400_000))));
        }
      }
      await markSource("twelvedata", { ok: true });
    } catch (e) {
      if (!isDbError(e)) await markSource("twelvedata", { ok: false, error: e });
      errors.push(errMsg(e));
    }
  }
  return { items: n, status: errors.length ? (n ? "partial" : "error") : "success", message: errors.join(" | ") || undefined };
}

export async function refreshMacro(): Promise<JobResult> {
  if (!fredConfigured()) return { items: 0, status: "error", message: "FRED_API_KEY not set." };
  const db = await getDb();
  let n = 0;
  const errors: string[] = [];
  for (const id of Object.keys(FRED_SERIES)) {
    try {
      const [last] = await db.select({ date: s.macroObservations.date }).from(s.macroObservations).where(eq(s.macroObservations.seriesId, id)).orderBy(desc(s.macroObservations.date)).limit(1);
      const start = last ? new Date(new Date(last.date).getTime() - 10 * 86_400_000).toISOString().slice(0, 10) : new Date(Date.now() - 5 * 365 * 86_400_000).toISOString().slice(0, 10);
      const obs = await fredObservations(id, start);
      for (let i = 0; i < obs.length; i += 500) {
        const chunk = obs.slice(i, i + 500).map((o) => ({ seriesId: id, date: o.date, value: o.value, source: "fred", retrievedAt: new Date() }));
        await db.insert(s.macroObservations).values(chunk).onConflictDoUpdate({ target: [s.macroObservations.seriesId, s.macroObservations.date], set: { value: sql`excluded.value`, retrievedAt: new Date() } });
      }
      n += obs.length;
      await markSource("fred", { ok: true });
    } catch (e) {
      await markSource("fred", { ok: false, error: e });
      errors.push(errMsg(e));
      if (isNotConfigured(e)) break;
    }
  }
  return { items: n, status: errors.length ? (n ? "partial" : "error") : "success", message: errors.join(" | ") || undefined };
}

// ---------------------------------------------------------------- CSV import (real data without an API key)

/** Accepts CSV with a header containing Date and Close (e.g. Nasdaq.com or Yahoo export). */
export function parsePriceCsv(csv: string): ProviderBar[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => h.trim().replace(/"/g, "").toLowerCase());
  const di = header.findIndex((h) => h === "date");
  const ci = header.findIndex((h) => h === "close/last" || h === "adj close" || h === "close");
  const adj = header.findIndex((h) => h === "adj close");
  const closeIdx = adj >= 0 ? adj : ci;
  const oi = header.indexOf("open"), hi = header.indexOf("high"), li = header.indexOf("low"), vi = header.indexOf("volume");
  if (di < 0 || closeIdx < 0) throw new Error("CSV needs 'Date' and 'Close' (or 'Close/Last' / 'Adj Close') columns.");
  const n = (v: string | undefined) => {
    if (v == null) return null;
    const x = Number(v.replace(/[$",]/g, "").trim());
    return Number.isFinite(x) ? x : null;
  };
  const out: ProviderBar[] = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const raw = c[di]?.replace(/"/g, "").trim();
    if (!raw) continue;
    const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const iso = m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : raw.slice(0, 10);
    const ts = new Date(`${iso}T00:00:00Z`);
    const close = n(c[closeIdx]);
    if (Number.isNaN(ts.getTime()) || close == null) continue;
    out.push({ ts, close, open: oi >= 0 ? n(c[oi]) : null, high: hi >= 0 ? n(c[hi]) : null, low: li >= 0 ? n(c[li]) : null, volume: vi >= 0 ? n(c[vi]) : null });
  }
  return out.sort((a, b) => a.ts.getTime() - b.ts.getTime());
}

// ---------------------------------------------------------------- readers

export type QuoteView = typeof s.quotes.$inferSelect & { freshness: Freshness; marketStatus: MarketStatus };

export async function getQuote(symbol = PRIMARY): Promise<QuoteView | null> {
  const db = await getDb();
  const [q] = await db.select().from(s.quotes).where(eq(s.quotes.symbol, symbol));
  if (!q) return null;
  const status = await getMarketStatus();
  return { ...q, freshness: quoteFreshness(q.asOf, status.isOpen), marketStatus: status };
}

export async function getBars(symbol: string, interval: "1day" | "1week" | "5min", sinceDays?: number) {
  const db = await getDb();
  const conds = [eq(s.priceBars.symbol, symbol), eq(s.priceBars.interval, interval)];
  if (sinceDays != null) conds.push(gte(s.priceBars.ts, new Date(Date.now() - sinceDays * 86_400_000)));
  return db.select({ ts: s.priceBars.ts, close: s.priceBars.close, volume: s.priceBars.volume, retrievedAt: s.priceBars.retrievedAt, source: s.priceBars.source }).from(s.priceBars).where(and(...conds)).orderBy(asc(s.priceBars.ts));
}

export async function rangeFromBars(symbol: string, days: number) {
  const bars = await getBars(symbol, "1day", days);
  if (!bars.length) return null;
  return { high: Math.max(...bars.map((b) => b.close)), low: Math.min(...bars.map((b) => b.close)) };
}

export const CHART_RANGES = ["1D", "1W", "1M", "3M", "6M", "1Y", "5Y", "MAX"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export async function getChartBars(symbol: string, range: ChartRange) {
  switch (range) {
    case "1D": {
      const bars = await getBars(symbol, "5min", 5);
      if (!bars.length) return { bars, interval: "5min" as const };
      const lastDay = bars[bars.length - 1].ts.toISOString().slice(0, 10);
      return { bars: bars.filter((b) => b.ts.toISOString().slice(0, 10) === lastDay), interval: "5min" as const };
    }
    case "1W":
      return { bars: await getBars(symbol, "1day", 8), interval: "1day" as const };
    case "1M":
      return { bars: await getBars(symbol, "1day", 31), interval: "1day" as const };
    case "3M":
      return { bars: await getBars(symbol, "1day", 92), interval: "1day" as const };
    case "6M":
      return { bars: await getBars(symbol, "1day", 183), interval: "1day" as const };
    case "1Y":
      return { bars: await getBars(symbol, "1day", 366), interval: "1day" as const };
    case "5Y":
      return { bars: await getBars(symbol, "1day", 5 * 366), interval: "1day" as const };
    case "MAX": {
      const w = await getBars(symbol, "1week");
      return w.length ? { bars: w, interval: "1week" as const } : { bars: await getBars(symbol, "1day"), interval: "1day" as const };
    }
  }
}

export async function getMacroSeries(ids: string[], sinceDays = 400) {
  const db = await getDb();
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  const rows = await db
    .select()
    .from(s.macroObservations)
    .where(and(inArray(s.macroObservations.seriesId, ids), gte(s.macroObservations.date, since)))
    .orderBy(asc(s.macroObservations.date));
  const out: Record<string, { date: string; value: number; retrievedAt: Date }[]> = {};
  for (const r of rows) (out[r.seriesId] ??= []).push({ date: r.date, value: r.value, retrievedAt: r.retrievedAt });
  return out;
}

export function macroFreshness(rows: { retrievedAt: Date }[] | undefined): Freshness {
  if (!rows?.length) return ageFreshness(null, 0);
  return ageFreshness(rows[rows.length - 1].retrievedAt, 72, new Date(), "Daily (FRED, ~1 day lag)");
}

export async function latestUsdPerEur(): Promise<{ rate: number; date: string } | null> {
  const db = await getDb();
  const [r] = await db.select().from(s.macroObservations).where(eq(s.macroObservations.seriesId, "DEXUSEU")).orderBy(desc(s.macroObservations.date)).limit(1);
  return r ? { rate: r.value, date: r.date } : null;
}
