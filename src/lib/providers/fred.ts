import { fetchJson, num, ProviderError } from "./http";

const key = () => process.env.FRED_API_KEY;
export const fredConfigured = () => !!key();

export const FRED_SERIES = {
  DGS10: { label: "US 10-year Treasury yield", unit: "%" },
  DGS2: { label: "US 2-year Treasury yield", unit: "%" },
  VIXCLS: { label: "VIX (volatility index)", unit: "" },
  NASDAQCOM: { label: "Nasdaq Composite", unit: "" },
  SP500: { label: "S&P 500", unit: "" },
  DEXUSEU: { label: "USD per EUR", unit: "" },
} as const;
export type FredSeriesId = keyof typeof FRED_SERIES;

/** https://fred.stlouisfed.org/docs/api/fred/series_observations.html  (daily, published with ~1 day lag) */
export async function fredObservations(seriesId: string, start: string): Promise<{ date: string; value: number }[]> {
  if (!key()) throw new ProviderError("FRED", "FRED_API_KEY not set", undefined, "not_configured");
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${key()}&file_type=json&observation_start=${start}`;
  const j = await fetchJson<{ observations?: { date: string; value: string }[] }>(url, {}, "FRED");
  return (j.observations ?? []).flatMap((o) => {
    const v = num(o.value);
    return v == null ? [] : [{ date: o.date, value: v }];
  });
}
