import { describe, it, expect } from "vitest";
import { computePosition, computeBudget, computeExposure } from "@/lib/calc/portfolio";

const buy = (shares: number, price: number, eur: number, fees = 0, stageId: number | null = 1) => ({ side: "buy", shares, pricePerShare: price, totalAmount: eur, fees, strategyId: 1, stageId, tradeDate: "2026-11-01" });

describe("computePosition", () => {
  it("computes average price, value and return with fractional shares", () => {
    const p = computePosition([buy(1.5, 140, 200, 1), buy(2, 120, 230, 1)], 150, 1.1);
    expect(p.shares).toBeCloseTo(3.5);
    expect(p.avgPriceUsd).toBeCloseTo((1.5 * 140 + 2 * 120) / 3.5);
    expect(p.costBasisEur).toBeCloseTo(432);
    expect(p.marketValueUsd).toBeCloseTo(525);
    expect(p.marketValueEur).toBeCloseTo(525 / 1.1);
    expect(p.returnBasis).toBe("EUR");
    expect(p.returnPct).toBeCloseTo(((525 / 1.1 - 432) / 432) * 100);
  });

  it("falls back to USD return when no FX rate is available", () => {
    const p = computePosition([buy(1, 100, 90)], 110, null);
    expect(p.marketValueEur).toBeNull();
    expect(p.returnBasis).toBe("USD");
    expect(p.returnPct).toBeCloseTo(10);
  });

  it("handles sells with average cost", () => {
    const p = computePosition([buy(2, 100, 200), { ...buy(1, 150, 140), side: "sell", tradeDate: "2026-11-02" }], 150, 1);
    expect(p.shares).toBeCloseTo(1);
    expect(p.costBasisEur).toBeCloseTo(100);
    expect(p.realizedEur).toBeCloseTo(40);
  });

  it("returns nulls without a price", () => {
    const p = computePosition([buy(1, 100, 90)], null, 1.1);
    expect(p.marketValueUsd).toBeNull();
    expect(p.returnPct).toBeNull();
  });
});

describe("computeBudget", () => {
  it("tracks remaining budget and stage progress", () => {
    const stages = [
      { id: 1, plannedAmount: 200, status: "completed", position: 1, name: "a" },
      { id: 2, plannedAmount: 200, status: "pending", position: 2, name: "b" },
      { id: 3, plannedAmount: 150, status: "available", position: 3, name: "r" },
    ];
    const b = computeBudget(1000, 150, stages, [buy(1, 100, 199, 1, 1)], 1);
    expect(b.investedInStrategy).toBe(200);
    expect(b.remainingBudget).toBe(800);
    expect(b.stages[0].remaining).toBe(0);
    expect(b.remainingPlannedStages).toBe(2);
    expect(b.remainingPlannedAmount).toBe(350);
    expect(b.reserveOk).toBe(true);
  });
});

describe("computeExposure", () => {
  const base = { directCostBasisEur: 0, otherHoldingsValueEur: 0, targetMinPct: 3, targetMaxPct: 5, warningPct: 10 };
  it("combines direct and ETF exposure", () => {
    const e = computeExposure({ ...base, directMarketValueEur: 400, etfHoldings: [{ ticker: "VWCE", valueEur: 9600, nvdaWeightPct: 4 }] });
    expect(e.directPct).toBeCloseTo(4);
    expect(e.indirectPct).toBeCloseTo(3.84);
    expect(e.level).toBe("within_target");
  });
  it("warns above the concentration threshold", () => {
    const e = computeExposure({ ...base, directMarketValueEur: 1500, etfHoldings: [{ ticker: "VWCE", valueEur: 8500, nvdaWeightPct: 4 }] });
    expect(e.level).toBe("concentration_warning");
  });
  it("asks for holdings when the portfolio is empty", () => {
    expect(computeExposure({ ...base, directMarketValueEur: null, etfHoldings: [] }).level).toBe("none");
  });
});
