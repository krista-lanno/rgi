"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb, schema as s } from "@/lib/db/client";
import { createDefaultStrategy } from "@/lib/db/seed";
import { INITIAL_REFERENCE } from "@/lib/db/seed-data";
import { runAuto, runNamed, JOBS, type JobName } from "@/lib/services/refresh";
import { getActiveStrategy, USER_ID } from "@/lib/services/strategy";
import { getQuote, parsePriceCsv, upsertBars } from "@/lib/services/market";
import { addManualMetric } from "@/lib/services/fundamentals";
import { computeAutoIndicators } from "@/lib/services/risk";
import { markAllRead } from "@/lib/services/notifications";
import { askAnalyst, generateOutlook } from "@/lib/ai/analyst";
import { COOKIE, expectedToken, safeEqual } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

export type ActionState = { ok: boolean; message: string } | null;

const num = z.coerce.number().refine(Number.isFinite, "Must be a number");
const pos = num.refine((n) => n >= 0, "Must be zero or more");
const optStr = z.string().trim().max(2000).optional().transform((v) => (v ? v : null));
const fd = (f: FormData) => Object.fromEntries(f.entries());
const err = (e: unknown): ActionState => ({ ok: false, message: e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : e instanceof Error ? e.message : String(e) });
const all = () => revalidatePath("/", "layout");

// ---------------------------------------------------------------- auth

export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  const rl = rateLimit("login", 10, 15 * 60_000);
  if (!rl.ok) return { ok: false, message: `Too many attempts. Try again in ${rl.retryAfterSec}s.` };
  const pw = String(form.get("password") ?? "");
  const expected = process.env.APP_PASSWORD ?? "";
  if (!expected || !safeEqual(pw, expected)) return { ok: false, message: "Wrong password." };
  (await cookies()).set(COOKIE, await expectedToken(), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30 });
  const next = String(form.get("next") ?? "/");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}

// ---------------------------------------------------------------- data refresh

export async function refreshDue(): Promise<ActionState> {
  const rl = rateLimit("refresh", 6, 10 * 60_000);
  if (!rl.ok) return { ok: false, message: `Please wait ${rl.retryAfterSec}s before refreshing again.` };
  try {
    const r = await runAuto("manual");
    all();
    const parts = Object.entries(r.results).map(([k, v]) => `${k}: ${(v as { status: string }).status}`);
    return { ok: true, message: parts.length ? parts.join(", ") : "Everything is up to date." };
  } catch (e) {
    return err(e);
  }
}

export async function runJobAction(_: ActionState, form: FormData): Promise<ActionState> {
  const job = String(form.get("job")) as JobName;
  if (!(job in JOBS)) return { ok: false, message: "Unknown job" };
  const rl = rateLimit(`job-${job}`, 4, 5 * 60_000);
  if (!rl.ok) return { ok: false, message: `Rate limited. Try again in ${rl.retryAfterSec}s.` };
  const r = await runNamed(job, "manual");
  all();
  return { ok: r.status !== "error", message: `${job}: ${r.status}${r.message ? ` - ${r.message}` : ""}` };
}

// ---------------------------------------------------------------- AI

export async function generateOutlookAction(): Promise<ActionState> {
  const rl = rateLimit("outlook", 5, 60 * 60_000);
  if (!rl.ok) return { ok: false, message: `AI assessment limit reached. Try again in ${Math.ceil(rl.retryAfterSec / 60)} min.` };
  try {
    await runNamed("ai_outlook", "manual").then((r) => {
      if (r.status === "error") throw new Error(r.message);
    });
    all();
    return { ok: true, message: "New assessment generated." };
  } catch (e) {
    return err(e);
  }
}

export async function askAnalystAction(threadId: string, question: string, eventId?: number) {
  const q = z.string().trim().min(3).max(2000).safeParse(question);
  if (!q.success) return { ok: false as const, message: "Please enter a question (3-2000 characters)." };
  if (!/^[a-z0-9-]{8,64}$/i.test(threadId)) return { ok: false as const, message: "Invalid thread." };
  const rl = rateLimit("chat", 30, 60 * 60_000);
  if (!rl.ok) return { ok: false as const, message: `Chat limit reached. Try again in ${Math.ceil(rl.retryAfterSec / 60)} min.` };
  try {
    const msg = await askAnalyst(threadId, q.data, eventId);
    revalidatePath("/analyst");
    return { ok: true as const, message: msg };
  } catch (e) {
    return { ok: false as const, message: (e as Error).message };
  }
}

export async function markNotificationsRead() {
  await markAllRead();
  all();
}

// ---------------------------------------------------------------- setup & strategy

const SetupSchema = z.object({
  totalBudget: pos.refine((n) => n > 0, "Budget must be positive"),
  horizonYears: z.coerce.number().int().min(1).max(60),
  monthlyMin: pos,
  monthlyMax: pos,
  strategyKind: z.enum(["balanced", "custom"]),
  referenceMode: z.enum(["brief", "live", "manual"]),
  referencePrice: z.string().optional(),
});

export async function completeSetup(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = SetupSchema.parse(fd(form));
    const db = await getDb();
    let ref = { price: INITIAL_REFERENCE.price, at: INITIAL_REFERENCE.at, note: INITIAL_REFERENCE.note };
    if (v.referenceMode === "live") {
      const q = await getQuote("NVDA");
      if (!q) return { ok: false, message: "No live price available yet. Configure a market data key, choose the brief's reference, or enter one manually." };
      ref = { price: q.price, at: q.asOf, note: `Reference set from ${q.source} quote (${q.freshness.label}) during setup.` };
    } else if (v.referenceMode === "manual") {
      const p = Number(v.referencePrice);
      if (!(p > 0)) return { ok: false, message: "Enter a valid reference price." };
      ref = { price: p, at: new Date(), note: "Reference price entered manually during setup." };
    }
    await db.update(s.strategies).set({ isActive: false }).where(eq(s.strategies.userId, USER_ID));
    const strategy = await createDefaultStrategy(db, USER_ID, { referencePrice: ref.price, referenceAt: ref.at, referenceNote: ref.note, totalBudget: v.totalBudget });
    await db.update(s.strategies).set({ horizonYears: v.horizonYears, kind: v.strategyKind, name: v.strategyKind === "balanced" ? "Balanced gradual accumulation" : "Custom staged plan", minCashReserve: Math.round(v.totalBudget * 0.15) }).where(eq(s.strategies.id, strategy.id));
    await db.update(s.userSettings).set({ horizonYears: v.horizonYears, monthlyCapacityMin: v.monthlyMin, monthlyCapacityMax: v.monthlyMax, onboardedAt: new Date(), updatedAt: new Date() }).where(eq(s.userSettings.userId, USER_ID));
  } catch (e) {
    return err(e);
  }
  all();
  redirect("/strategy?setup=done");
}

const StrategySchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().trim().min(1).max(120),
  totalBudget: pos,
  currency: z.enum(["EUR", "USD"]),
  minCashReserve: pos,
  maxAllocationPct: pos.refine((n) => n <= 100),
  horizonYears: z.coerce.number().int().min(1).max(60),
});

export async function updateStrategy(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = StrategySchema.parse(fd(form));
    const db = await getDb();
    await db.update(s.strategies).set({ ...v, updatedAt: new Date() }).where(and(eq(s.strategies.id, v.id), eq(s.strategies.userId, USER_ID)));
    all();
    return { ok: true, message: "Strategy saved." };
  } catch (e) {
    return err(e);
  }
}

const StageSchema = z.object({
  id: z.coerce.number().int(),
  name: z.string().trim().min(1).max(80),
  purpose: z.string().trim().max(500).default(""),
  plannedAmount: pos,
  triggerType: z.enum(["manual", "time", "price", "fundamental", "reserve"]),
  priceDeclinePct: z.string().optional().transform((v) => (v ? Number(v) : null)),
  plannedDate: z.string().optional().transform((v) => (v ? v : null)),
  fundamentalCondition: optStr,
  notes: optStr,
});

export async function updateStage(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = StageSchema.parse(fd(form));
    if (v.priceDeclinePct != null && !(v.priceDeclinePct > 0 && v.priceDeclinePct < 100)) return { ok: false, message: "Price decline must be between 0 and 100%." };
    const db = await getDb();
    await db.update(s.strategyStages).set({ ...v, updatedAt: new Date() }).where(eq(s.strategyStages.id, v.id));
    all();
    return { ok: true, message: "Stage saved." };
  } catch (e) {
    return err(e);
  }
}

export async function setStageStatus(form: FormData) {
  const id = Number(form.get("id"));
  const status = z.enum(["pending", "ready", "completed", "skipped", "available"]).parse(form.get("status"));
  const db = await getDb();
  await db.update(s.strategyStages).set({ status, completedAt: status === "completed" ? new Date() : null, updatedAt: new Date() }).where(eq(s.strategyStages.id, id));
  all();
}

export async function addStage(form: FormData) {
  const strategyId = Number(form.get("strategyId"));
  const db = await getDb();
  const stages = await db.select().from(s.strategyStages).where(eq(s.strategyStages.strategyId, strategyId));
  await db.insert(s.strategyStages).values({ strategyId, position: stages.length + 1, name: `Stage ${stages.length + 1}`, purpose: "", plannedAmount: 0, triggerType: "manual" });
  all();
}

export async function deleteStage(form: FormData) {
  const db = await getDb();
  await db.delete(s.strategyStages).where(eq(s.strategyStages.id, Number(form.get("id"))));
  all();
}

export async function resetStages() {
  const active = await getActiveStrategy();
  if (!active) return;
  const db = await getDb();
  for (const st of active.stages) {
    await db.update(s.strategyStages).set({ status: st.triggerType === "reserve" ? "available" : "pending", completedAt: null, updatedAt: new Date() }).where(eq(s.strategyStages.id, st.id));
  }
  all();
}

export async function resetReference(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const active = await getActiveStrategy();
    if (!active) return { ok: false, message: "No active strategy." };
    const mode = String(form.get("mode"));
    let price: number;
    let at: Date;
    let note: string;
    if (mode === "live") {
      const q = await getQuote("NVDA");
      if (!q) return { ok: false, message: "No price available. Configure a market data provider or enter a price manually." };
      if (q.freshness.state === "stale") return { ok: false, message: "The latest price is stale; refresh data first or enter a price manually." };
      price = q.price;
      at = q.asOf;
      note = `Reference reset from ${q.source} quote (${q.freshness.label}).`;
    } else {
      price = pos.parse(form.get("price"));
      if (price <= 0) return { ok: false, message: "Enter a positive price." };
      at = new Date();
      note = optStr.parse(form.get("note") ?? undefined) ?? "Reference price entered manually.";
    }
    const db = await getDb();
    await db.update(s.strategies).set({ referencePrice: price, referencePriceAt: at, referenceNote: note, updatedAt: new Date() }).where(eq(s.strategies.id, active.strategy.id));
    all();
    return { ok: true, message: `Reference set to $${price.toFixed(2)}.` };
  } catch (e) {
    return err(e);
  }
}

export async function markReviewed() {
  const active = await getActiveStrategy();
  if (!active) return;
  const db = await getDb();
  await db.update(s.strategies).set({ lastReviewedAt: new Date() }).where(eq(s.strategies.id, active.strategy.id));
  all();
}

// ---------------------------------------------------------------- transactions

const TxSchema = z.object({
  tradeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  side: z.enum(["buy", "sell"]),
  shares: num.refine((n) => n > 0, "Shares must be positive"),
  pricePerShare: num.refine((n) => n > 0, "Price must be positive"),
  totalAmount: z.string().optional(),
  currency: z.enum(["EUR", "USD"]),
  fees: pos.default(0),
  stageId: z.string().optional().transform((v) => (v ? Number(v) : null)),
  notes: optStr,
});

export async function addTransaction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = TxSchema.parse(fd(form));
    if (v.tradeDate > new Date().toISOString().slice(0, 10)) return { ok: false, message: "Trade date cannot be in the future." };
    let total = v.totalAmount ? Number(v.totalAmount) : NaN;
    if (!Number.isFinite(total) || total <= 0) {
      if (v.currency === "USD") total = v.shares * v.pricePerShare;
      else return { ok: false, message: "Enter the total amount paid in EUR (Lightyear shows it on the order). It includes the currency conversion." };
    }
    const active = await getActiveStrategy();
    const db = await getDb();
    await db.insert(s.transactions).values({ userId: USER_ID, strategyId: active?.strategy.id ?? null, stageId: v.stageId, symbol: "NVDA", side: v.side, tradeDate: v.tradeDate, shares: v.shares, pricePerShare: v.pricePerShare, priceCurrency: "USD", totalAmount: total, currency: v.currency, fees: v.fees, notes: v.notes });
    // Mark the stage completed once its planned amount is reached
    if (v.stageId && active && v.side === "buy") {
      const st = active.stages.find((x) => x.id === v.stageId);
      const txs = await db.select().from(s.transactions).where(eq(s.transactions.stageId, v.stageId));
      const invested = txs.filter((t) => t.side === "buy").reduce((a, t) => a + t.totalAmount + t.fees, 0);
      if (st && invested >= st.plannedAmount * 0.98) await db.update(s.strategyStages).set({ status: "completed", completedAt: new Date() }).where(eq(s.strategyStages.id, st.id));
      else if (st && st.status === "pending") await db.update(s.strategyStages).set({ status: "ready" }).where(eq(s.strategyStages.id, st.id));
    }
    all();
    return { ok: true, message: "Transaction saved." };
  } catch (e) {
    return err(e);
  }
}

export async function deleteTransaction(form: FormData) {
  const db = await getDb();
  await db.delete(s.transactions).where(and(eq(s.transactions.id, Number(form.get("id"))), eq(s.transactions.userId, USER_ID)));
  all();
}

// ---------------------------------------------------------------- alerts

export async function addAlert(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = z.object({ kind: z.enum(["price_below", "price_above"]), threshold: num.refine((n) => n > 0), note: optStr }).parse(fd(form));
    const db = await getDb();
    await db.insert(s.alertRules).values({ userId: USER_ID, ...v });
    all();
    return { ok: true, message: "Alert added." };
  } catch (e) {
    return err(e);
  }
}

export async function deleteAlert(form: FormData) {
  const db = await getDb();
  await db.delete(s.alertRules).where(eq(s.alertRules.id, Number(form.get("id"))));
  all();
}

// ---------------------------------------------------------------- settings

const SettingsSchema = z.object({
  location: z.string().trim().max(80),
  platform: z.string().trim().max(80),
  horizonYears: z.coerce.number().int().min(1).max(60),
  maxDrawdownTolerancePct: z.coerce.number().int().min(0).max(100),
  monthlyCapacityMin: pos,
  monthlyCapacityMax: pos,
  otherHoldingsValueEur: pos,
  cashOutsidePlanEur: pos,
  targetAllocationMinPct: pos,
  targetAllocationMaxPct: pos,
  concentrationWarningPct: pos,
  reviewIntervalDays: z.coerce.number().int().min(1).max(365),
  notifyMinImportance: z.enum(["low", "medium", "high"]),
  emailNotifications: z.string().optional().transform((v) => v === "on"),
});

export async function updateSettings(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = SettingsSchema.parse(fd(form));
    if (v.targetAllocationMinPct > v.targetAllocationMaxPct) return { ok: false, message: "Target minimum cannot exceed the maximum." };
    const tickers = form.getAll("etfTicker").map(String);
    const values = form.getAll("etfValue").map(Number);
    const weights = form.getAll("etfWeight").map(Number);
    const sources = form.getAll("etfWeightSource").map(String);
    const etfHoldings = tickers
      .map((t, i) => ({ ticker: t.trim().toUpperCase(), valueEur: values[i] || 0, nvdaWeightPct: weights[i] || 0, weightSource: sources[i]?.trim() || undefined }))
      .filter((h) => h.ticker && h.valueEur >= 0 && h.nvdaWeightPct >= 0 && h.nvdaWeightPct <= 100);
    const db = await getDb();
    await db.update(s.userSettings).set({ ...v, etfHoldings, updatedAt: new Date() }).where(eq(s.userSettings.userId, USER_ID));
    all();
    return { ok: true, message: "Settings saved." };
  } catch (e) {
    return err(e);
  }
}

export async function toggleSource(form: FormData) {
  const db = await getDb();
  const id = Number(form.get("id"));
  const [src] = await db.select().from(s.dataSources).where(eq(s.dataSources.id, id));
  if (src) await db.update(s.dataSources).set({ enabled: !src.enabled }).where(eq(s.dataSources.id, id));
  all();
}

export async function addFeed(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = z.object({ name: z.string().trim().min(2).max(80), url: z.string().url().refine((u) => u.startsWith("https://"), "Use an https:// URL"), reliability: z.enum(["primary", "reputable", "aggregator", "other"]) }).parse(fd(form));
    const db = await getDb();
    await db.insert(s.dataSources).values({ key: `custom_${Date.now()}`, kind: "news", isCustom: true, ...v });
    all();
    return { ok: true, message: "Feed added. It will be read on the next news refresh." };
  } catch (e) {
    return err(e);
  }
}

export async function deleteFeed(form: FormData) {
  const db = await getDb();
  await db.delete(s.dataSources).where(and(eq(s.dataSources.id, Number(form.get("id"))), eq(s.dataSources.isCustom, true)));
  all();
}

export async function importPriceCsv(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const file = form.get("file");
    const symbol = z.enum(["NVDA", "SOXX"]).parse(form.get("symbol"));
    if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Choose a CSV file." };
    if (file.size > 5_000_000) return { ok: false, message: "File too large (max 5 MB)." };
    const bars = parsePriceCsv(await file.text());
    if (!bars.length) return { ok: false, message: "No rows found. The CSV needs Date and Close columns." };
    const n = await upsertBars(symbol, "1day", bars, "csv_import");
    all();
    return { ok: true, message: `Imported ${n} daily bars for ${symbol} (${bars[0].ts.toISOString().slice(0, 10)} to ${bars[bars.length - 1].ts.toISOString().slice(0, 10)}).` };
  } catch (e) {
    return err(e);
  }
}

// ---------------------------------------------------------------- fundamentals & risk

export async function addManualMetricAction(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = z
      .object({
        metric: z.enum(["datacenter_revenue"]),
        fiscalYear: z.coerce.number().int().min(2000).max(2100),
        fiscalQuarter: z.coerce.number().int().min(1).max(4),
        periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        valueBn: num.refine((n) => n >= 0),
        sourceUrl: z.string().url(),
      })
      .parse(fd(form));
    await addManualMetric({ metric: v.metric, fiscalYear: v.fiscalYear, fiscalQuarter: v.fiscalQuarter, periodEnd: v.periodEnd, value: v.valueBn * 1e9, sourceUrl: v.sourceUrl });
    await computeAutoIndicators();
    all();
    return { ok: true, message: "Saved." };
  } catch (e) {
    return err(e);
  }
}

export async function updateIndicator(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = z
      .object({
        id: z.coerce.number().int(),
        latestValue: optStr,
        previousValue: optStr,
        direction: z.enum(["up", "down", "flat", "unknown"]),
        status: z.enum(["healthy", "watch", "concerning", "critical", "insufficient_data"]),
        source: optStr,
        sourceUrl: z.string().trim().optional().transform((u) => (u ? u : null)).refine((u) => !u || /^https?:\/\//.test(u), "Source URL must start with http(s)://"),
        dataDate: z.string().optional().transform((d) => (d ? d : null)),
        notes: optStr,
      })
      .parse(fd(form));
    if (v.status !== "insufficient_data" && !v.source && !v.sourceUrl) return { ok: false, message: "Add a source for this assessment (name or URL). Statuses without evidence are not saved." };
    const db = await getDb();
    await db.update(s.riskIndicators).set({ ...v, updatedAt: new Date() }).where(and(eq(s.riskIndicators.id, v.id), eq(s.riskIndicators.isAuto, false)));
    all();
    return { ok: true, message: "Indicator updated." };
  } catch (e) {
    return err(e);
  }
}

const CaseSchema = z.object({
  id: z.string().optional(),
  company: z.string().trim().min(1).max(120),
  period: z.string().trim().min(1).max(80),
  caseType: z.enum(["fraud", "valuation", "competitive", "nvidia_drawdown", "other"]),
  whatHappened: z.string().trim().min(1).max(5000),
  mainCauses: z.string().trim().max(5000).default(""),
  earlyWarningSigns: z.string().trim().max(5000).default(""),
  financialIndicators: z.string().trim().max(5000).default(""),
  governanceFactors: z.string().trim().max(5000).default(""),
  stockConsequences: z.string().trim().max(5000).default(""),
  resolution: z.string().trim().max(5000).default(""),
  whatToMonitor: z.string().trim().max(5000).default(""),
  keyDifferences: z.string().trim().max(5000).default(""),
});

export async function saveCase(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const v = CaseSchema.parse(fd(form));
    const db = await getDb();
    const { id, ...rest } = v;
    if (id) await db.update(s.historicalCases).set({ ...rest, updatedAt: new Date() }).where(eq(s.historicalCases.id, Number(id)));
    else await db.insert(s.historicalCases).values({ ...rest, slug: `${rest.company.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}` });
    all();
    return { ok: true, message: "Case saved." };
  } catch (e) {
    return err(e);
  }
}

export async function saveCaseComparison(_: ActionState, form: FormData): Promise<ActionState> {
  try {
    const id = Number(form.get("id"));
    const db = await getDb();
    const [c] = await db.select().from(s.historicalCases).where(eq(s.historicalCases.id, id));
    if (!c) return { ok: false, message: "Case not found" };
    const indicators = form.getAll("indicator").map(String);
    const keys = form.getAll("indicatorKey").map(String);
    const hist = form.getAll("historical").map(String);
    const sims = form.getAll("similarity").map(String);
    const notes = form.getAll("similarityNote").map(String);
    const comparison = indicators
      .map((ind, i) => ({ indicator: ind.trim(), indicatorKey: keys[i] || undefined, historical: hist[i]?.trim() ?? "", similarity: (["low", "medium", "high", "unknown"].includes(sims[i]) ? sims[i] : "unknown") as "low" | "medium" | "high" | "unknown", similarityNote: notes[i]?.trim() || undefined }))
      .filter((r) => r.indicator);
    await db.update(s.historicalCases).set({ comparison, updatedAt: new Date() }).where(eq(s.historicalCases.id, id));
    all();
    return { ok: true, message: "Comparison saved." };
  } catch (e) {
    return err(e);
  }
}

export async function deleteCase(form: FormData) {
  const db = await getDb();
  await db.delete(s.historicalCases).where(eq(s.historicalCases.id, Number(form.get("id"))));
  all();
}
