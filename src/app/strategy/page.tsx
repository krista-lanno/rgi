import Link from "next/link";
import clsx from "clsx";
import { Card, CardTitle, Badge, Delta, Stat, Field, Input, Select, Textarea, Table, Td, Notice, EmptyState, Disclosure, PageHeader, Button, type Tone } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { ACTION_LABELS, OUTLOOK_META } from "@/components/dashboard";
import { getPortfolioState } from "@/lib/services/strategy";
import { latestOutlook } from "@/lib/ai/analyst";
import { getDb, schema as s } from "@/lib/db/client";
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, fmtPct, fmtUsd, humanize } from "@/lib/format";
import { addAlert, addStage, addTransaction, deleteAlert, deleteStage, deleteTransaction, markReviewed, resetReference, resetStages, setStageStatus, updateStage, updateStrategy } from "../actions";
import { StrategyTabs } from "./tabs";

export const dynamic = "force-dynamic";
export const metadata = { title: "My Strategy" };

const STATUS_TONE: Record<string, Tone> = { pending: "neutral", ready: "champagne", completed: "up", skipped: "muted", available: "lavender" };
const TRIGGER_LABEL: Record<string, string> = { manual: "Your decision", time: "Time-based review", price: "Price decline", fundamental: "Business confirmation", reserve: "Reserve" };

export default async function StrategyPage({ searchParams }: { searchParams: Promise<{ setup?: string }> }) {
  const sp = await searchParams;
  const [ps, outlook] = await Promise.all([getPortfolioState(), latestOutlook()]);
  const db = await getDb();
  const alerts = await db.select().from(s.alertRules);
  const { strategy, stages, position, budget, exposure, quote, fx, txs } = ps;

  if (!strategy || !budget) {
    return (
      <div>
        <PageHeader title="My Strategy" />
        <EmptyState title="No active strategy" action={<Link href="/setup" className="text-lavender">Run setup →</Link>} />
      </div>
    );
  }
  const cur = strategy.currency;
  const o = outlook?.payload as { strategyAction?: string; nextPurchase?: string; outlook?: string } | undefined;

  return (
    <div className="space-y-6">
      <PageHeader title="My Strategy" sub="Balanced gradual accumulation: build gradually, keep a reserve, never chase or panic. Price levels prompt a review; they never buy anything." right={<StrategyTabs />} />
      {sp.setup === "done" && <Notice tone="lavender" title="Your plan is ready">Review the stages below. Record purchases manually after you make them in Lightyear.</Notice>}
      {exposure.level === "concentration_warning" && <Notice tone="crit" title="Concentration risk">{exposure.message}</Notice>}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle sub={quote ? `Valued at ${fmtUsd(quote.price)} (${quote.freshness.label})` : "No current price: market value unavailable"}>Position</CardTitle>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Shares" value={fmtNum(position.shares, 6)} />
            <Stat label="Average price" value={fmtUsd(position.avgPriceUsd)} />
            <Stat label="Total invested" value={fmtMoney(position.grossInvestedEur, cur)} sub="incl. fees" />
            <Stat label="Cost basis (held)" value={fmtMoney(position.costBasisEur, cur)} />
            <Stat label="Market value" value={position.marketValueEur != null ? fmtMoney(position.marketValueEur, "EUR") : fmtUsd(position.marketValueUsd)} sub={position.marketValueEur != null ? fmtUsd(position.marketValueUsd) : fx ? undefined : "EUR value needs FRED FX rate"} />
            <Stat label="Unrealised" value={position.unrealizedEur != null ? fmtMoney(position.unrealizedEur, "EUR") : fmtUsd(position.unrealizedUsd)} sub={<Delta value={position.returnPct} />} />
          </div>
          {position.realizedEur !== 0 && <p className="mt-3 text-xs text-muted">Realised P/L from sales: {fmtMoney(position.realizedEur, cur)}</p>}
          <p className="mt-3 text-[11px] text-faint">{fx ? `FX: ${fx.rate.toFixed(4)} USD per EUR (FRED, ${fx.date}). ` : ""}Return uses average-cost basis. Currency moves affect EUR returns.</p>
        </Card>

        <Card accent="champagne">
          <CardTitle sub="Budget for this plan">Budget</CardTitle>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Total budget" value={fmtMoney(strategy.totalBudget, cur, 0)} />
            <Stat label="Invested" value={fmtMoney(budget.investedInStrategy, cur)} />
            <Stat label="Remaining" value={fmtMoney(budget.remainingBudget, cur)} />
            <Stat label="Min. reserve" value={fmtMoney(strategy.minCashReserve, cur, 0)} sub={budget.reserveOk ? <span className="text-up">intact</span> : <span className="text-warn">below minimum</span>} />
            <Stat label="Open stages" value={budget.remainingPlannedStages} sub={`${fmtMoney(budget.remainingPlannedAmount, cur, 0)} planned`} />
          </div>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-gradient-to-r from-lavender to-rose" style={{ width: `${Math.min(100, (budget.investedInStrategy / Math.max(1, strategy.totalBudget)) * 100)}%` }} />
          </div>
        </Card>

        <Card>
          <CardTitle sub="Direct shares + indirect via ETFs" right={<Link href="/settings#portfolio" className="text-xs text-lavender">Edit holdings</Link>}>Portfolio exposure</CardTitle>
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Direct" value={fmtPct(exposure.directPct, 1, false)} />
            <Stat label="Indirect" value={fmtPct(exposure.indirectPct, 1, false)} />
            <Stat label="Total" value={<span className={exposure.level === "concentration_warning" ? "text-crit" : ""}>{fmtPct(exposure.totalPct, 1, false)}</span>} />
          </div>
          <p className={clsx("mt-3 text-sm", exposure.level === "concentration_warning" ? "text-crit" : exposure.level === "above_target" ? "text-warn" : "text-ink-soft")}>{exposure.message}</p>
          {exposure.breakdown.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted">
              {exposure.breakdown.map((b) => (
                <li key={b.ticker}>{b.ticker}: {fmtMoney(b.valueEur, "EUR", 0)} × {b.nvdaWeightPct}% NVIDIA weight ≈ {fmtMoney(b.nvdaValueEur, "EUR", 0)}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-[11px] text-faint">Guideline {ps.settings.targetAllocationMinPct}-{ps.settings.targetAllocationMaxPct}% direct; warning above {ps.settings.concentrationWarningPct}%. Configurable guidelines, not rules.{exposure.directValueIsCostBasis && " Direct value uses cost basis (no current price/FX)."}</p>
        </Card>
      </div>

      {/* Stage timeline */}
      <Card>
        <CardTitle
          sub="Edit, skip, complete or reset any stage. Conditions only flag that a stage deserves a look."
          right={
            <>
              <form action={addStage}>
                <input type="hidden" name="strategyId" value={strategy.id} />
                <Button size="sm" type="submit">Add stage</Button>
              </form>
              <form action={resetStages}>
                <Button size="sm" variant="ghost" type="submit">Reset all</Button>
              </form>
            </>
          }
        >
          Staged plan
        </CardTitle>
        {o?.strategyAction && (
          <div className="mb-4 rounded-xl border border-lavender/25 bg-lavender/5 px-4 py-3 text-sm">
            <span className="text-[11px] uppercase tracking-wider text-lavender">Latest AI assessment · {fmtDateTime(outlook!.createdAt)}</span>
            <div className="mt-0.5 text-ink">{ACTION_LABELS[o.strategyAction]} <Badge tone={OUTLOOK_META[o.outlook ?? "neutral"]?.tone ?? "neutral"}>{OUTLOOK_META[o.outlook ?? "neutral"]?.label}</Badge></div>
            <div className="mt-1 text-xs text-muted">{o.nextPurchase}</div>
          </div>
        )}
        <ol className="relative space-y-3">
          {stages.map((st, i) => (
            <li key={st.id} className={clsx("rounded-xl border p-4", st.conditionMet ? "border-champagne/40 bg-champagne/5" : "border-line-soft bg-bg/30")}>
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className={clsx("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs", st.status === "completed" ? "border-up/50 bg-up/15 text-up" : "border-line text-ink-soft")}>{st.status === "completed" ? "✓" : i + 1}</span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-ink">{st.name}</span>
                      <Badge tone={STATUS_TONE[st.status] ?? "neutral"}>{humanize(st.status)}</Badge>
                      <Badge tone="muted">{TRIGGER_LABEL[st.triggerType]}</Badge>
                      {st.conditionMet && <Badge tone="champagne">Condition met: review</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-muted">{st.purpose}</p>
                    <p className="mt-1 text-xs text-ink-soft">{st.hint}</p>
                    {st.fundamentalCondition && st.triggerType !== "fundamental" && <p className="mt-1 text-xs text-faint">Also requires: {st.fundamentalCondition}</p>}
                  </div>
                </div>
                <div className="grid shrink-0 grid-cols-3 gap-4 text-sm md:text-right">
                  <Stat label="Planned" value={fmtMoney(st.plannedAmount, cur, 0)} />
                  <Stat label="Invested" value={fmtMoney(st.actual, cur, 0)} />
                  <Stat label="Left" value={fmtMoney(st.remaining, cur, 0)} />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(["completed", "skipped", st.triggerType === "reserve" ? "available" : "pending"] as const).filter((x) => x !== st.status).map((status) => (
                  <form key={status} action={setStageStatus}>
                    <input type="hidden" name="id" value={st.id} />
                    <input type="hidden" name="status" value={status} />
                    <Button size="sm" variant={status === "completed" ? "secondary" : "ghost"} type="submit">
                      {status === "completed" ? "Mark completed" : status === "skipped" ? "Skip" : "Reset"}
                    </Button>
                  </form>
                ))}
                <Disclosure summary="Edit stage" className="w-full">
                  <ActionForm action={updateStage} className="grid gap-3 sm:grid-cols-2">
                    <input type="hidden" name="id" value={st.id} />
                    <Field label="Name"><Input name="name" defaultValue={st.name} required /></Field>
                    <Field label={`Planned amount (${cur})`}><Input name="plannedAmount" type="number" step="0.01" min="0" defaultValue={st.plannedAmount} required /></Field>
                    <Field label="Trigger type">
                      <Select name="triggerType" defaultValue={st.triggerType}>
                        {Object.entries(TRIGGER_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </Select>
                    </Field>
                    <Field label="Price decline from reference (%)" hint="For price/reserve stages, e.g. 10, 15, 20, 30, 40"><Input name="priceDeclinePct" type="number" step="0.5" min="0" max="99" defaultValue={st.priceDeclinePct ?? ""} /></Field>
                    <Field label="Planned review date"><Input name="plannedDate" type="date" defaultValue={st.plannedDate ?? ""} /></Field>
                    <Field label="Purpose"><Input name="purpose" defaultValue={st.purpose} /></Field>
                    <Field label="Business condition (fundamental trigger)" className="sm:col-span-2"><Textarea name="fundamentalCondition" rows={2} defaultValue={st.fundamentalCondition ?? ""} /></Field>
                    <Field label="Notes" className="sm:col-span-2"><Textarea name="notes" rows={2} defaultValue={st.notes ?? ""} /></Field>
                    <div className="flex items-center gap-2 sm:col-span-2">
                      <Submit size="sm">Save stage</Submit>
                    </div>
                  </ActionForm>
                  <form action={deleteStage} className="mt-2">
                    <input type="hidden" name="id" value={st.id} />
                    <Button size="sm" variant="danger" type="submit">Delete stage</Button>
                  </form>
                </Disclosure>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle sub="Fractional shares supported. Lightyear data is not connected; enter what your order confirmation shows.">Record a transaction</CardTitle>
          <ActionForm action={addTransaction} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
            <Field label="Date"><Input name="tradeDate" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} max={new Date().toISOString().slice(0, 10)} /></Field>
            <Field label="Type">
              <Select name="side" defaultValue="buy">
                <option value="buy">Buy</option>
                <option value="sell">Sell</option>
              </Select>
            </Field>
            <Field label="Number of shares"><Input name="shares" type="number" step="any" min="0" required placeholder="e.g. 1.4567" /></Field>
            <Field label="Price per share (USD)"><Input name="pricePerShare" type="number" step="any" min="0" required /></Field>
            <Field label="Total amount" hint="Amount debited in your account currency, excl. fees (includes FX conversion)"><Input name="totalAmount" type="number" step="any" min="0" /></Field>
            <Field label="Account currency">
              <Select name="currency" defaultValue={cur}>
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
              </Select>
            </Field>
            <Field label="Fees"><Input name="fees" type="number" step="any" min="0" defaultValue={0} /></Field>
            <Field label="Strategy stage">
              <Select name="stageId" defaultValue={ps.nextStage?.id ?? ""}>
                <option value="">Not linked</option>
                {stages.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
              </Select>
            </Field>
            <Field label="Notes" className="sm:col-span-2"><Input name="notes" placeholder="Why did you buy? What would make you stop?" /></Field>
            <div className="sm:col-span-2"><Submit>Save transaction</Submit></div>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle sub="Reference for price-based stages">Reference price</CardTitle>
          {strategy.referencePrice ? (
            <>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="tabular font-display text-3xl">{fmtUsd(strategy.referencePrice)}</span>
                <Badge tone="champagne">Historical reference</Badge>
              </div>
              <p className="mt-1 text-xs text-muted">{fmtDateTime(strategy.referencePriceAt)} · {strategy.referenceNote}</p>
              <Table head={["Decline", "Review level", quote ? "Current vs level" : ""]} className="mt-3">
                {ps.referenceLevels.map((l) => (
                  <tr key={l.pct}>
                    <Td>-{l.pct}%</Td>
                    <Td className="tabular">{fmtUsd(l.price)}</Td>
                    <Td>{quote ? <Delta value={(quote.price / l.price - 1) * 100} /> : null}</Td>
                  </tr>
                ))}
              </Table>
              <p className="mt-2 text-[11px] text-faint">Calculations from the reference price. Not current prices and not predictions.</p>
            </>
          ) : (
            <EmptyState title="No reference price set" />
          )}
          <Disclosure summary="Set a new reference point" className="mt-4">
            <ActionForm action={resetReference} className="space-y-3">
              <div className="space-y-1.5 text-sm">
                <label className="flex items-center gap-2"><input type="radio" name="mode" value="live" defaultChecked={!!quote} disabled={!quote} /> Use latest retrieved price {quote ? `(${fmtUsd(quote.price)}, ${quote.freshness.label})` : "(unavailable)"}</label>
                <label className="flex items-center gap-2"><input type="radio" name="mode" value="manual" defaultChecked={!quote} /> Enter manually</label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Price (USD)"><Input name="price" type="number" step="0.01" min="0" /></Field>
                <Field label="Note"><Input name="note" placeholder="Why reset?" /></Field>
              </div>
              <Submit size="sm">Update reference</Submit>
            </ActionForm>
          </Disclosure>
        </Card>
      </div>

      <Card>
        <CardTitle sub={`${txs.length} transaction${txs.length === 1 ? "" : "s"}`}>Transactions</CardTitle>
        {txs.length ? (
          <Table head={["Date", "Type", "Shares", "Price", "Total", "Fees", "Stage", "Notes", ""]}>
            {txs.map((t) => (
              <tr key={t.id}>
                <Td>{fmtDate(t.tradeDate)}</Td>
                <Td><Badge tone={t.side === "buy" ? "up" : "rose"}>{t.side}</Badge></Td>
                <Td className="tabular">{fmtNum(t.shares, 6)}</Td>
                <Td className="tabular">{fmtUsd(t.pricePerShare)}</Td>
                <Td className="tabular">{fmtMoney(t.totalAmount, t.currency)}</Td>
                <Td className="tabular">{fmtMoney(t.fees, t.currency)}</Td>
                <Td className="text-xs text-muted">{stages.find((x) => x.id === t.stageId)?.name ?? "—"}</Td>
                <Td className="max-w-48 text-xs text-muted">{t.notes}</Td>
                <Td>
                  <form action={deleteTransaction}>
                    <input type="hidden" name="id" value={t.id} />
                    <Button size="sm" variant="ghost" type="submit" aria-label="Delete transaction">Delete</Button>
                  </form>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          <EmptyState title="No transactions yet">Record each purchase after you place it in Lightyear. Averages, returns and stage progress update automatically.</EmptyState>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardTitle sub="Prevents indefinite waiting, without forcing a purchase">Review discipline</CardTitle>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Last reviewed" value={strategy.lastReviewedAt ? fmtDate(strategy.lastReviewedAt) : "Never"} />
            <Stat label="Next review" value={fmtDate(ps.reviewDueAt)} sub={ps.reviewDue ? <span className="text-warn">due now</span> : `every ${ps.settings.reviewIntervalDays} days`} />
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-muted">
            <li>Review every 2-4 weeks and after each quarterly report.</li>
            <li>Reassess immediately if major new information emerges.</li>
            <li>If no correction comes, consider whether the planned time-based purchase still makes sense. A timer alone is never a reason to buy.</li>
          </ul>
          <form action={markReviewed} className="mt-4">
            <Button type="submit" size="sm" variant="primary">I reviewed my strategy today</Button>
          </form>
        </Card>

        <Card>
          <CardTitle sub="Notifies you; never trades">Price alerts</CardTitle>
          {alerts.length > 0 && (
            <ul className="mb-3 space-y-1.5 text-sm">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-line-soft px-3 py-1.5">
                  <span>
                    {a.kind === "price_below" ? "Below" : "Above"} {fmtUsd(a.threshold)}
                    {a.lastTriggeredAt && <span className="text-xs text-faint"> · last {fmtDate(a.lastTriggeredAt)}</span>}
                  </span>
                  <form action={deleteAlert}>
                    <input type="hidden" name="id" value={a.id} />
                    <Button size="sm" variant="ghost" type="submit">Remove</Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={addAlert} resetOnSuccess className="grid grid-cols-2 gap-2">
            <Select name="kind" defaultValue="price_below">
              <option value="price_below">Price falls below</option>
              <option value="price_above">Price rises above</option>
            </Select>
            <Input name="threshold" type="number" step="0.01" min="0" placeholder="USD" required />
            <Input name="note" placeholder="Note (optional)" className="col-span-2" />
            <div className="col-span-2"><Submit size="sm">Add alert</Submit></div>
          </ActionForm>
        </Card>

        <Card>
          <CardTitle>Plan settings</CardTitle>
          <ActionForm action={updateStrategy} className="grid grid-cols-2 gap-3">
            <input type="hidden" name="id" value={strategy.id} />
            <Field label="Name" className="col-span-2"><Input name="name" defaultValue={strategy.name} /></Field>
            <Field label="Total budget"><Input name="totalBudget" type="number" step="any" min="0" defaultValue={strategy.totalBudget} /></Field>
            <Field label="Currency">
              <Select name="currency" defaultValue={strategy.currency}>
                <option>EUR</option>
                <option>USD</option>
              </Select>
            </Field>
            <Field label="Minimum cash reserve"><Input name="minCashReserve" type="number" step="any" min="0" defaultValue={strategy.minCashReserve} /></Field>
            <Field label="Max NVIDIA allocation %"><Input name="maxAllocationPct" type="number" step="0.5" min="0" max="100" defaultValue={strategy.maxAllocationPct} /></Field>
            <Field label="Horizon (years)"><Input name="horizonYears" type="number" min="1" max="60" defaultValue={strategy.horizonYears} /></Field>
            <div className="col-span-2"><Submit size="sm">Save</Submit></div>
          </ActionForm>
        </Card>
      </div>
    </div>
  );
}
