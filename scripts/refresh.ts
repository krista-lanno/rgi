// Usage: npm run refresh            -> runs whatever is due (same as the cron endpoint)
//        npm run refresh -- news    -> runs a single job (quotes|history|macro|fundamentals|indicators|news|ai_outlook)
//        npm run refresh -- all     -> runs every job
import { loadEnv } from "./env";
loadEnv();
const { runAuto, runNamed, JOBS } = await import("../src/lib/services/refresh");
const arg = process.argv[2];
if (!arg) console.log(JSON.stringify(await runAuto("manual"), null, 2));
else if (arg === "all") for (const j of Object.keys(JOBS)) console.log(j, JSON.stringify(await runNamed(j as keyof typeof JOBS)));
else if (arg in JOBS) console.log(JSON.stringify(await runNamed(arg as keyof typeof JOBS), null, 2));
else console.error(`Unknown job ${arg}. Options: ${Object.keys(JOBS).join(", ")}, all`);
process.exit(0);
