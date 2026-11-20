import { and, asc, desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { computeBudget, computeExposure, computePosition } from "../calc/portfolio";
import { getQuote, latestUsdPerEur } from "./market";

export const USER_ID = 1;

export async function getSettings() {
  const db = await getDb();
  const [row] = await db.select().from(s.userSettings).where(eq(s.userSettings.userId, USER_ID));
  return row;
}

export async function getActiveStrategy() {
  const db = await getDb();
  const [strategy] = await db
    .select()
    .from(s.strategies)
    .where(and(eq(s.strategies.userId, USER_ID), eq(s.strategies.isActive, true)))
    .orderBy(desc(s.strategies.createdAt))
    .limit(1);
  if (!strategy) return null;
  const stages = await db.select().from(s.strategyStages).where(eq(s.strategyStages.strategyId, strategy.id)).orderBy(asc(s.strategyStages.position));
  return { strategy, stages };
}

export async function getTransactions() {
  const db = await getDb();
  return db.select().from(s.transactions).where(eq(s.transactions.userId, USER_ID)).orderBy(desc(s.transactions.tradeDate), desc(s.transactions.id));
}

export const REFERENCE_LEVELS = [10, 15, 20, 30, 40, 50];

export type StageView = typeof s.strategyStages.$inferSelect & {
  actual: number;
  remaining: number;
  triggerLevel: number | null; // USD price for price-based stages
  conditionMet: boolean; // price/time condition met (never an instruction to buy)
  hint: string;
};

export async function getPortfolioState() {
  const [active, txs, settings, quote, fx] = await Promise.all([getActiveStrategy(), getTransactions(), getSettings(), getQuote("NVDA"), latestUsdPerEur()]);
  const price = quote?.price ?? null;
  const txIn = txs.map((t) => ({ ...t, side: t.side }));
  const position = computePosition(txIn, price, fx?.rate ?? null);
  const strategy = active?.strategy ?? null;
  const budget = strategy && active ? computeBudget(strategy.totalBudget, strategy.minCashReserve, active.stages.map((st) => ({ ...st })), txIn, strategy.id) : null;
  const exposure = computeExposure({
    directMarketValueEur: position.marketValueEur,
    directCostBasisEur: position.costBasisEur,
    etfHoldings: settings.etfHoldings,
    otherHoldingsValueEur: settings.otherHoldingsValueEur,
    targetMinPct: settings.targetAllocationMinPct,
    targetMaxPct: settings.targetAllocationMaxPct,
    warningPct: settings.concentrationWarningPct,
  });
  const ref = strategy?.referencePrice ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const reviewDueAt = strategy ? new Date((strategy.lastReviewedAt ?? strategy.createdAt).getTime() + settings.reviewIntervalDays * 86_400_000) : null;
  const stages: StageView[] = (active?.stages ?? []).map((st) => {
    const b = budget?.stages.find((x) => x.id === st.id);
    const level = st.priceDeclinePct != null && ref ? ref * (1 - st.priceDeclinePct / 100) : null;
    let conditionMet = false;
    let hint = "";
    const open = st.status !== "completed" && st.status !== "skipped";
    if (st.triggerType === "price" || st.triggerType === "reserve") {
      if (level != null && price != null) {
        conditionMet = open && price <= level;
        hint = conditionMet
          ? `Price ($${price.toFixed(2)}) is at or below the review level ($${level.toFixed(2)}). This is a prompt to review fundamentals, not an instruction to buy.`
          : `Review level $${level.toFixed(2)} (${st.priceDeclinePct}% below the reference). ${price != null ? `Current price is ${((price / level - 1) * 100).toFixed(1)}% above it.` : ""}`;
      } else hint = level != null ? `Review level $${level.toFixed(2)}. Current price unavailable.` : "Set a reference price to calculate the review level.";
    } else if (st.triggerType === "time") {
      conditionMet = open && !!st.plannedDate && st.plannedDate <= today;
      hint = st.plannedDate ? (conditionMet ? `Planned date ${st.plannedDate} has passed. Re-check the thesis before deciding; a timer is not a reason to buy.` : `Planned review date: ${st.plannedDate}.`) : "Set a planned review date (2-4 weeks after the previous stage).";
    } else if (st.triggerType === "fundamental") {
      hint = st.fundamentalCondition ? `Needs confirmation: ${st.fundamentalCondition}` : "Define the business confirmation you are waiting for.";
    } else if (st.triggerType === "manual") {
      hint = "Your decision; no automatic condition.";
    }
    return { ...st, actual: b?.actual ?? 0, remaining: b?.remaining ?? st.plannedAmount, triggerLevel: level, conditionMet, hint };
  });
  const isOpen = (st: StageView) => st.status !== "completed" && st.status !== "skipped" && st.remaining > 0.005;
  const nextStage = stages.find((st) => isOpen(st) && st.triggerType !== "reserve") ?? stages.find((st) => isOpen(st)) ?? null;
  return {
    strategy,
    stages,
    nextStage,
    txs,
    settings,
    quote,
    fx,
    position,
    budget,
    exposure,
    reviewDueAt,
    reviewDue: reviewDueAt ? reviewDueAt.getTime() <= Date.now() : false,
    referenceLevels: ref ? REFERENCE_LEVELS.map((p) => ({ pct: p, price: ref * (1 - p / 100) })) : [],
  };
}

export type PortfolioState = Awaited<ReturnType<typeof getPortfolioState>>;
