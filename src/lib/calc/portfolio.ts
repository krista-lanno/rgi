export type TxInput = {
  side: "buy" | "sell" | string;
  shares: number;
  pricePerShare: number; // USD
  totalAmount: number; // account currency (EUR), excl. fees
  fees: number; // account currency
  strategyId?: number | null;
  stageId?: number | null;
  tradeDate: string;
};

export type PositionResult = {
  shares: number;
  avgPriceUsd: number | null;
  costBasisEur: number; // average-cost basis of shares still held, incl. fees
  costBasisUsd: number; // shares * avg USD price
  grossInvestedEur: number; // all buys incl. fees
  realizedEur: number;
  marketValueUsd: number | null;
  marketValueEur: number | null;
  unrealizedEur: number | null;
  unrealizedUsd: number | null;
  returnPct: number | null; // based on EUR if FX known, else USD
  returnBasis: "EUR" | "USD" | null;
};

const EPS = 1e-9;

/** Average-cost method. Sells reduce cost basis proportionally and realise P/L in EUR. */
export function computePosition(txs: TxInput[], priceUsd: number | null, usdPerEur: number | null): PositionResult {
  const sorted = [...txs].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  let shares = 0;
  let costEur = 0;
  let costUsd = 0;
  let gross = 0;
  let realized = 0;
  for (const t of sorted) {
    if (t.shares <= 0) continue;
    if (t.side === "sell") {
      const qty = Math.min(t.shares, shares);
      if (qty <= EPS) continue;
      const frac = qty / shares;
      const basisOut = costEur * frac;
      realized += t.totalAmount - t.fees - basisOut;
      costEur -= basisOut;
      costUsd -= costUsd * frac;
      shares -= qty;
    } else {
      shares += t.shares;
      costEur += t.totalAmount + t.fees;
      costUsd += t.shares * t.pricePerShare;
      gross += t.totalAmount + t.fees;
    }
  }
  if (shares < EPS) {
    shares = 0;
    costEur = 0;
    costUsd = 0;
  }
  const avg = shares > 0 ? costUsd / shares : null;
  const mvUsd = priceUsd != null ? shares * priceUsd : null;
  const mvEur = mvUsd != null && usdPerEur ? mvUsd / usdPerEur : null;
  const unrealEur = mvEur != null ? mvEur - costEur : null;
  const unrealUsd = mvUsd != null ? mvUsd - costUsd : null;
  let returnPct: number | null = null;
  let basis: "EUR" | "USD" | null = null;
  if (unrealEur != null && costEur > 0) {
    returnPct = (unrealEur / costEur) * 100;
    basis = "EUR";
  } else if (unrealUsd != null && costUsd > 0) {
    returnPct = (unrealUsd / costUsd) * 100;
    basis = "USD";
  }
  return {
    shares: round(shares, 10),
    avgPriceUsd: avg,
    costBasisEur: costEur,
    costBasisUsd: costUsd,
    grossInvestedEur: gross,
    realizedEur: realized,
    marketValueUsd: mvUsd,
    marketValueEur: mvEur,
    unrealizedEur: unrealEur,
    unrealizedUsd: unrealUsd,
    returnPct,
    returnBasis: basis,
  };
}

export type StageInput = { id: number; plannedAmount: number; status: string; position: number; name: string };

export type BudgetResult = {
  totalBudget: number;
  investedInStrategy: number;
  remainingBudget: number;
  stages: { id: number; planned: number; actual: number; remaining: number; status: string }[];
  remainingPlannedStages: number;
  remainingPlannedAmount: number;
  reserveOk: boolean;
};

export function computeBudget(totalBudget: number, minCashReserve: number, stages: StageInput[], txs: TxInput[], strategyId: number): BudgetResult {
  const buys = txs.filter((t) => t.side !== "sell" && t.strategyId === strategyId);
  const invested = buys.reduce((a, t) => a + t.totalAmount + t.fees, 0);
  const perStage = stages
    .sort((a, b) => a.position - b.position)
    .map((st) => {
      const actual = buys.filter((t) => t.stageId === st.id).reduce((a, t) => a + t.totalAmount + t.fees, 0);
      return { id: st.id, planned: st.plannedAmount, actual, remaining: Math.max(0, st.plannedAmount - actual), status: st.status };
    });
  const open = perStage.filter((s) => s.status !== "completed" && s.status !== "skipped");
  const remaining = totalBudget - invested;
  return {
    totalBudget,
    investedInStrategy: invested,
    remainingBudget: remaining,
    stages: perStage,
    remainingPlannedStages: open.length,
    remainingPlannedAmount: open.reduce((a, s) => a + s.remaining, 0),
    reserveOk: remaining >= minCashReserve,
  };
}

export type EtfHolding = { ticker: string; valueEur: number; nvdaWeightPct: number };

export type ExposureResult = {
  directValueEur: number;
  directValueIsCostBasis: boolean;
  indirectValueEur: number;
  portfolioValueEur: number;
  directPct: number | null;
  indirectPct: number | null;
  totalPct: number | null;
  level: "none" | "below_target" | "within_target" | "above_target" | "concentration_warning";
  message: string;
  breakdown: { ticker: string; valueEur: number; nvdaWeightPct: number; nvdaValueEur: number }[];
};

export function computeExposure(args: {
  directMarketValueEur: number | null;
  directCostBasisEur: number;
  etfHoldings: EtfHolding[];
  otherHoldingsValueEur: number;
  targetMinPct: number;
  targetMaxPct: number;
  warningPct: number;
}): ExposureResult {
  const directIsCost = args.directMarketValueEur == null;
  const direct = args.directMarketValueEur ?? args.directCostBasisEur;
  const breakdown = args.etfHoldings.map((h) => ({ ...h, nvdaValueEur: (h.valueEur * h.nvdaWeightPct) / 100 }));
  const indirect = breakdown.reduce((a, b) => a + b.nvdaValueEur, 0);
  const etfTotal = args.etfHoldings.reduce((a, b) => a + b.valueEur, 0);
  const total = direct + etfTotal + args.otherHoldingsValueEur;
  if (total <= 0) {
    return {
      directValueEur: direct,
      directValueIsCostBasis: directIsCost,
      indirectValueEur: indirect,
      portfolioValueEur: 0,
      directPct: null,
      indirectPct: null,
      totalPct: null,
      level: "none",
      message: "Add your other holdings (VWCE and individual stocks) in Settings to see NVIDIA exposure as a share of your whole portfolio.",
      breakdown,
    };
  }
  const directPct = (direct / total) * 100;
  const indirectPct = (indirect / total) * 100;
  const totalPct = directPct + indirectPct;
  let level: ExposureResult["level"];
  let message: string;
  if (totalPct > args.warningPct || directPct > args.warningPct) {
    level = "concentration_warning";
    message = `Total NVIDIA exposure is ${totalPct.toFixed(1)}% of your portfolio, above your ${args.warningPct}% single-company warning level. A large drop in one stock would have an outsized effect on your whole portfolio.`;
  } else if (directPct > args.targetMaxPct) {
    level = "above_target";
    message = `Direct NVIDIA is ${directPct.toFixed(1)}% of your portfolio, above your ${args.targetMinPct}-${args.targetMaxPct}% guideline. Consider whether further purchases are needed.`;
  } else if (directPct >= args.targetMinPct) {
    level = "within_target";
    message = `Direct NVIDIA is ${directPct.toFixed(1)}% of your portfolio, within your ${args.targetMinPct}-${args.targetMaxPct}% guideline.`;
  } else {
    level = "below_target";
    message = `Direct NVIDIA is ${directPct.toFixed(1)}% of your portfolio, below your ${args.targetMinPct}-${args.targetMaxPct}% guideline (plus ${indirectPct.toFixed(1)}% indirect via ETFs).`;
  }
  return { directValueEur: direct, directValueIsCostBasis: directIsCost, indirectValueEur: indirect, portfolioValueEur: total, directPct, indirectPct, totalPct, level, message, breakdown };
}

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
