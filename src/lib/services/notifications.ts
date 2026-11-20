import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { fetchJson } from "../providers/http";
import { getPortfolioState, getSettings, USER_ID } from "./strategy";
import type { JobResult } from "./jobs";

const RANK = { low: 0, medium: 1, high: 2 } as const;
type Importance = keyof typeof RANK;

export type NotifyInput = { type: string; importance: Importance; title: string; body?: string; link?: string; dedupeKey: string };

/** Inserts a notification once per dedupeKey; optionally e-mails it via Resend. */
export async function notify(n: NotifyInput): Promise<boolean> {
  const db = await getDb();
  const inserted = await db.insert(s.notifications).values(n).onConflictDoNothing({ target: s.notifications.dedupeKey }).returning({ id: s.notifications.id });
  if (!inserted.length) return false;
  const settings = await getSettings();
  if (settings.emailNotifications && RANK[n.importance] >= RANK[settings.notifyMinImportance as Importance] && emailConfigured()) {
    try {
      await sendEmail(n);
      await db.update(s.notifications).set({ emailedAt: new Date() }).where(eq(s.notifications.id, inserted[0].id));
    } catch {
      /* in-app notification still exists; e-mail failure is visible in Settings via emailedAt = null */
    }
  }
  return true;
}

export const emailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.NOTIFY_EMAIL_TO && process.env.NOTIFY_EMAIL_FROM);

async function sendEmail(n: NotifyInput) {
  const base = process.env.APP_URL ?? "";
  await fetchJson(
    "https://api.resend.com/emails",
    {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: process.env.NOTIFY_EMAIL_FROM,
        to: [process.env.NOTIFY_EMAIL_TO],
        subject: `[Rich Girl Dashboard] ${n.title}`,
        text: `${n.body ?? ""}\n\n${n.link ? base + n.link : ""}\n\nThis is decision support, not an instruction to trade.`,
      }),
    },
    "Resend",
  );
}

export async function listNotifications(limit = 50) {
  const db = await getDb();
  return db.select().from(s.notifications).orderBy(desc(s.notifications.createdAt)).limit(limit);
}

export async function unreadCount(minImportance: Importance = "low") {
  const db = await getDb();
  const rows = await db.select({ importance: s.notifications.importance }).from(s.notifications).where(isNull(s.notifications.readAt));
  return rows.filter((r) => RANK[r.importance as Importance] >= RANK[minImportance]).length;
}

export async function markAllRead() {
  const db = await getDb();
  await db.update(s.notifications).set({ readAt: new Date() }).where(isNull(s.notifications.readAt));
}

/** Price thresholds, planned stages and review reminders. Runs after each quote refresh. */
export async function checkAlerts(): Promise<JobResult> {
  const db = await getDb();
  const state = await getPortfolioState();
  const price = state.quote?.price;
  let n = 0;
  const day = new Date().toISOString().slice(0, 10);
  if (price != null && state.quote && state.quote.freshness.state !== "stale") {
    const rules = await db.select().from(s.alertRules).where(and(eq(s.alertRules.userId, USER_ID), eq(s.alertRules.enabled, true)));
    for (const r of rules) {
      const hit = r.kind === "price_below" ? price <= r.threshold : price >= r.threshold;
      if (!hit) continue;
      if (await notify({ type: "price", importance: "medium", title: `NVDA ${r.kind === "price_below" ? "fell to" : "rose to"} $${price.toFixed(2)} (your threshold: $${r.threshold})`, body: `${r.note ?? ""} Check the AI outlook and fundamentals before acting. A price level alone is not a reason to buy or sell.`, link: "/strategy", dedupeKey: `price-${r.id}-${day}` })) n++;
      await db.update(s.alertRules).set({ lastTriggeredAt: new Date() }).where(eq(s.alertRules.id, r.id));
    }
  }
  for (const st of state.stages) {
    if (!st.conditionMet) continue;
    if (await notify({ type: "stage", importance: "medium", title: `Planned stage "${st.name}" is now relevant`, body: st.hint, link: "/strategy", dedupeKey: `stage-${st.id}-${st.triggerType}-${st.triggerLevel ?? st.plannedDate}` })) n++;
  }
  if (state.reviewDue && state.reviewDueAt) {
    if (await notify({ type: "stage", importance: "low", title: "Time for your periodic strategy review", body: "Your review interval has passed. Check what changed, then mark the strategy as reviewed.", link: "/strategy", dedupeKey: `review-${state.reviewDueAt.toISOString().slice(0, 10)}` })) n++;
  }
  return { items: n };
}

export async function notificationCounts() {
  const db = await getDb();
  const [r] = await db.select({ c: sql<number>`count(*)::int` }).from(s.notifications).where(isNull(s.notifications.readAt));
  return r?.c ?? 0;
}
