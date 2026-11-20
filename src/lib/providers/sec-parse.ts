/**
 * Parses SEC EDGAR "companyfacts" XBRL JSON into clean quarterly / annual series.
 *
 * Quirks handled:
 *  - Facts are repeated across filings (comparatives); the latest filed value per period wins (restatements).
 *  - 10-Qs report income-statement quarters directly, but cash-flow items only year-to-date (6M, 9M).
 *  - 10-Ks report the full year only, so Q4 is derived as FY - (Q1+Q2+Q3). Derived values are flagged.
 *  - Fiscal years are labelled by the calendar year in which they end (NVIDIA FY2027 ends Jan 2027).
 */

export type SecFact = { start?: string; end: string; val: number; filed: string; form: string; accn: string; fy?: number; fp?: string; frame?: string };

type Units = Record<string, SecFact[]>;
export type CompanyFacts = { cik: number; entityName: string; facts: Record<string, Record<string, { label?: string; units: Units }>> };

type Kind = "flow" | "instant" | "average";

export const METRIC_DEFS: { key: string; label: string; kind: Kind; unit: string; tags: string[]; taxonomy?: string }[] = [
  { key: "revenue", label: "Revenue", kind: "flow", unit: "USD", tags: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet"] },
  { key: "gross_profit", label: "Gross profit", kind: "flow", unit: "USD", tags: ["GrossProfit"] },
  { key: "operating_income", label: "Operating income", kind: "flow", unit: "USD", tags: ["OperatingIncomeLoss"] },
  { key: "net_income", label: "Net income", kind: "flow", unit: "USD", tags: ["NetIncomeLoss"] },
  { key: "eps_diluted", label: "EPS (diluted)", kind: "average", unit: "USD/shares", tags: ["EarningsPerShareDiluted"] },
  { key: "operating_cash_flow", label: "Operating cash flow", kind: "flow", unit: "USD", tags: ["NetCashProvidedByUsedInOperatingActivities"] },
  { key: "capex", label: "Capital expenditure", kind: "flow", unit: "USD", tags: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"] },
  { key: "d_and_a", label: "Depreciation & amortization", kind: "flow", unit: "USD", tags: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"] },
  { key: "cash", label: "Cash & equivalents", kind: "instant", unit: "USD", tags: ["CashAndCashEquivalentsAtCarryingValue"] },
  { key: "marketable_securities", label: "Marketable securities", kind: "instant", unit: "USD", tags: ["MarketableSecuritiesCurrent", "AvailableForSaleSecuritiesDebtSecuritiesCurrent"] },
  { key: "debt", label: "Debt", kind: "instant", unit: "USD", tags: ["LongTermDebt", "LongTermDebtNoncurrent"] },
  { key: "inventory", label: "Inventory", kind: "instant", unit: "USD", tags: ["InventoryNet"] },
  { key: "receivables", label: "Accounts receivable", kind: "instant", unit: "USD", tags: ["AccountsReceivableNetCurrent"] },
  { key: "diluted_shares", label: "Diluted shares (weighted avg)", kind: "average", unit: "shares", tags: ["WeightedAverageNumberOfDilutedSharesOutstanding"] },
  { key: "shares_outstanding", label: "Shares outstanding", kind: "instant", unit: "shares", tags: ["EntityCommonStockSharesOutstanding"], taxonomy: "dei" },
];

export type ParsedMetric = {
  metric: string;
  periodType: "quarter" | "annual" | "instant";
  fiscalYear: number;
  fiscalQuarter: number | null;
  periodStart: string | null;
  periodEnd: string;
  value: number;
  unit: string;
  derived: boolean;
  form: string | null;
  filedAt: string | null;
  accn: string | null;
  note?: string;
};

const DAY = 86_400_000;
const d = (s: string) => new Date(`${s}T00:00:00Z`).getTime();
const days = (a: string, b: string) => Math.round((d(b) - d(a)) / DAY);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const fyLabel = (fyStart: string) => new Date(d(fyStart) + 364 * DAY).getUTCFullYear();

function collect(facts: CompanyFacts, def: (typeof METRIC_DEFS)[number]): SecFact[] {
  const tax = facts.facts[def.taxonomy ?? "us-gaap"] ?? {};
  const byKey = new Map<string, { f: SecFact; prio: number }>();
  def.tags.forEach((tag, prio) => {
    const units = tax[tag]?.units;
    if (!units) return;
    const arr = units[def.unit] ?? Object.values(units)[0] ?? [];
    for (const f of arr) {
      if (typeof f.val !== "number" || !f.end) continue;
      if (!/^(10-K|10-Q|10-K\/A|10-Q\/A|20-F|8-K)/.test(f.form ?? "")) continue;
      const key = `${f.start ?? ""}|${f.end}`;
      const cur = byKey.get(key);
      if (!cur || prio < cur.prio || (prio === cur.prio && f.filed > cur.f.filed)) byKey.set(key, { f, prio });
    }
  });
  return [...byKey.values()].map((x) => x.f);
}

/** Determines fiscal-year start dates from long-duration periods and direct quarters. */
function fiscalYearStarts(flow: SecFact[]): string[] {
  const starts = new Set<string>();
  for (const f of flow) if (f.start && days(f.start, f.end) >= 170) starts.add(f.start);
  const sorted = () => [...starts].sort();
  const quarters = flow.filter((f) => f.start && inRange(days(f.start!, f.end), 80, 100)).sort((a, b) => a.start!.localeCompare(b.start!));
  for (const q of quarters) {
    const fs = sorted();
    const near = fs.find((s) => Math.abs(days(s, q.start!)) <= 7);
    if (near) continue;
    const prior = fs.filter((s) => s < q.start!).pop();
    if (!prior || days(prior, q.start!) > 340) starts.add(q.start!);
  }
  // merge starts that are within a week of each other
  const merged: string[] = [];
  for (const s of sorted()) if (!merged.length || days(merged[merged.length - 1], s) > 7) merged.push(s);
  return merged;
}

const inRange = (n: number, a: number, b: number) => n >= a && n <= b;

function fyStartFor(date: string, fyStarts: string[]): string | null {
  let best: string | null = null;
  for (const s of fyStarts) if (s <= iso(d(date) + 7 * DAY) && days(s, date) < 380) best = s;
  return best;
}

export function parseCompanyFacts(facts: CompanyFacts): ParsedMetric[] {
  const out: ParsedMetric[] = [];
  const revenueDef = METRIC_DEFS[0];
  const anchorFlow = collect(facts, revenueDef);
  const fyStarts = fiscalYearStarts(anchorFlow);
  const quarterEnds: { end: string; fy: number; q: number }[] = [];

  for (const def of METRIC_DEFS) {
    const raw = collect(facts, def);
    if (!raw.length) continue;

    if (def.kind === "instant") {
      for (const f of raw) {
        const fs = fyStartFor(f.end, fyStarts);
        const match = quarterEnds.find((q) => Math.abs(days(q.end, f.end)) <= 10);
        const fy = match?.fy ?? (fs ? fyLabel(fs) : new Date(d(f.end)).getUTCFullYear());
        const fq = match?.q ?? (fs ? Math.min(4, Math.max(1, Math.round(days(fs, f.end) / 91.3))) : null);
        out.push({ metric: def.key, periodType: "instant", fiscalYear: fy, fiscalQuarter: fq, periodStart: null, periodEnd: f.end, value: f.val, unit: def.unit, derived: false, form: f.form, filedAt: f.filed, accn: f.accn });
      }
      continue;
    }

    const flows = raw.filter((f) => f.start);
    // annual
    for (const f of flows) {
      if (!inRange(days(f.start!, f.end), 340, 380)) continue;
      out.push({ metric: def.key, periodType: "annual", fiscalYear: fyLabel(f.start!), fiscalQuarter: null, periodStart: f.start!, periodEnd: f.end, value: f.val, unit: def.unit, derived: false, form: f.form, filedAt: f.filed, accn: f.accn });
    }
    // quarters, grouped by fiscal year start
    const starts = fyStarts.length ? fyStarts : fiscalYearStarts(flows);
    for (const fs of starts) {
      const inYear = flows.filter((f) => {
        const st = fyStartFor(f.start!, starts);
        return st === fs;
      });
      const ytd = new Map<string, SecFact>(); // end -> fact starting at fs
      const direct = new Map<string, SecFact>(); // end -> ~90 day fact
      for (const f of inYear) {
        const dur = days(f.start!, f.end);
        if (Math.abs(days(fs, f.start!)) <= 7) ytd.set(f.end, f);
        if (inRange(dur, 80, 100)) direct.set(f.end, f);
      }
      const ends = [...new Set([...ytd.keys(), ...direct.keys()])].sort();
      // collapse ends within 10 days (e.g. 52/53-week calendars)
      const qEnds: string[] = [];
      for (const e of ends) if (!qEnds.length || days(qEnds[qEnds.length - 1], e) > 10) qEnds.push(e);
      let cum = 0;
      let cumComplete = true;
      qEnds.slice(0, 4).forEach((end, idx) => {
        const q = idx + 1;
        const dir = direct.get(end);
        const y = ytd.get(end);
        let value: number | null = null;
        let derived = false;
        let src: SecFact | undefined;
        let note: string | undefined;
        if (dir) {
          value = dir.val;
          src = dir;
        } else if (y && cumComplete && def.kind === "flow") {
          value = y.val - cum;
          derived = q > 1;
          src = y;
          if (derived) note = q === 4 ? "Derived: full year minus Q1-Q3" : `Derived: ${Math.round(days(fs, end) / 30.4)}-month YTD minus prior quarters`;
        } else if (y && def.key === "eps_diluted" && q === 4 && cumComplete) {
          value = y.val - cum;
          derived = true;
          src = y;
          note = "Approximation: annual EPS minus Q1-Q3 EPS (share counts differ by quarter)";
        }
        if (value == null || !src) {
          cumComplete = false;
          return;
        }
        cum += value;
        const fy = fyLabel(fs);
        if (def.key === revenueDef.key) quarterEnds.push({ end, fy, q });
        out.push({
          metric: def.key,
          periodType: "quarter",
          fiscalYear: fy,
          fiscalQuarter: q,
          periodStart: dir?.start ?? null,
          periodEnd: end,
          value,
          unit: def.unit,
          derived,
          form: src.form,
          filedAt: src.filed,
          accn: src.accn,
          note,
        });
      });
    }
  }

  // Combine debt current+noncurrent when only the split tags exist (LongTermDebt preferred above).
  return out;
}

export function filingUrl(cik: number, accn: string | null): string | null {
  if (!accn) return null;
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replace(/-/g, "")}/`;
}
