export type FreshnessState = "live" | "delayed" | "last_close" | "stale" | "historical" | "unavailable";

export type Freshness = { state: FreshnessState; label: string; detail: string };

const MIN = 60_000;

/** NYSE regular session estimate (no holiday calendar). Used only when Finnhub market status is unavailable. */
export function estimateUsMarketSession(now = new Date()): "pre-market" | "regular" | "post-market" | "closed" {
  const ny = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const day = ny.getDay();
  if (day === 0 || day === 6) return "closed";
  const mins = ny.getHours() * 60 + ny.getMinutes();
  if (mins >= 4 * 60 && mins < 9 * 60 + 30) return "pre-market";
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) return "regular";
  if (mins >= 16 * 60 && mins < 20 * 60) return "post-market";
  return "closed";
}

/**
 * Classifies a quote by the age of the provider's own price timestamp — never by when we fetched it.
 * live: market open and price < 3 min old; delayed: < 30 min; last_close: market closed and price from
 * the latest session; stale: anything older than expected.
 */
export function quoteFreshness(asOf: Date | null, marketOpen: boolean | null, now = new Date()): Freshness {
  if (!asOf) return { state: "unavailable", label: "Unavailable", detail: "No price has been retrieved yet." };
  const age = (now.getTime() - asOf.getTime()) / MIN;
  if (marketOpen) {
    if (age <= 3) return { state: "live", label: "Live", detail: "Market open; price updated within the last 3 minutes." };
    if (age <= 30) return { state: "delayed", label: `Delayed ~${Math.round(age)} min`, detail: "Market open; this price is not real-time." };
    return { state: "stale", label: "Stale", detail: `Market open but the last price is ${Math.round(age)} minutes old. Refresh or check the data provider.` };
  }
  if (age <= 4 * 24 * 60) return { state: "last_close", label: "Last close", detail: "Market closed; showing the most recent session's price." };
  return { state: "stale", label: "Stale", detail: `Last price is ${Math.round(age / 1440)} days old.` };
}

export function ageFreshness(retrievedAt: Date | null, maxAgeHours: number, now = new Date(), historicalLabel = "Daily close"): Freshness {
  if (!retrievedAt) return { state: "unavailable", label: "Unavailable", detail: "Not retrieved yet." };
  const ageH = (now.getTime() - retrievedAt.getTime()) / 3_600_000;
  if (ageH > maxAgeHours) return { state: "stale", label: "Stale", detail: `Last successful update ${Math.round(ageH)} hours ago.` };
  return { state: "historical", label: historicalLabel, detail: "Historical / end-of-day data, not real-time." };
}
