import { desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { errMsg } from "../providers/http";

export type JobResult = { items: number; message?: string; status?: "success" | "partial" | "error" };

export async function runJob(job: string, trigger: "manual" | "cron", fn: () => Promise<JobResult>): Promise<JobResult & { status: string }> {
  const db = await getDb();
  const [row] = await db.insert(s.scheduledJobs).values({ job, trigger, status: "running" }).returning();
  try {
    const r = await fn();
    const status = r.status ?? "success";
    await db.update(s.scheduledJobs).set({ status, message: r.message ?? null, itemsProcessed: r.items, finishedAt: new Date() }).where(eq(s.scheduledJobs.id, row.id));
    return { ...r, status };
  } catch (e) {
    console.error(`[job ${job}]`, e);
    const message = errMsg(e, 1000);
    await db.update(s.scheduledJobs).set({ status: "error", message: message.slice(0, 1000), finishedAt: new Date() }).where(eq(s.scheduledJobs.id, row.id));
    return { items: 0, message, status: "error" };
  }
}

export async function recentJobs(limit = 30) {
  const db = await getDb();
  return db.select().from(s.scheduledJobs).orderBy(desc(s.scheduledJobs.startedAt)).limit(limit);
}

export async function lastJob(job: string) {
  const db = await getDb();
  const [r] = await db.select().from(s.scheduledJobs).where(eq(s.scheduledJobs.job, job)).orderBy(desc(s.scheduledJobs.startedAt)).limit(1);
  return r ?? null;
}
