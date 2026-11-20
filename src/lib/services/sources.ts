import { eq, sql } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { ProviderError } from "../providers/http";

export async function markSource(key: string, result: { ok: true } | { ok: false; error: unknown }) {
  const db = await getDb();
  const now = new Date();
  if (result.ok) {
    await db.update(s.dataSources).set({ lastSuccessAt: now, lastAttemptAt: now }).where(eq(s.dataSources.key, key));
  } else {
    const msg = result.error instanceof Error ? result.error.message : String(result.error);
    await db.update(s.dataSources).set({ lastAttemptAt: now, lastError: msg.slice(0, 500), lastErrorAt: now }).where(eq(s.dataSources.key, key));
  }
}

export const isNotConfigured = (e: unknown) => e instanceof ProviderError && e.kind === "not_configured";

export async function listSources() {
  const db = await getDb();
  return db.select().from(s.dataSources).orderBy(s.dataSources.kind, s.dataSources.name);
}

export async function sourceHealth(key: string) {
  const db = await getDb();
  const [row] = await db.select().from(s.dataSources).where(eq(s.dataSources.key, key));
  if (!row) return null;
  const failing = !!row.lastErrorAt && (!row.lastSuccessAt || row.lastErrorAt > row.lastSuccessAt);
  return { ...row, failing };
}

export async function touch() {
  const db = await getDb();
  await db.execute(sql`select 1`);
}
