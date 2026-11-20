export type Bar = { ts: Date; close: number };

export type DrawdownEpisode = {
  peakDate: Date;
  peakClose: number;
  troughDate: Date;
  troughClose: number;
  declinePct: number; // positive number, e.g. 37.2
  durationDays: number; // peak -> trough
  recoveryDate: Date | null; // first close >= peak after trough
  recoveryDays: number | null; // trough -> recovery
  ongoing: boolean;
};

const DAY = 86_400_000;
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);

/**
 * Finds peak-to-trough declines of at least `minDeclinePct` using closing prices.
 * An episode starts at a running high, and ends when price closes back at or above that high.
 */
export function findDrawdowns(bars: Bar[], minDeclinePct = 20): DrawdownEpisode[] {
  const out: DrawdownEpisode[] = [];
  if (bars.length < 2) return out;
  const sorted = [...bars].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  let peak = sorted[0];
  let trough = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const b = sorted[i];
    if (b.close >= peak.close) {
      const decline = (1 - trough.close / peak.close) * 100;
      if (decline >= minDeclinePct) {
        out.push(episode(peak, trough, b));
      }
      peak = b;
      trough = b;
    } else if (b.close < trough.close) {
      trough = b;
    }
  }
  const decline = (1 - trough.close / peak.close) * 100;
  if (decline >= minDeclinePct) out.push(episode(peak, trough, null));
  return out;
}

function episode(peak: Bar, trough: Bar, recovery: Bar | null): DrawdownEpisode {
  return {
    peakDate: peak.ts,
    peakClose: peak.close,
    troughDate: trough.ts,
    troughClose: trough.close,
    declinePct: (1 - trough.close / peak.close) * 100,
    durationDays: days(peak.ts, trough.ts),
    recoveryDate: recovery?.ts ?? null,
    recoveryDays: recovery ? days(trough.ts, recovery.ts) : null,
    ongoing: !recovery,
  };
}

/** Drawdown series (% below running high) for charting. */
export function drawdownSeries(bars: Bar[]): { ts: Date; drawdownPct: number }[] {
  let max = -Infinity;
  return [...bars]
    .sort((a, b) => a.ts.getTime() - b.ts.getTime())
    .map((b) => {
      max = Math.max(max, b.close);
      return { ts: b.ts, drawdownPct: -((1 - b.close / max) * 100) };
    });
}

/** % change from the last close on or before `from` to the latest bar. */
export function changeSince(bars: Bar[], from: Date, latest?: number): number | null {
  if (!bars.length) return null;
  const sorted = [...bars].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  let base: Bar | undefined;
  for (const b of sorted) {
    if (b.ts.getTime() <= from.getTime()) base = b;
    else break;
  }
  if (!base) return null;
  const last = latest ?? sorted[sorted.length - 1].close;
  return (last / base.close - 1) * 100;
}

export function performance(bars: Bar[], latest: number | null, now = new Date()) {
  const sub = (d: number) => new Date(now.getTime() - d * DAY);
  const ytdStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1) - DAY); // last close of previous year
  const l = latest ?? undefined;
  return {
    week: changeSince(bars, sub(7), l),
    month: changeSince(bars, sub(30), l),
    threeMonth: changeSince(bars, sub(91), l),
    ytd: changeSince(bars, ytdStart, l),
    year: changeSince(bars, sub(365), l),
  };
}

export function highLow(bars: Bar[], sinceDays: number | null, now = new Date()) {
  const cutoff = sinceDays == null ? -Infinity : now.getTime() - sinceDays * DAY;
  const sel = bars.filter((b) => b.ts.getTime() >= cutoff);
  if (!sel.length) return null;
  let hi = sel[0];
  let lo = sel[0];
  for (const b of sel) {
    if (b.close > hi.close) hi = b;
    if (b.close < lo.close) lo = b;
  }
  return { high: hi.close, highDate: hi.ts, low: lo.close, lowDate: lo.ts };
}

export function movingAverage(bars: Bar[], window: number): { ts: Date; value: number | null }[] {
  const sorted = [...bars].sort((a, b) => a.ts.getTime() - b.ts.getTime());
  let sum = 0;
  return sorted.map((b, i) => {
    sum += b.close;
    if (i >= window) sum -= sorted[i - window].close;
    return { ts: b.ts, value: i >= window - 1 ? sum / window : null };
  });
}

/** Annualised volatility of daily log returns over the last `window` bars. */
export function annualizedVolatility(bars: Bar[], window = 30): number | null {
  const sorted = [...bars].sort((a, b) => a.ts.getTime() - b.ts.getTime()).slice(-(window + 1));
  if (sorted.length < 10) return null;
  const rets: number[] = [];
  for (let i = 1; i < sorted.length; i++) rets.push(Math.log(sorted[i].close / sorted[i - 1].close));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

/**
 * Very simple swing-based support/resistance estimate: recent local minima/maxima (window of +/- k bars)
 * nearest below/above the current price. A technical heuristic, not a prediction.
 */
export function supportResistance(bars: Bar[], current: number, lookback = 250, k = 5) {
  const sorted = [...bars].sort((a, b) => a.ts.getTime() - b.ts.getTime()).slice(-lookback);
  const lows: number[] = [];
  const highs: number[] = [];
  for (let i = k; i < sorted.length - k; i++) {
    const win = sorted.slice(i - k, i + k + 1).map((b) => b.close);
    if (sorted[i].close === Math.min(...win)) lows.push(sorted[i].close);
    if (sorted[i].close === Math.max(...win)) highs.push(sorted[i].close);
  }
  const support = lows.filter((v) => v < current).sort((a, b) => b - a).slice(0, 2);
  const resistance = highs.filter((v) => v > current).sort((a, b) => a - b).slice(0, 2);
  return { support, resistance };
}

export type DeclineDiagnosis = {
  kind: "company_specific" | "sector_wide" | "market_wide" | "no_significant_decline" | "insufficient_data";
  explanation: string;
};

/**
 * Compares NVDA's move with the Nasdaq and the semiconductor ETF over the same window.
 * Thresholds are deliberately simple and explained to the user.
 */
export function diagnoseDecline(nvda: number | null, nasdaq: number | null, semis: number | null, windowLabel = "the last month"): DeclineDiagnosis {
  if (nvda == null || nasdaq == null) {
    return { kind: "insufficient_data", explanation: "Not enough market data to compare NVIDIA with the broader market. Configure Twelve Data and FRED keys in Settings." };
  }
  const f = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const semisTxt = semis != null ? `, semiconductors (SOXX) ${f(semis)}` : "";
  const base = `Over ${windowLabel}: NVIDIA ${f(nvda)}, Nasdaq ${f(nasdaq)}${semisTxt}.`;
  if (nvda > -5) return { kind: "no_significant_decline", explanation: `${base} No significant decline to diagnose.` };
  const gapMarket = nvda - nasdaq;
  const gapSemis = semis != null ? nvda - semis : null;
  if (gapMarket > -5 && nasdaq <= -3) {
    return { kind: "market_wide", explanation: `${base} NVIDIA is falling roughly in line with the broad market, which points to a market-wide move rather than a company-specific problem.` };
  }
  if (gapSemis != null && gapSemis > -5 && semis! <= -5) {
    return { kind: "sector_wide", explanation: `${base} NVIDIA is moving with the semiconductor sector, which suggests sector-wide pressure (e.g. AI sentiment, rates, export policy) more than an NVIDIA-only issue.` };
  }
  return {
    kind: "company_specific",
    explanation: `${base} NVIDIA is underperforming both the market${semis != null ? " and its sector" : ""} by a wide margin, which suggests a company-specific driver. Check the Newsroom and fundamentals before treating it as an opportunity.`,
  };
}
