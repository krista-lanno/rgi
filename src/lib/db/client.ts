import path from "node:path";
import fs from "node:fs";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type DB = NodePgDatabase<typeof schema>;

type Holder = { db?: DB; ready?: Promise<DB>; driver?: "pg" | "pglite" };
const g = globalThis as unknown as { __rgdDb?: Holder };
const holder: Holder = (g.__rgdDb ??= {});

/**
 * Tolerates common copy-paste mistakes: surrounding quotes, whitespace, or the whole
 * `DATABASE_URL=...` line pasted as the value. (Anything not starting with postgres:// is
 * otherwise read by the pg driver as host "base".)
 */
export function databaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw?.trim()) return undefined;
  return raw.trim().replace(/^DATABASE_URL\s*=\s*/, "").replace(/^["']|["']$/g, "").trim();
}

export function dbDriver(): "pg" | "pglite" {
  return databaseUrl() ? "pg" : "pglite";
}

const migrationsFolder = () => path.join(process.cwd(), "drizzle");

async function connect(): Promise<DB> {
  const url = databaseUrl();
  if (url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const pool = new Pool({
      connectionString: url,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      ssl: /sslmode=require|supabase/.test(url) ? { rejectUnauthorized: false } : undefined,
    });
    const db = drizzle(pool, { schema });
    // Pending migrations are applied on startup so the database never falls behind the code.
    // Set AUTO_MIGRATE=false to manage migrations only with `npm run db:migrate`.
    if (process.env.AUTO_MIGRATE !== "false") {
      const { migrate } = await import("drizzle-orm/node-postgres/migrator");
      try {
        await migrate(db, { migrationsFolder: migrationsFolder() });
      } catch (e) {
        // Two cold starts migrating at the same moment: wait for the other one, then re-check.
        await new Promise((r) => setTimeout(r, 2000));
        await migrate(db, { migrationsFolder: migrationsFolder() });
      }
    }
    holder.driver = "pg";
    return db;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pglite");
  fs.mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  const db = drizzle(client, { schema });
  if (process.env.AUTO_MIGRATE !== "false") {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db, { migrationsFolder: migrationsFolder() });
  }
  holder.driver = "pglite";
  return db as unknown as DB;
}

/** Returns the database, connecting (and for PGlite, migrating + seeding) on first use. */
export async function getDb(): Promise<DB> {
  if (holder.db) return holder.db;
  holder.ready ??= (async () => {
    const db = await connect();
    const { ensureSeeded } = await import("./seed");
    await ensureSeeded(db);
    holder.db = db;
    return db;
  })().catch((err) => {
    holder.ready = undefined;
    throw err;
  });
  return holder.ready;
}

export { schema };
