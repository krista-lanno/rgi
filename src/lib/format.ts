const TZ = "Europe/Tallinn";

export const fmtMoney = (n: number | null | undefined, currency = "EUR", digits = 2) =>
  n == null || !Number.isFinite(n) ? "—" : new Intl.NumberFormat(currency === "USD" ? "en-US" : "en-IE", { style: "currency", currency, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);

export const fmtUsd = (n: number | null | undefined, digits = 2) => fmtMoney(n, "USD", digits);

export const fmtNum = (n: number | null | undefined, digits = 2) => (n == null || !Number.isFinite(n) ? "—" : new Intl.NumberFormat("en-IE", { maximumFractionDigits: digits }).format(n));

export const fmtPct = (n: number | null | undefined, digits = 1, signed = true) => (n == null || !Number.isFinite(n) ? "—" : `${signed && n > 0 ? "+" : ""}${n.toFixed(digits)}%`);

export const fmtPts = (n: number | null | undefined, digits = 1) => (n == null || !Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(digits)} pts`);

export function fmtCompact(n: number | null | undefined, prefix = "$") {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e12) return `${sign}${prefix}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}${prefix}${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}${prefix}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}${prefix}${(a / 1e3).toFixed(1)}K`;
  return `${sign}${prefix}${a.toFixed(0)}`;
}

export const fmtDateTime = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d)) : "—";

export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(typeof d === "string" && d.length === 10 ? `${d}T12:00:00Z` : d)) : "—";

export function fmtAgo(d: Date | string | null | undefined) {
  if (!d) return "never";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export const humanize = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "—");
