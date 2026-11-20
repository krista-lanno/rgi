import { fetchJson, num, ProviderError } from "./http";

const BASE = "https://api.twelvedata.com";
const key = () => process.env.TWELVE_DATA_API_KEY;
export const twelveDataConfigured = () => !!key();

// Free tier: 8 API credits per minute. Throttle in-process so a refresh run never trips the limit.
const PER_MINUTE = Number(process.env.TWELVE_DATA_CREDITS_PER_MINUTE ?? 8);
const calls: number[] = [];
async function throttle(credits = 1) {
  for (;;) {
    const now = Date.now();
    while (calls.length && now - calls[0] > 60_000) calls.shift();
    if (calls.length + credits <= PER_MINUTE) {
      for (let i = 0; i < credits; i++) calls.push(now);
      return;
    }
    await new Promise((r) => setTimeout(r, 60_000 - (now - calls[0]) + 250));
  }
}

type TdError = { status?: string; code?: number; message?: string };

function check<T extends TdError>(j: T): T {
  if (j.status === "error") {
    const kind = j.code === 429 ? "rate_limited" : "http";
    throw new ProviderError("Twelve Data", j.message ?? "unknown error", j.code, kind);
  }
  return j;
}

export type ProviderQuote = {
  symbol: string;
  price: number;
  change: number | null;
  changePct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  volume: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  isMarketOpen: boolean | null;
  asOf: Date;
  source: string;
};

/** https://twelvedata.com/docs#quote */
export async function tdQuote(symbol: string): Promise<ProviderQuote> {
  if (!key()) throw new ProviderError("Twelve Data", "TWELVE_DATA_API_KEY not set", undefined, "not_configured");
  await throttle();
  const j = check(
    await fetchJson<Record<string, any>>(`${BASE}/quote?symbol=${encodeURIComponent(symbol)}&apikey=${key()}`, {}, "Twelve Data"),
  );
  const price = num(j.close);
  if (price == null) throw new ProviderError("Twelve Data", `no price in quote for ${symbol}`, undefined, "parse");
  // `timestamp` is the bar time (unix s); `last_quote_at` (if present) is when the price was last updated.
  const t = num(j.last_quote_at) ?? num(j.timestamp);
  return {
    symbol,
    price,
    change: num(j.change),
    changePct: num(j.percent_change),
    open: num(j.open),
    high: num(j.high),
    low: num(j.low),
    prevClose: num(j.previous_close),
    volume: num(j.volume),
    fiftyTwoWeekHigh: num(j.fifty_two_week?.high),
    fiftyTwoWeekLow: num(j.fifty_two_week?.low),
    isMarketOpen: typeof j.is_market_open === "boolean" ? j.is_market_open : null,
    asOf: t ? new Date(t * 1000) : new Date(),
    source: "twelvedata",
  };
}

export type ProviderBar = { ts: Date; open: number | null; high: number | null; low: number | null; close: number; volume: number | null };

/** https://twelvedata.com/docs#time-series  (max 5000 points per request) */
export async function tdTimeSeries(symbol: string, interval: "1day" | "1week" | "5min" | "1h", opts: { outputsize?: number; startDate?: string; endDate?: string } = {}): Promise<ProviderBar[]> {
  if (!key()) throw new ProviderError("Twelve Data", "TWELVE_DATA_API_KEY not set", undefined, "not_configured");
  const p = new URLSearchParams({ symbol, interval, apikey: key()!, outputsize: String(opts.outputsize ?? 5000), order: "ASC", timezone: "UTC" });
  if (opts.startDate) p.set("start_date", opts.startDate);
  if (opts.endDate) p.set("end_date", opts.endDate);
  await throttle();
  const j = check(await fetchJson<{ values?: Record<string, string>[] } & TdError>(`${BASE}/time_series?${p}`, { timeoutMs: 30_000 }, "Twelve Data"));
  return (j.values ?? [])
    .map((v) => ({
      ts: new Date(v.datetime.length <= 10 ? `${v.datetime}T00:00:00Z` : `${v.datetime.replace(" ", "T")}Z`),
      open: num(v.open),
      high: num(v.high),
      low: num(v.low),
      close: num(v.close) ?? NaN,
      volume: num(v.volume),
    }))
    .filter((b) => Number.isFinite(b.close));
}
