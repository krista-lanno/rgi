import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb, dbDriver } from "@/lib/db/client";
import { errMsg } from "@/lib/providers/http";
import { aiStatus } from "@/lib/ai/provider";

export const dynamic = "force-dynamic";

const EXPECTED_TABLES = ["users", "user_settings", "strategies", "strategy_stages", "transactions", "quotes", "price_bars", "macro_observations", "financial_metrics", "news_events", "news_articles", "ai_assessments", "risk_indicators", "historical_cases", "notifications", "scheduled_jobs", "ai_usage"];

/**
 * Diagnostics (behind the password gate). Production builds hide server error messages,
 * so this shows the real database error and which configuration is missing. No secret values are returned.
 */
export async function GET() {
  const has = (k: string) => !!process.env[k]?.trim();
  const out: Record<string, unknown> = {
    driver: dbDriver(),
    onVercel: !!process.env.VERCEL,
    env: {
      DATABASE_URL: has("DATABASE_URL"),
      AUTO_MIGRATE: process.env.AUTO_MIGRATE ?? null,
      APP_PASSWORD: has("APP_PASSWORD"),
      SESSION_SECRET: has("SESSION_SECRET"),
      CRON_SECRET: has("CRON_SECRET"),
      SEC_USER_AGENT: has("SEC_USER_AGENT"),
      TWELVE_DATA_API_KEY: has("TWELVE_DATA_API_KEY"),
      FINNHUB_API_KEY: has("FINNHUB_API_KEY"),
      FRED_API_KEY: has("FRED_API_KEY"),
    },
    ai: aiStatus(),
  };
  const problems: string[] = [];
  if (process.env.VERCEL && !has("DATABASE_URL")) problems.push("DATABASE_URL is not set. On Vercel the embedded database cannot store files: add your Supabase connection string and redeploy.");
  try {
    const db = await getDb();
    const res = await db.execute(sql`select table_name from information_schema.tables where table_schema = 'public'`);
    const rows = (res as unknown as { rows: { table_name: string }[] }).rows ?? [];
    const present = new Set(rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !present.has(t));
    out.database = { ok: missing.length === 0, missingTables: missing };
    if (missing.length) problems.push(`Missing tables: ${missing.join(", ")}. Run "npm run db:setup" with DATABASE_URL pointing at this database, or set AUTO_MIGRATE=true and redeploy.`);
  } catch (e) {
    out.database = { ok: false, error: errMsg(e) };
    problems.push(`Database connection failed: ${errMsg(e)}`);
  }
  out.problems = problems;
  out.ok = problems.length === 0;
  return NextResponse.json(out, { status: problems.length ? 500 : 200 });
}
