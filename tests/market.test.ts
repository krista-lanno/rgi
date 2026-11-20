import { describe, it, expect } from "vitest";
import { findDrawdowns, changeSince, diagnoseDecline, movingAverage, annualizedVolatility } from "@/lib/calc/market";

const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000);
const bars = (closes: number[]) => closes.map((c, i) => ({ ts: day(i), close: c }));

describe("findDrawdowns", () => {
  it("finds a recovered episode with dates and durations", () => {
    const eps = findDrawdowns(bars([100, 110, 90, 60, 80, 111, 120]), 20);
    expect(eps).toHaveLength(1);
    expect(eps[0].peakClose).toBe(110);
    expect(eps[0].troughClose).toBe(60);
    expect(eps[0].declinePct).toBeCloseTo(45.45, 1);
    expect(eps[0].durationDays).toBe(2);
    expect(eps[0].recoveryDays).toBe(2);
    expect(eps[0].ongoing).toBe(false);
  });
  it("reports an ongoing episode", () => {
    const eps = findDrawdowns(bars([100, 120, 80, 85]), 20);
    expect(eps[0].ongoing).toBe(true);
    expect(eps[0].recoveryDate).toBeNull();
  });
  it("ignores small dips", () => {
    expect(findDrawdowns(bars([100, 95, 101, 92, 103]), 20)).toHaveLength(0);
  });
});

describe("changeSince", () => {
  it("uses the last bar on or before the start date", () => {
    expect(changeSince(bars([100, 110, 121]), day(1))).toBeCloseTo(10);
    expect(changeSince(bars([100, 110, 121]), day(-5))).toBeNull();
  });
});

describe("diagnoseDecline", () => {
  it("detects market-wide moves", () => expect(diagnoseDecline(-12, -10, -11).kind).toBe("market_wide"));
  it("detects company-specific moves", () => expect(diagnoseDecline(-20, -2, -4).kind).toBe("company_specific"));
  it("detects sector moves", () => expect(diagnoseDecline(-18, -2, -16).kind).toBe("sector_wide"));
  it("handles missing data", () => expect(diagnoseDecline(-10, null, null).kind).toBe("insufficient_data"));
});

describe("indicators", () => {
  it("moving average", () => {
    const ma = movingAverage(bars([1, 2, 3, 4]), 2);
    expect(ma.map((m) => m.value)).toEqual([null, 1.5, 2.5, 3.5]);
  });
  it("volatility needs enough data", () => {
    expect(annualizedVolatility(bars([1, 2, 3]))).toBeNull();
  });
});

import { dedupeBars } from "@/lib/services/market";
describe("dedupeBars", () => {
  it("keeps one bar per timestamp (providers sometimes repeat the first week)", () => {
    const t = new Date("1999-01-18T00:00:00Z");
    const out = dedupeBars([
      { ts: t, open: 1, high: 1, low: 1, close: 0.4, volume: 1 },
      { ts: t, open: 1, high: 1, low: 1, close: 0.41, volume: 2 },
      { ts: new Date("1999-01-25T00:00:00Z"), open: 1, high: 1, low: 1, close: 0.42, volume: 3 },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].close).toBe(0.41);
  });
});
