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
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (dbUrl) out.databaseUrl = inspectDatabaseUrl(dbUrl, problems);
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

/** Describes DATABASE_URL without revealing the password, and flags common copy-paste mistakes. */
function inspectDatabaseUrl(input: string, problems: string[]) {
  let raw = input;
  const hints: string[] = [];
  const notes: string[] = [];
  if (/^DATABASE_URL\s*=/.test(raw)) notes.push("The value starts with 'DATABASE_URL='. The app now strips this automatically, but in Vercel the Value field should contain only the postgresql://... part.");
  if (/^["']|["']$/.test(raw)) notes.push("The value is wrapped in quotes. The app now strips them automatically, but better paste it without quotes.");
  raw = raw.replace(/^DATABASE_URL\s*=\s*/, "").replace(/^["']|["']$/g, "").trim();
  if (/\s/.test(raw)) hints.push("The value contains spaces or line breaks.");
  if (/YOUR-PASSWORD|\[|\]/i.test(raw)) hints.push("It still contains the [YOUR-PASSWORD] placeholder or square brackets. Replace the whole [YOUR-PASSWORD] part, brackets included, with your database password.");
  if (!/^postgres(ql)?:\/\//.test(raw)) hints.push("It should start with postgresql://");
  const at = raw.lastIndexOf("@");
  const scheme = raw.indexOf("://");
  if (scheme >= 0 && at > scheme) {
    const userinfo = raw.slice(scheme + 3, at);
    const pw = userinfo.includes(":") ? userinfo.slice(userinfo.indexOf(":") + 1) : "";
    if (/[@#/?%: ]/.test(pw) && !/%[0-9A-Fa-f]{2}/.test(pw)) hints.push("The password contains special characters (@ # / ? : % or space) that must be URL-encoded. Easiest fix: reset the database password in Supabase to letters and numbers only.");
  }
  let parsed: { host: string; port: string; user: string; database: string } | null = null;
  try {
    const u = new URL(raw.replace(/^["']|["']$/g, ""));
    parsed = { host: u.hostname, port: u.port || "5432", user: decodeURIComponent(u.username), database: u.pathname.replace(/^\//, "") };
    if (!u.hostname.includes(".") && !["localhost", "127.0.0.1", "::1"].includes(u.hostname)) hints.push(`The host was read as "${u.hostname}", which is not a real hostname. A Supabase pooler host looks like aws-0-eu-central-1.pooler.supabase.com.`);
    if (u.hostname.endsWith("pooler.supabase.com") && u.port === "5432") hints.push("Using the session pooler (port 5432). The transaction pooler (port 6543) is better for Vercel.");
  } catch {
    hints.push("The value is not a valid URL.");
  }
  if (hints.length) problems.push(...hints.map((h) => `DATABASE_URL: ${h}`));
  return { parsed, looksValid: hints.length === 0, notes };
}
