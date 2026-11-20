"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { SCENARIO_DEFAULTS, simulate, scenarioNarrative, type ScenarioKind, type ScenarioInput } from "@/lib/calc/scenario";
import { Card, CardTitle, Field, Input, Table, Td } from "./ui";

const KINDS: { key: ScenarioKind; label: string; letter: string; desc: string }[] = [
  { key: "growth", letter: "A", label: "Continued growth", desc: "AI demand stays strong, NVIDIA keeps its edge, revenue keeps growing, margins stay healthy." },
  { key: "correction", letter: "B", label: "Moderate correction", desc: "Stock falls ~15-25% on weaker sentiment while fundamentals stay relatively healthy." },
  { key: "crash", letter: "C", label: "Major market crash", desc: "Stock falls ~30-50% with broad tech; AI sentiment sours; recovery may take a long time." },
  { key: "deterioration", letter: "D", label: "Fundamental deterioration", desc: "Growth slows materially, customers cut spending, competition and margins worsen. Buying more is not automatically beneficial." },
];

const C = ["#b8a6f0", "#e8d1a4", "#e6a5b6"];

export function ScenarioSimulator({ startPrice, startLabel, budget, currency }: { startPrice: number; startLabel: string; budget: number; currency: string }) {
  const [kind, setKind] = useState<ScenarioKind>("correction");
  const [overrides, setOverrides] = useState<Partial<Record<ScenarioKind, Partial<ScenarioInput>>>>({});
  const input: ScenarioInput = { ...SCENARIO_DEFAULTS[kind], startPrice, budget, ...overrides[kind] };
  const set = (k: keyof ScenarioInput, v: number) => setOverrides((o) => ({ ...o, [kind]: { ...o[kind], [k]: v } }));
  const result = useMemo(() => simulate(input), [JSON.stringify(input)]); // eslint-disable-line react-hooks/exhaustive-deps
  const notes = scenarioNarrative(kind, result.outcomes, result.finalPrice, input.startPrice);
  const money = (n: number) => new Intl.NumberFormat("en-IE", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  const chart = result.path.map((p, m) => ({ m, price: p, ...Object.fromEntries(result.outcomes.map((o) => [o.key, o.valuePath[m]])) }));
  const staged = result.outcomes.find((o) => o.key === "staged")!;

  const num = (k: keyof ScenarioInput, label: string, opts: { step?: number; min?: number; max?: number; hint?: string } = {}) => (
    <Field label={label} hint={opts.hint}>
      <Input type="number" value={input[k] as number} step={opts.step ?? 1} min={opts.min ?? 0} max={opts.max} onChange={(e) => set(k, Number(e.target.value))} />
    </Field>
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-4" role="tablist">
        {KINDS.map((k) => (
          <button key={k.key} role="tab" aria-selected={kind === k.key} onClick={() => setKind(k.key)} className={clsx("rounded-2xl border p-4 text-left transition-colors", kind === k.key ? "border-lavender/50 bg-lavender/10" : "border-line bg-surface hover:bg-surface-2")}>
            <div className="text-[11px] uppercase tracking-wider text-faint">Scenario {k.letter}</div>
            <div className="mt-0.5 font-display text-lg text-ink">{k.label}</div>
            <div className="mt-1 text-xs leading-relaxed text-muted">{k.desc}</div>
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle sub={`Starting price defaults to ${startLabel}`}>Assumptions (hypothetical)</CardTitle>
          <div className="grid grid-cols-2 gap-3">
            {num("startPrice", "Starting price (USD)", { step: 0.01 })}
            {num("budget", `Investment amount (${currency})`, { step: 50 })}
            {num("months", "Horizon (months)", { min: 3, max: 120 })}
            {kind === "growth" ? num("annualGrowthPct", "Annual price growth %", { min: -50, max: 200 }) : num("declinePct", "Decline from start %", { max: 95 })}
            {kind !== "growth" && num("declineMonths", "Months to bottom", { min: 1 })}
            {kind !== "growth" && num("recoveryPct", "Recovery from bottom %", { max: 500 })}
            {num("stages", "Number of purchase stages", { min: 1, max: 24 })}
            {num("intervalMonths", "Months between purchases", { min: 1, max: 24 })}
            {num("reservePct", "Reserve % of budget", { max: 90 })}
            {num("reserveTriggerPct", "Use reserve after decline %", { max: 95 })}
            {num("waitTriggerPct", "'Wait' approach buys after %", { max: 95 })}
            {kind === "deterioration" && num("thesisBreakMonth", "Plan pauses from month", { min: 0, hint: "When the thesis is judged broken" })}
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle sub="Portfolio value (holdings + uninvested cash) along the hypothetical path">Illustrative results</CardTitle>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#22253a" vertical={false} />
                <XAxis dataKey="m" stroke="#8f91a8" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(m) => `M${m}`} />
                <YAxis yAxisId="v" stroke="#8f91a8" fontSize={11} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => money(Number(v))} />
                <YAxis yAxisId="p" orientation="right" stroke="#6b6d84" fontSize={11} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => `$${Number(v).toFixed(0)}`} />
                <Tooltip contentStyle={{ background: "#15171f", border: "1px solid #2a2e3f", borderRadius: 12, fontSize: 12 }} labelFormatter={(m) => `Month ${m}`} formatter={(v, n) => [n === "Price" ? `$${Number(v).toFixed(2)}` : money(Number(v)), n]} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {result.outcomes.map((o, i) => <Line key={o.key} yAxisId="v" type="monotone" dataKey={o.key} name={o.label} stroke={C[i]} dot={false} strokeWidth={1.8} isAnimationActive={false} />)}
                <Line yAxisId="p" type="monotone" dataKey="price" name="Price" stroke="#6b6d84" strokeDasharray="3 3" dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <Table head={["Approach", "Invested", "Cash left", "Avg price", "End value", "Result", "Worst point"]} className="mt-4">
            {result.outcomes.map((o) => (
              <tr key={o.key}>
                <Td>
                  <div className="text-ink">{o.label}</div>
                  <div className="text-[11px] text-faint">{o.description}</div>
                </Td>
                <Td className="tabular">{money(o.invested)}</Td>
                <Td className="tabular">{money(o.cash)}</Td>
                <Td className="tabular">{o.avgPrice ? `$${o.avgPrice.toFixed(2)}` : "—"}</Td>
                <Td className="tabular">{money(o.finalValue)}</Td>
                <Td className={clsx("tabular", o.gainPct >= 0 ? "text-up" : "text-down")}>{o.gainPct >= 0 ? "+" : ""}{o.gainPct.toFixed(1)}%</Td>
                <Td className="tabular text-muted">{o.worstPositionPct != null ? `${o.worstPositionPct.toFixed(0)}%` : "—"}</Td>
              </tr>
            ))}
          </Table>
          <ul className="mt-4 space-y-1.5 text-sm text-ink-soft">
            {notes.map((n, i) => <li key={i} className="flex gap-2"><span className="text-lavender">•</span>{n}</li>)}
          </ul>
        </Card>
      </div>

      <Card>
        <CardTitle sub="Purchases made by the balanced staged plan in this hypothetical path">Staged plan purchases</CardTitle>
        {staged.purchases.length ? (
          <Table head={["Month", "Stage", "Hypothetical price", "Amount", "Shares"]}>
            {staged.purchases.map((p, i) => (
              <tr key={i}>
                <Td>M{p.month}</Td>
                <Td>{p.label}</Td>
                <Td className="tabular">${p.price.toFixed(2)}</Td>
                <Td className="tabular">{money(p.amount)}</Td>
                <Td className="tabular">{p.shares.toFixed(4)}</Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-muted">No purchases in this path.</p>
        )}
        {kind === "deterioration" && (
          <p className="mt-3 text-sm text-ink-soft">
            Why pausing matters here: when revenue growth slows, customers cut capex and margins fall, the original reason for owning the stock may no longer hold. A lower price then reflects a weaker business, not a bargain. The plan pauses until you reassess the thesis.
          </p>
        )}
      </Card>
    </div>
  );
}
