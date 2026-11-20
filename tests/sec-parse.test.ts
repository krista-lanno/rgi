import { describe, it, expect } from "vitest";
import { parseCompanyFacts, type CompanyFacts } from "@/lib/providers/sec-parse";

const B = 1e9;
const f = (start: string | undefined, end: string, val: number, filed: string, form = "10-Q", accn = "0001045810-24-000001") => ({ start, end, val, filed, form, accn });

const facts: CompanyFacts = {
  cik: 1045810,
  entityName: "NVIDIA CORP",
  facts: {
    "us-gaap": {
      Revenues: {
        units: {
          USD: [
            f("2024-01-29", "2024-04-28", 26.0 * B, "2024-05-29"),
            f("2024-01-29", "2024-04-28", 26.1 * B, "2025-05-28"), // restated comparative in a later filing
            f("2024-04-29", "2024-07-28", 30.0 * B, "2024-08-28"),
            f("2024-01-29", "2024-07-28", 56.0 * B, "2024-08-28"),
            f("2024-07-29", "2024-10-27", 35.1 * B, "2024-11-20"),
            f("2024-01-29", "2025-01-26", 130.5 * B, "2025-02-26", "10-K"),
            f("2025-01-27", "2025-04-27", 44.1 * B, "2025-05-28"),
          ],
        },
      },
      NetCashProvidedByUsedInOperatingActivities: {
        units: {
          USD: [
            f("2024-01-29", "2024-04-28", 15.3 * B, "2024-05-29"),
            f("2024-01-29", "2024-07-28", 29.0 * B, "2024-08-28"),
            f("2024-01-29", "2024-10-27", 46.6 * B, "2024-11-20"),
            f("2024-01-29", "2025-01-26", 64.1 * B, "2025-02-26", "10-K"),
          ],
        },
      },
      AccountsReceivableNetCurrent: { units: { USD: [f(undefined, "2024-10-27", 17.7 * B, "2024-11-20")] } },
    },
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [f(undefined, "2024-11-15", 24.49 * B, "2024-11-20")] } } },
  },
};

describe("parseCompanyFacts", () => {
  const rows = parseCompanyFacts(facts);
  const q = (metric: string, fy: number, fq: number) => rows.find((r) => r.metric === metric && r.periodType === "quarter" && r.fiscalYear === fy && r.fiscalQuarter === fq);

  it("labels fiscal years by the year they end", () => {
    expect(q("revenue", 2025, 1)?.periodEnd).toBe("2024-04-28");
    expect(q("revenue", 2026, 1)?.value).toBeCloseTo(44.1 * B);
  });

  it("keeps the latest filed value for restated periods", () => {
    expect(q("revenue", 2025, 1)?.value).toBeCloseTo(26.1 * B);
  });

  it("derives Q4 from the annual figure", () => {
    const q4 = q("revenue", 2025, 4)!;
    expect(q4.derived).toBe(true);
    expect(q4.value).toBeCloseTo((130.5 - 26.1 - 30.0 - 35.1) * B, -3);
  });

  it("derives cash-flow quarters from year-to-date figures", () => {
    expect(q("operating_cash_flow", 2025, 1)?.value).toBeCloseTo(15.3 * B);
    expect(q("operating_cash_flow", 2025, 2)?.value).toBeCloseTo(13.7 * B, -3);
    expect(q("operating_cash_flow", 2025, 3)?.value).toBeCloseTo(17.6 * B, -3);
    expect(q("operating_cash_flow", 2025, 4)?.value).toBeCloseTo(17.5 * B, -3);
    expect(q("operating_cash_flow", 2025, 3)?.derived).toBe(true);
  });

  it("assigns instants to the matching fiscal quarter", () => {
    const ar = rows.find((r) => r.metric === "receivables")!;
    expect(ar.fiscalYear).toBe(2025);
    expect(ar.fiscalQuarter).toBe(3);
  });

  it("emits annual rows", () => {
    expect(rows.find((r) => r.metric === "revenue" && r.periodType === "annual")?.fiscalYear).toBe(2025);
  });
});
