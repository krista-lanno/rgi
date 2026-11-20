import { Card, CardTitle, PageHeader, Badge, Delta, Stat, Table, Td, EmptyState, Notice, Disclosure, Field, Input, Select, Textarea, SourceLink, STATUS_TONE, Button } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { DrawdownChart, MiniBars } from "@/components/charts";
import { getDrawdownAnalysis, getHistoricalCases, getIndicators, THRESHOLDS } from "@/lib/services/risk";
import { fmtDate, fmtDateTime, fmtUsd, humanize } from "@/lib/format";
import { deleteCase, saveCase, saveCaseComparison, updateIndicator } from "../actions";
import type { CaseComparisonRow } from "@/lib/db/schema";

export const dynamic = "force-dynamic";
export const metadata = { title: "Risk Radar" };

const GROUPS = [
  { key: "financial", label: "Financial indicators" },
  { key: "industry", label: "Industry indicators" },
  { key: "governance", label: "Business & governance indicators" },
];
const DIR = { up: "↑", down: "↓", flat: "→", unknown: "·" } as const;
const CASE_TYPES: Record<string, string> = { fraud: "Fraud / accounting", valuation: "Valuation bubble", competitive: "Competitive decline", nvidia_drawdown: "NVIDIA drawdown", other: "Other" };
const DIAG_TONE = { company_specific: "warn", sector_wide: "champagne", market_wide: "lavender", no_significant_decline: "up", insufficient_data: "muted" } as const;

function CaseForm({ c }: { c?: Awaited<ReturnType<typeof getHistoricalCases>>[number] }) {
  const ta = (name: keyof NonNullable<typeof c>, label: string) => (
    <Field label={label} className="sm:col-span-2">
      <Textarea name={name} rows={2} defaultValue={(c?.[name] as string) ?? ""} />
    </Field>
  );
  return (
    <ActionForm action={saveCase} className="grid gap-3 sm:grid-cols-2" resetOnSuccess={!c}>
      {c && <input type="hidden" name="id" value={c.id} />}
      <Field label="Company"><Input name="company" defaultValue={c?.company} required /></Field>
      <Field label="Period"><Input name="period" defaultValue={c?.period} required /></Field>
      <Field label="Type">
        <Select name="caseType" defaultValue={c?.caseType ?? "other"}>
          {Object.entries(CASE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </Field>
      <div />
      <Field label="What happened" className="sm:col-span-2"><Textarea name="whatHappened" rows={3} defaultValue={c?.whatHappened} required /></Field>
      {ta("mainCauses", "Main causes")}
      {ta("earlyWarningSigns", "Early warning signs")}
      {ta("financialIndicators", "Financial indicators")}
      {ta("governanceFactors", "Management & governance factors")}
      {ta("stockConsequences", "Stock-price consequences")}
      {ta("resolution", "How it was resolved")}
      {ta("whatToMonitor", "What investors could have monitored")}
      {ta("keyDifferences", "Important differences vs NVIDIA")}
      <div className="sm:col-span-2"><Submit size="sm">{c ? "Save case" : "Add case"}</Submit></div>
    </ActionForm>
  );
}

export default async function RiskPage() {
  const [dd, indicators, cases] = await Promise.all([getDrawdownAnalysis(), getIndicators(), getHistoricalCases()]);
  const byKey = new Map(indicators.map((i) => [i.key, i]));
  const step = Math.max(1, Math.ceil(dd.series.length / 900));
  const ddPoints = dd.series.filter((_, i) => i % step === 0 || i === dd.series.length - 1).map((p) => ({ t: p.ts.getTime(), dd: Math.round(p.drawdownPct * 10) / 10 }));
  const counts = indicators.reduce<Record<string, number>>((a, i) => ((a[i.status] = (a[i.status] ?? 0) + 1), a), {});
  const serious = (counts.concerning ?? 0) + (counts.critical ?? 0);
  const current = dd.episodes.find((e) => e.ongoing);

  return (
    <div className="space-y-6">
      <PageHeader title="Risk Radar" sub="Is this a temporary price decline or a deteriorating business? Compare today's drawdown with history, check the thesis indicators, and learn from past collapses without jumping to dramatic conclusions." />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle sub="Based on closing prices">Current decline</CardTitle>
          {dd.latest != null && dd.ath ? (
            <div className="grid grid-cols-2 gap-4">
              <Stat label="From all-time high" value={<Delta value={dd.currentFromAth} className="text-2xl" />} sub={`${fmtUsd(dd.ath.close)} on ${fmtDate(dd.ath.ts)}`} />
              <Stat label="From 52-week high" value={<Delta value={dd.currentFrom52w} className="text-2xl" />} sub={dd.yearHigh ? `${fmtUsd(dd.yearHigh.close)} on ${fmtDate(dd.yearHigh.ts)}` : undefined} />
              <Stat label="Current price" value={fmtUsd(dd.latest)} />
              <Stat label="Ongoing ≥20% drawdown" value={current ? `${current.declinePct.toFixed(0)}%` : "No"} sub={current ? `since ${fmtDate(current.peakDate)}` : undefined} />
            </div>
          ) : (
            <EmptyState title="Needs price history">Configure Twelve Data or import a CSV of NVDA daily prices in Settings.</EmptyState>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle sub="Compares NVIDIA's move with the Nasdaq (FRED) and the semiconductor ETF SOXX">Market-driven or company-specific?</CardTitle>
          <div className="space-y-3">
            {[dd.diag1m, dd.diag3m].map((d, i) => (
              <div key={i} className="rounded-xl border border-line-soft bg-bg/30 p-3">
                <Badge tone={DIAG_TONE[d.kind]}>{humanize(d.kind)}</Badge>
                <p className="mt-1.5 text-sm text-ink-soft">{d.explanation}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-faint">Rule of thumb: within ~5 points of the market or sector = broad move; far worse than both = company-specific. A correlation check, not proof of cause. Check the Newsroom for the reason.</p>
        </Card>
      </div>

      <Card>
        <CardTitle sub={dd.bars ? `Computed from ${dd.bars.toLocaleString()} daily closes (${fmtDate(dd.firstDate)} to ${fmtDate(dd.lastDate)}), split-adjusted` : "No history loaded"}>Historical NVIDIA drawdowns</CardTitle>
        <DrawdownChart points={ddPoints} />
        {dd.episodes.length ? (
          <div className="mt-5 grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Table head={["Peak", "Trough", "Decline", "Peak → trough", "Recovered", "Time to recover"]}>
                {dd.episodes.map((e) => (
                  <tr key={e.peakDate.toISOString()} className={e.ongoing ? "bg-champagne/5" : ""}>
                    <Td>{fmtDate(e.peakDate)}<div className="text-[11px] text-faint">{fmtUsd(e.peakClose)}</div></Td>
                    <Td>{fmtDate(e.troughDate)}<div className="text-[11px] text-faint">{fmtUsd(e.troughClose)}</div></Td>
                    <Td className="tabular text-down">-{e.declinePct.toFixed(1)}%</Td>
                    <Td className="tabular">{e.durationDays} days</Td>
                    <Td>{e.recoveryDate ? fmtDate(e.recoveryDate) : <Badge tone="champagne">{e.ongoing ? "Ongoing" : "Not yet"}</Badge>}</Td>
                    <Td className="tabular">{e.recoveryDays != null ? `${e.recoveryDays} days (${(e.recoveryDays / 365).toFixed(1)} y)` : "—"}</Td>
                  </tr>
                ))}
              </Table>
            </div>
            <div>
              <div className="mb-2 text-[11px] uppercase tracking-wider text-faint">Largest declines</div>
              <MiniBars data={[...dd.episodes].sort((a, b) => b.declinePct - a.declinePct).slice(0, 7).map((e) => ({ label: `${e.peakDate.getUTCFullYear()}${e.ongoing ? " (now)" : ""}`, value: Math.round(e.declinePct * 10) / 10 }))} height={220} />
            </div>
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">Drawdowns of 20% or more will be listed once price history is available.</p>
        )}
        <Notice tone="neutral">
          NVIDIA has recovered from every past drawdown listed here, but historical recovery patterns do not guarantee future recovery. Recoveries came when the business kept growing. What matters now is whether the fundamentals below still hold.
        </Notice>
      </Card>

      <Card accent={serious >= 3 ? "crit" : serious > 0 ? "warn" : undefined}>
        <CardTitle sub="Missing data is never treated as healthy" right={
          <div className="flex flex-wrap gap-1">
            {(["healthy", "watch", "concerning", "critical", "insufficient_data"] as const).map((k) => <Badge key={k} tone={STATUS_TONE[k]}>{humanize(k)}: {counts[k] ?? 0}</Badge>)}
          </div>
        }>
          Investment thesis checklist
        </CardTitle>
        <p className="mb-4 text-sm text-muted">
          {serious === 0 ? "No indicator is currently concerning or critical." : serious < 3 ? `${serious} indicator(s) need attention. One warning sign alone is not proof of a crisis; look at combinations and severity.` : `${serious} indicators are concerning or critical. A combination of warning signs deserves a careful reassessment of the thesis.`}
        </p>
        <div className="space-y-6">
          {GROUPS.map((g) => (
            <div key={g.key}>
              <h3 className="mb-2 text-xs uppercase tracking-wider text-faint">{g.label}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                {indicators.filter((i) => i.group === g.key).map((i) => (
                  <div key={i.id} className="rounded-xl border border-line-soft bg-bg/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{i.name}</span>
                      <span className="flex items-center gap-1.5">
                        <span className="text-muted" title={`Direction: ${i.direction}`}>{DIR[i.direction as keyof typeof DIR]}</span>
                        <Badge tone={STATUS_TONE[i.status]}>{humanize(i.status)}</Badge>
                        <Badge tone="muted">{i.isAuto ? "Auto" : "Manual"}</Badge>
                      </span>
                    </div>
                    <div className="mt-1.5 text-sm text-ink-soft">{i.latestValue ?? <span className="text-muted">No data yet</span>}</div>
                    {i.previousValue && <div className="text-xs text-muted">Previous: {i.previousValue}</div>}
                    <p className="mt-1.5 text-xs leading-relaxed text-muted">{i.whyItMatters}</p>
                    {i.notes && <p className="mt-1 text-xs text-champagne/90">{i.notes}</p>}
                    <div className="mt-1.5 text-[11px] text-faint">
                      {i.dataDate ? `Data: ${fmtDate(i.dataDate)} · ` : ""}Updated {i.updatedAt ? fmtDateTime(i.updatedAt) : "never"}
                      {i.source && ` · ${i.source}`} {i.sourceUrl && <SourceLink href={i.sourceUrl}>source</SourceLink>}
                    </div>
                    {i.isAuto && THRESHOLDS[i.key as keyof typeof THRESHOLDS] && <div className="mt-1 text-[11px] text-faint">Rule: {THRESHOLDS[i.key as keyof typeof THRESHOLDS]}</div>}
                    {!i.isAuto && (
                      <Disclosure summary="Update from evidence" className="mt-2">
                        <ActionForm action={updateIndicator} className="grid gap-2 sm:grid-cols-2">
                          <input type="hidden" name="id" value={i.id} />
                          <Field label="Latest development" className="sm:col-span-2"><Textarea name="latestValue" rows={2} defaultValue={i.latestValue ?? ""} /></Field>
                          <Field label="Previous" className="sm:col-span-2"><Input name="previousValue" defaultValue={i.previousValue ?? ""} /></Field>
                          <Field label="Status">
                            <Select name="status" defaultValue={i.status}>
                              {["healthy", "watch", "concerning", "critical", "insufficient_data"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                            </Select>
                          </Field>
                          <Field label="Direction">
                            <Select name="direction" defaultValue={i.direction}>
                              {["up", "down", "flat", "unknown"].map((s) => <option key={s} value={s}>{s}</option>)}
                            </Select>
                          </Field>
                          <Field label="Source name"><Input name="source" defaultValue={i.source ?? ""} placeholder="e.g. NVIDIA 10-Q, Reuters" /></Field>
                          <Field label="Source URL"><Input name="sourceUrl" type="url" defaultValue={i.sourceUrl ?? ""} /></Field>
                          <Field label="Data date"><Input name="dataDate" type="date" defaultValue={i.dataDate ?? ""} /></Field>
                          <Field label="Notes"><Input name="notes" defaultValue={i.notes ?? ""} /></Field>
                          <div className="sm:col-span-2"><Submit size="sm">Save</Submit></div>
                        </ActionForm>
                      </Disclosure>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardTitle sub="Editable research database. Similarity is not proof of wrongdoing; allegations are not facts.">Historical comparisons</CardTitle>
        <Notice tone="lavender">
          These cases help you recognise patterns early. NVIDIA should never be equated with Enron or Wirecard because of controversy alone. For each case, the &quot;NVIDIA today&quot; column pulls live from the thesis checklist above, so it is only as good as the evidence recorded there.
        </Notice>
        <div className="mt-4 space-y-3">
          {cases.map((c) => (
            <details key={c.id} className="group rounded-xl border border-line-soft bg-bg/30 p-4">
              <summary className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span className="chev text-lavender transition-transform">›</span>
                  <span className="font-display text-lg text-ink">{c.company}</span>
                  <span className="text-sm text-muted">{c.period}</span>
                </span>
                <span className="flex gap-1.5">
                  <Badge tone={c.caseType === "fraud" ? "rose" : c.caseType === "nvidia_drawdown" ? "lavender" : "champagne"}>{CASE_TYPES[c.caseType]}</Badge>
                  {c.isSeed && <Badge tone="muted">Seed notes, verify</Badge>}
                </span>
              </summary>
              <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
                {([
                  ["What happened", c.whatHappened],
                  ["Main causes", c.mainCauses],
                  ["Early warning signs", c.earlyWarningSigns],
                  ["Financial indicators", c.financialIndicators],
                  ["Management & governance", c.governanceFactors],
                  ["Stock-price consequences", c.stockConsequences],
                  ["Resolution", c.resolution],
                  ["What investors could have monitored", c.whatToMonitor],
                ] as const).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k}>
                    <div className="text-[11px] uppercase tracking-wider text-faint">{k}</div>
                    <p className="mt-0.5 leading-relaxed text-ink-soft">{v}</p>
                  </div>
                ))}
              </div>
              {c.keyDifferences && (
                <div className="mt-4 rounded-xl border border-champagne/20 bg-champagne/5 p-3 text-sm">
                  <div className="text-[11px] uppercase tracking-wider text-champagne">Important differences</div>
                  <p className="mt-0.5 text-ink-soft">{c.keyDifferences}</p>
                </div>
              )}
              {c.comparison.length > 0 && (
                <Table head={["Indicator", "Historical case", "NVIDIA today", "Similarity"]} className="mt-4">
                  {c.comparison.map((row: CaseComparisonRow, idx: number) => {
                    const ind = row.indicatorKey ? byKey.get(row.indicatorKey) : undefined;
                    return (
                      <tr key={idx}>
                        <Td className="text-ink">{row.indicator}</Td>
                        <Td className="text-xs text-muted">{row.historical}</Td>
                        <Td className="text-xs">
                          {ind ? (
                            <>
                              <Badge tone={STATUS_TONE[ind.status]}>{humanize(ind.status)}</Badge>
                              <div className="mt-1 text-ink-soft">{ind.latestValue ?? "No evidence recorded yet"}</div>
                            </>
                          ) : (
                            <span className="text-muted">Not linked</span>
                          )}
                        </Td>
                        <Td>
                          <Badge tone={row.similarity === "high" ? "crit" : row.similarity === "medium" ? "warn" : row.similarity === "low" ? "up" : "muted"}>{humanize(row.similarity)}</Badge>
                          {row.similarityNote && <div className="mt-1 text-[11px] text-faint">{row.similarityNote}</div>}
                        </Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
              <div className="mt-4 space-y-2">
                <Disclosure summary="Edit comparison table">
                  <ActionForm action={saveCaseComparison} className="space-y-2">
                    <input type="hidden" name="id" value={c.id} />
                    {[...c.comparison, { indicator: "", indicatorKey: "", historical: "", similarity: "unknown" as const, similarityNote: "" }].map((row, idx) => (
                      <div key={idx} className="grid gap-2 rounded-lg border border-line-soft p-2 sm:grid-cols-5">
                        <Input name="indicator" defaultValue={row.indicator} placeholder="Indicator" />
                        <Select name="indicatorKey" defaultValue={row.indicatorKey ?? ""}>
                          <option value="">Link to checklist…</option>
                          {indicators.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
                        </Select>
                        <Input name="historical" defaultValue={row.historical} placeholder="Historical evidence" />
                        <Select name="similarity" defaultValue={row.similarity}>
                          {["unknown", "low", "medium", "high"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                        </Select>
                        <Input name="similarityNote" defaultValue={row.similarityNote ?? ""} placeholder="Why (evidence)" />
                      </div>
                    ))}
                    <p className="text-[11px] text-faint">Leave the indicator name empty to remove a row. The last row adds a new one.</p>
                    <Submit size="sm">Save comparison</Submit>
                  </ActionForm>
                </Disclosure>
                <Disclosure summary="Edit case notes">
                  <CaseForm c={c} />
                  <form action={deleteCase} className="mt-2">
                    <input type="hidden" name="id" value={c.id} />
                    <Button size="sm" variant="danger" type="submit">Delete case</Button>
                  </form>
                </Disclosure>
              </div>
            </details>
          ))}
        </div>
        <Disclosure summary="Add a historical case" className="mt-4">
          <CaseForm />
        </Disclosure>
      </Card>
    </div>
  );
}
