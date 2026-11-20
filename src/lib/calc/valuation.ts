export type QuarterRow = {
  fiscalYear: number;
  fiscalQuarter: number;
  periodEnd: string;
  values: Record<string, number | undefined>;
  derived: Record<string, boolean>;
};

/** Sum of the last 4 consecutive quarters for a metric, or null if any is missing. */
export function ttm(quarters: QuarterRow[], metric: string, endIndex = quarters.length - 1): number | null {
  if (endIndex < 3) return null;
  let sum = 0;
  for (let i = endIndex - 3; i <= endIndex; i++) {
    const v = quarters[i]?.values[metric];
    if (v == null) return null;
    sum += v;
  }
  // consecutive check: last 4 quarter ends must span roughly one year
  const span = (Date.parse(quarters[endIndex].periodEnd) - Date.parse(quarters[endIndex - 3].periodEnd)) / 86_400_000;
  if (span < 250 || span > 300) return null;
  return sum;
}

export type Valuation = {
  marketCap: number | null;
  trailingPE: number | null;
  priceToSales: number | null;
  evToEbitda: number | null;
  fcfYieldPct: number | null;
  ttmRevenue: number | null;
  ttmNetIncome: number | null;
  ttmFcf: number | null;
  ttmEbitda: number | null;
  enterpriseValue: number | null;
  missing: string[];
};

export function computeValuation(price: number | null, quarters: QuarterRow[], instants: { sharesOutstanding: number | null; cash: number | null; securities: number | null; debt: number | null }): Valuation {
  const missing: string[] = [];
  const rev = ttm(quarters, "revenue");
  const ni = ttm(quarters, "net_income");
  const ocf = ttm(quarters, "operating_cash_flow");
  const capex = ttm(quarters, "capex");
  const opInc = ttm(quarters, "operating_income");
  const da = ttm(quarters, "d_and_a");
  if (price == null) missing.push("current price");
  if (instants.sharesOutstanding == null) missing.push("shares outstanding");
  const mcap = price != null && instants.sharesOutstanding ? price * instants.sharesOutstanding : null;
  const fcf = ocf != null && capex != null ? ocf - capex : null;
  const ebitda = opInc != null && da != null ? opInc + da : null;
  const ev = mcap != null ? mcap + (instants.debt ?? 0) - (instants.cash ?? 0) - (instants.securities ?? 0) : null;
  if (rev == null) missing.push("4 quarters of revenue");
  if (ebitda == null) missing.push("D&A / operating income for EBITDA");
  return {
    marketCap: mcap,
    trailingPE: mcap != null && ni && ni > 0 ? mcap / ni : null,
    priceToSales: mcap != null && rev ? mcap / rev : null,
    evToEbitda: ev != null && ebitda && ebitda > 0 ? ev / ebitda : null,
    fcfYieldPct: mcap != null && fcf != null ? (fcf / mcap) * 100 : null,
    ttmRevenue: rev,
    ttmNetIncome: ni,
    ttmFcf: fcf,
    ttmEbitda: ebitda,
    enterpriseValue: ev,
    missing,
  };
}

/**
 * Approximate historical trailing P/E at each quarter end:
 * close price at quarter end x diluted weighted shares / TTM net income.
 */
export function historicalPE(quarters: QuarterRow[], closeAt: (isoDate: string) => number | null): { periodEnd: string; label: string; pe: number }[] {
  const out: { periodEnd: string; label: string; pe: number }[] = [];
  quarters.forEach((q, i) => {
    const ni = ttm(quarters, "net_income", i);
    const shares = q.values["diluted_shares"];
    const px = closeAt(q.periodEnd);
    if (ni && ni > 0 && shares && px) out.push({ periodEnd: q.periodEnd, label: `FY${String(q.fiscalYear).slice(2)} Q${q.fiscalQuarter}`, pe: (px * shares) / ni });
  });
  return out;
}

export function pctChange(cur: number | null | undefined, prev: number | null | undefined): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return ((cur - prev) / Math.abs(prev)) * 100;
}

export function percentile(values: number[], v: number): number | null {
  if (!values.length) return null;
  const below = values.filter((x) => x < v).length;
  return (below / values.length) * 100;
}
