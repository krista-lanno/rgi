import { NextResponse, type NextRequest } from "next/server";
import { CHART_RANGES, getChartBars, type ChartRange } from "@/lib/services/market";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const symbol = (req.nextUrl.searchParams.get("symbol") ?? "NVDA").toUpperCase();
  const range = (req.nextUrl.searchParams.get("range") ?? "1Y") as ChartRange;
  if (!["NVDA", "SOXX"].includes(symbol) || !CHART_RANGES.includes(range)) return NextResponse.json({ error: "invalid parameters" }, { status: 400 });
  try {
    const { bars, interval } = await getChartBars(symbol, range);
    const last = bars[bars.length - 1];
    return NextResponse.json({
      symbol,
      range,
      interval,
      points: bars.map((b) => ({ t: b.ts.getTime(), c: b.close })),
      source: last?.source ?? null,
      retrievedAt: last?.retrievedAt ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
