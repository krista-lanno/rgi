import { fetchJson, num, ProviderError } from "./http";
import type { ProviderQuote } from "./twelvedata";

const BASE = "https://finnhub.io/api/v1";
const key = () => process.env.FINNHUB_API_KEY;
export const finnhubConfigured = () => !!key();

function need() {
  if (!key()) throw new ProviderError("Finnhub", "FINNHUB_API_KEY not set", undefined, "not_configured");
}

/** https://finnhub.io/docs/api/quote  (no volume / 52w data on this endpoint) */
export async function fhQuote(symbol: string): Promise<ProviderQuote> {
  need();
  const j = await fetchJson<Record<string, number>>(`${BASE}/quote?symbol=${encodeURIComponent(symbol)}&token=${key()}`, {}, "Finnhub");
  if (!j.c) throw new ProviderError("Finnhub", `no price for ${symbol}`, undefined, "parse");
  return {
    symbol,
    price: j.c,
    change: num(j.d),
    changePct: num(j.dp),
    open: num(j.o),
    high: num(j.h),
    low: num(j.l),
    prevClose: num(j.pc),
    volume: null,
    fiftyTwoWeekHigh: null,
    fiftyTwoWeekLow: null,
    isMarketOpen: null,
    asOf: j.t ? new Date(j.t * 1000) : new Date(),
    source: "finnhub",
  };
}

export type MarketStatus = { isOpen: boolean; session: "pre-market" | "regular" | "post-market" | "closed"; holiday: string | null; source: "finnhub" | "estimated" };

/** https://finnhub.io/docs/api/market-status */
export async function fhMarketStatus(): Promise<MarketStatus> {
  need();
  const j = await fetchJson<{ isOpen: boolean; session: string | null; holiday: string | null }>(`${BASE}/stock/market-status?exchange=US&token=${key()}`, {}, "Finnhub");
  const session = (j.session ?? "closed") as MarketStatus["session"];
  return { isOpen: j.isOpen, session: ["pre-market", "regular", "post-market"].includes(session) ? session : "closed", holiday: j.holiday, source: "finnhub" };
}

export type FhNews = { headline: string; url: string; source: string; datetime: number; summary: string; category: string; related: string };

/** https://finnhub.io/docs/api/company-news (free tier: ~1 year back, North American companies) */
export async function fhCompanyNews(symbol: string, from: string, to: string): Promise<FhNews[]> {
  need();
  return fetchJson<FhNews[]>(`${BASE}/company-news?symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}&token=${key()}`, {}, "Finnhub");
}
