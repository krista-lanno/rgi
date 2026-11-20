import { and, desc, eq, gt } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { runJob, lastJob, type JobResult } from "./jobs";
import { refreshQuotes, refreshHistory, refreshMacro, getMarketStatus, PRIMARY, SEMIS_ETF, PEERS } from "./market";
import { refreshFundamentals } from "./fundamentals";
import { computeAutoIndicators } from "./risk";
import { refreshNews } from "./news";
import { checkAlerts } from "./notifications";
import { aiStatus } from "../ai/provider";
import { generateOutlook } from "../ai/analyst";

export const JOBS = {
  quotes: async (): Promise<JobResult> => {
    const r = await refreshQuotes([PRIMARY, SEMIS_ETF]);
    await checkAlerts();
    return r;
  },
  history: () => refreshHistory([PRIMARY, SEMIS_ETF]),
  macro: () => refreshMacro(),
  fundamentals: async (): Promise<JobResult> => {
    const r = await refreshFundamentals({ peers: true });
    await refreshQuotes([...PEERS]);
    const ind = await computeAutoIndicators();
    return { ...r, message: [r.message, `${ind.items} indicators recomputed`].filter(Boolean).join(" | ") };
  },
  indicators: () => computeAutoIndicators(),
  news: () => refreshNews(),
  ai_outlook: async (): Promise<JobResult> => {
    if (!aiStatus().configured) return { items: 0, status: "error", message: "AI not configured" };
    const missing = await missingCoreData();
    if (missing.length) return { items: 0, status: "error", message: `Skipped to save AI quota: no ${missing.join(" and no ")} yet. Run the Quotes and Fundamentals jobs first.` };
    const row = await generateOutlook("cron");
    return { items: 1, message: `Outlook: ${row.outlook}` };
  },
} as const;

/** The outlook is only worth an AI request once a price and SEC fundamentals exist. */
async function missingCoreData(): Promise<string[]> {
  const db = await getDb();
  const [q] = await db.select({ s: s.quotes.symbol }).from(s.quotes).where(eq(s.quotes.symbol, PRIMARY)).limit(1);
  const [f] = await db.select({ id: s.financialMetrics.id }).from(s.financialMetrics).where(eq(s.financialMetrics.symbol, PRIMARY)).limit(1);
  const out: string[] = [];
  if (!q) out.push("price data");
  if (!f) out.push("fundamentals");
  return out;
}

export type JobName = keyof typeof JOBS;
export const JOB_LABELS: Record<JobName, string> = {
  quotes: "Quotes & alerts",
  history: "Price history",
  macro: "Macro data (FRED)",
  fundamentals: "Fundamentals (SEC) & indicators",
  indicators: "Recompute risk indicators",
  news: "News",
  ai_outlook: "AI outlook",
};

export async function runNamed(job: JobName, trigger: "manual" | "cron" = "manual") {
  return runJob(job, trigger, JOBS[job]);
}

const MIN = 60_000;
async function ageMin(job: string) {
  const j = await lastJob(job);
  return j ? (Date.now() - j.startedAt.getTime()) / MIN : Infinity;
}

/** Called by the scheduler (e.g. every 15 minutes). Runs only what is due. */
export async function runAuto(trigger: "manual" | "cron" = "cron") {
  const status = await getMarketStatus();
  const active = status.session !== "closed";
  const results: Record<string, unknown> = {};
  if (active || (await ageMin("quotes")) > 120) results.quotes = await runNamed("quotes", trigger);
  if ((await ageMin("history")) > (active ? 15 : 360)) results.history = await runNamed("history", trigger);
  if ((await ageMin("news")) > 30) results.news = await runNamed("news", trigger);
  if ((await ageMin("macro")) > 720) results.macro = await runNamed("macro", trigger);
  if ((await ageMin("fundamentals")) > 720) results.fundamentals = await runNamed("fundamentals", trigger);
  if (aiStatus().configured) {
    const age = await ageMin("ai_outlook");
    let due = age > 24 * 60;
    if (!due && age > 120) {
      // re-assess early if high-importance news arrived since the last outlook
      const db = await getDb();
      const since = new Date(Date.now() - age * MIN);
      const [hi] = await db.select({ id: s.newsEvents.id }).from(s.newsEvents).where(and(eq(s.newsEvents.importance, "high"), gt(s.newsEvents.createdAt, since))).orderBy(desc(s.newsEvents.createdAt)).limit(1);
      due = !!hi;
    }
    if (due) results.ai_outlook = await runNamed("ai_outlook", trigger);
  }
  return { session: status.session, results };
}
