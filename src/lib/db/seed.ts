import type { DB } from "./client";
import * as s from "./schema";
import { DATA_SOURCES, DEFAULT_STAGES, HISTORICAL_CASES, INITIAL_REFERENCE, RISK_INDICATORS } from "./seed-data";

/** Idempotent: safe to run on every start. Never inserts market or financial values. */
export async function ensureSeeded(db: DB) {
  const existingUsers = await db.select({ id: s.users.id }).from(s.users).limit(1);
  if (existingUsers.length === 0) {
    const [user] = await db.insert(s.users).values({ displayName: "Investor" }).returning();
    await db.insert(s.userSettings).values({ userId: user.id });
    await createDefaultStrategy(db, user.id);
    // Historical cases are only seeded once so that cases you delete stay deleted.
    await db
      .insert(s.historicalCases)
      .values(HISTORICAL_CASES.map((c) => ({ ...c, isSeed: true })))
      .onConflictDoNothing({ target: s.historicalCases.slug });
  }

  await db
    .insert(s.dataSources)
    .values(DATA_SOURCES.map((d) => ({ ...d })))
    .onConflictDoNothing({ target: s.dataSources.key });

  await db
    .insert(s.riskIndicators)
    .values(RISK_INDICATORS.map((r) => ({ ...r, status: "insufficient_data", direction: "unknown" })))
    .onConflictDoNothing({ target: s.riskIndicators.key });


}

export async function createDefaultStrategy(db: DB, userId: number, opts?: { referencePrice?: number; referenceAt?: Date; referenceNote?: string; totalBudget?: number }) {
  const [strategy] = await db
    .insert(s.strategies)
    .values({
      userId,
      name: "Balanced gradual accumulation",
      kind: "balanced",
      totalBudget: opts?.totalBudget ?? 1000,
      currency: "EUR",
      minCashReserve: 150,
      maxAllocationPct: 5,
      horizonYears: 25,
      referencePrice: opts?.referencePrice ?? INITIAL_REFERENCE.price,
      referencePriceAt: opts?.referenceAt ?? INITIAL_REFERENCE.at,
      referenceNote: opts?.referenceNote ?? INITIAL_REFERENCE.note,
    })
    .returning();
  const scale = (opts?.totalBudget ?? 1000) / 1000;
  await db.insert(s.strategyStages).values(
    DEFAULT_STAGES.map((st, i) => ({
      strategyId: strategy.id,
      position: i + 1,
      name: st.name,
      purpose: st.purpose,
      plannedAmount: Math.round(st.plannedAmount * scale * 100) / 100,
      triggerType: st.triggerType,
      priceDeclinePct: st.priceDeclinePct,
      fundamentalCondition: st.fundamentalCondition,
      status: st.triggerType === "reserve" ? "available" : "pending",
    })),
  );
  return strategy;
}
