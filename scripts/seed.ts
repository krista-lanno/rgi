import { loadEnv } from "./env";
loadEnv();
const { getDb } = await import("../src/lib/db/client");
await getDb(); // ensureSeeded runs on connect
console.log("Seed complete (idempotent).");
process.exit(0);
