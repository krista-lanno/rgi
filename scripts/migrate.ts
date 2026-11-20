// Applies migrations + idempotent seed. Uses DATABASE_URL if set, otherwise the embedded PGlite DB in ./.data
import { loadEnv } from "./env";
loadEnv();
const { getDb, dbDriver } = await import("../src/lib/db/client");
process.env.AUTO_MIGRATE = "true";
await getDb();
console.log(`Database migrated and seeded (${dbDriver()}).`);
process.exit(0);
