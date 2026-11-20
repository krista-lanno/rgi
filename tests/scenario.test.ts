import { describe, it, expect } from "vitest";
import { simulate, SCENARIO_DEFAULTS, pricePath } from "@/lib/calc/scenario";

const mk = (k: keyof typeof SCENARIO_DEFAULTS) => ({ ...SCENARIO_DEFAULTS[k], startPrice: 100, budget: 1000 });

describe("scenario simulator", () => {
  it("builds a path that hits the trough", () => {
    const p = pricePath(mk("crash"));
    expect(Math.min(...p)).toBeCloseTo(55);
  });
  it("waiting never invests in a growth scenario", () => {
    const r = simulate(mk("growth"));
    expect(r.outcomes.find((o) => o.key === "wait")!.invested).toBe(0);
  });
  it("staged plan lowers average price in a correction", () => {
    const r = simulate(mk("correction"));
    const lump = r.outcomes.find((o) => o.key === "lump")!;
    const staged = r.outcomes.find((o) => o.key === "staged")!;
    expect(staged.avgPrice!).toBeLessThan(lump.avgPrice!);
  });
  it("deterioration pauses purchases and keeps cash", () => {
    const r = simulate(mk("deterioration"));
    const staged = r.outcomes.find((o) => o.key === "staged")!;
    expect(staged.cash).toBeGreaterThan(0);
    expect(staged.purchases.every((p) => p.month < 4)).toBe(true);
  });
  it("never invests more than the budget", () => {
    for (const k of Object.keys(SCENARIO_DEFAULTS) as (keyof typeof SCENARIO_DEFAULTS)[]) {
      for (const o of simulate(mk(k)).outcomes) expect(o.invested).toBeLessThanOrEqual(1000 + 1e-6);
    }
  });
});
