import { NextResponse, type NextRequest } from "next/server";
import { runAuto, runNamed, JOBS, type JobName } from "@/lib/services/refresh";
import { safeEqual } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Scheduler entry point. Call every ~15 minutes with header `Authorization: Bearer $CRON_SECRET`
 * (Vercel Cron does this automatically). Optional `?job=news` to run a single job.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const job = req.nextUrl.searchParams.get("job");
  try {
    if (job) {
      if (!(job in JOBS)) return NextResponse.json({ error: `unknown job ${job}` }, { status: 400 });
      return NextResponse.json(await runNamed(job as JobName, "cron"));
    }
    return NextResponse.json(await runAuto("cron"));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
