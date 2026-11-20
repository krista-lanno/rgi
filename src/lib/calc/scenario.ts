/**
 * Hypothetical scenario simulator. Produces illustrative monthly price paths and compares
 * purchase approaches. Nothing here is a forecast.
 */

export type ScenarioKind = "growth" | "correction" | "crash" | "deterioration";

export type ScenarioInput = {
  kind: ScenarioKind;
  startPrice: number;
  months: number; // horizon
  declinePct: number; // peak-to-trough for correction/crash/deterioration
  declineMonths: number; // months to reach the trough
  recoveryPct: number; // % gain from trough by the end of the horizon
  annualGrowthPct: number; // used by "growth"
  budget: number;
  reservePct: number; // share of budget held back for deeper declines
  stages: number; // number of regular purchases
  intervalMonths: number; // months between regular purchases
  reserveTriggerPct: number; // deploy reserve if price falls this much below start
  waitTriggerPct: number; // "wait for a correction" buys only after this decline
  thesisBreakMonth: number; // deterioration: from this month the plan pauses purchases
};

export const SCENARIO_DEFAULTS: Record<ScenarioKind, Omit<ScenarioInput, "startPrice" | "budget">> = {
  growth: { kind: "growth", months: 24, declinePct: 0, declineMonths: 0, recoveryPct: 0, annualGrowthPct: 20, reservePct: 15, stages: 4, intervalMonths: 1, reserveTriggerPct: 30, waitTriggerPct: 20, thesisBreakMonth: 99 },
  correction: { kind: "correction", months: 24, declinePct: 20, declineMonths: 4, recoveryPct: 35, annualGrowthPct: 0, reservePct: 15, stages: 4, intervalMonths: 1, reserveTriggerPct: 15, waitTriggerPct: 20, thesisBreakMonth: 99 },
  crash: { kind: "crash", months: 36, declinePct: 45, declineMonths: 10, recoveryPct: 60, annualGrowthPct: 0, reservePct: 15, stages: 4, intervalMonths: 2, reserveTriggerPct: 30, waitTriggerPct: 20, thesisBreakMonth: 99 },
  deterioration: { kind: "deterioration", months: 36, declinePct: 50, declineMonths: 12, recoveryPct: 5, annualGrowthPct: 0, reservePct: 15, stages: 4, intervalMonths: 2, reserveTriggerPct: 30, waitTriggerPct: 20, thesisBreakMonth: 4 },
};

export function pricePath(i: ScenarioInput): number[] {
  const path: number[] = [];
  for (let m = 0; m <= i.months; m++) {
    if (i.kind === "growth") {
      path.push(i.startPrice * Math.pow(1 + i.annualGrowthPct / 100, m / 12));
      continue;
    }
    const trough = i.startPrice * (1 - i.declinePct / 100);
    const dm = Math.max(1, i.declineMonths);
    if (m <= dm) {
      path.push(i.startPrice + ((trough - i.startPrice) * m) / dm);
    } else {
      const rest = Math.max(1, i.months - dm);
      const end = trough * (1 + i.recoveryPct / 100);
      path.push(trough * Math.pow(end / trough, (m - dm) / rest));
    }
  }
  return path;
}

export type Purchase = { month: number; price: number; amount: number; shares: number; label: string };

export type StrategyOutcome = {
  key: "lump" | "staged" | "wait";
  label: string;
  description: string;
  purchases: Purchase[];
  invested: number;
  cash: number;
  shares: number;
  avgPrice: number | null;
  finalValue: number; // holdings + uninvested cash
  gainPct: number; // vs budget
  worstPositionPct: number | null; // worst unrealised % on invested money along the path
  valuePath: number[]; // holdings + cash per month
};

export function simulate(i: ScenarioInput) {
  const path = pricePath(i);
  const finalPrice = path[path.length - 1];

  const run = (key: StrategyOutcome["key"], label: string, description: string, decide: (m: number, price: number, state: { cash: number; purchases: Purchase[] }) => { amount: number; label: string }[]): StrategyOutcome => {
    let cash = i.budget;
    let shares = 0;
    const purchases: Purchase[] = [];
    const valuePath: number[] = [];
    let worst: number | null = null;
    let invested = 0;
    path.forEach((price, m) => {
      for (const d of decide(m, price, { cash, purchases })) {
        const amount = Math.min(d.amount, cash);
        if (amount <= 0.0001) continue;
        const sh = amount / price;
        shares += sh;
        cash -= amount;
        invested += amount;
        purchases.push({ month: m, price, amount, shares: sh, label: d.label });
      }
      valuePath.push(shares * price + cash);
      if (invested > 0) {
        const pct = ((shares * price - invested) / invested) * 100;
        worst = worst == null ? pct : Math.min(worst, pct);
      }
    });
    const finalValue = shares * finalPrice + cash;
    return { key, label, description, purchases, invested, cash, shares, avgPrice: shares > 0 ? invested / shares : null, finalValue, gainPct: (finalValue / i.budget - 1) * 100, worstPositionPct: worst, valuePath };
  };

  const lump = run("lump", "Everything now", "Invest the whole budget in month 0.", (m) => (m === 0 ? [{ amount: i.budget, label: "Lump sum" }] : []));

  const reserve = (i.budget * i.reservePct) / 100;
  const perStage = (i.budget - reserve) / Math.max(1, i.stages);
  let reserveUsed = false;
  const staged = run(
    "staged",
    "Balanced staged plan",
    i.kind === "deterioration"
      ? `Regular purchases, but the plan pauses from month ${i.thesisBreakMonth} because the thesis has weakened. Reserve is not used while fundamentals deteriorate.`
      : `${i.stages} purchases every ${i.intervalMonths} month(s); ${i.reservePct}% reserve used only after a ${i.reserveTriggerPct}% decline.`,
    (m, price) => {
      const paused = i.kind === "deterioration" && m >= i.thesisBreakMonth;
      if (paused) return [];
      const out: { amount: number; label: string }[] = [];
      const idx = m / Math.max(1, i.intervalMonths);
      if (Number.isInteger(idx) && idx < i.stages) out.push({ amount: perStage, label: `Stage ${idx + 1}` });
      if (!reserveUsed && reserve > 0 && price <= i.startPrice * (1 - i.reserveTriggerPct / 100)) {
        reserveUsed = true;
        out.push({ amount: reserve, label: "Reserve" });
      }
      return out;
    },
  );

  let waited = false;
  const wait = run("wait", "Wait for a correction", `Hold cash until the price is ${i.waitTriggerPct}% below the start, then invest everything.`, (_m, price) => {
    if (!waited && price <= i.startPrice * (1 - i.waitTriggerPct / 100)) {
      waited = true;
      return [{ amount: i.budget, label: "After correction" }];
    }
    return [];
  });

  return { path, finalPrice, outcomes: [lump, staged, wait] };
}

export function scenarioNarrative(kind: ScenarioKind, outcomes: StrategyOutcome[], finalPrice: number, startPrice: number): string[] {
  const [lump, staged, wait] = outcomes;
  const notes: string[] = [];
  const move = (finalPrice / startPrice - 1) * 100;
  notes.push(`In this hypothetical path the price ends ${move >= 0 ? "up" : "down"} ${Math.abs(move).toFixed(0)}% from the starting price.`);
  if (kind === "growth") {
    notes.push(wait.invested === 0
      ? "Waiting for a correction never triggered: the money stayed in cash while the price rose. This is the cost of endless waiting."
      : "The correction trigger was reached, so the waiting approach did invest.");
    notes.push("Gradual accumulation captures part of the rise while keeping a reserve; it gives up some upside compared with investing everything at once.");
  } else if (kind === "correction" || kind === "crash") {
    notes.push(`The staged plan's average price is ${staged.avgPrice ? staged.avgPrice.toFixed(2) : "n/a"} vs ${lump.avgPrice?.toFixed(2)} for buying everything at once, because later stages bought lower.`);
    notes.push(`At the worst point, money already invested in the staged plan was ${staged.worstPositionPct?.toFixed(0) ?? "0"}% under water. Keeping a reserve is what allows buying during the decline.`);
    if (kind === "crash") notes.push("Recovery can take years. Only money you will not need for a long time should be exposed to a 30-50% drawdown.");
  } else {
    notes.push("Here buying more on the way down is not helpful: the price does not recover because the business itself weakened.");
    notes.push(`Pausing the plan left ${staged.cash.toFixed(0)} uninvested, which limits losses compared with continuing to buy. A falling price is not automatically an opportunity.`);
  }
  return notes;
}
