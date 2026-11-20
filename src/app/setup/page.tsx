import { Card, CardTitle, Field, Input, Select, PageHeader, Notice } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { completeSetup } from "../actions";
import { getSettings } from "@/lib/services/strategy";
import { getQuote } from "@/lib/services/market";
import { INITIAL_REFERENCE, DEFAULT_STAGES } from "@/lib/db/seed-data";
import { fmtUsd, fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup" };

export default async function SetupPage() {
  const [settings, quote] = await Promise.all([getSettings(), getQuote("NVDA")]);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Set up your plan" sub="A few choices to configure the balanced gradual accumulation strategy. You can change everything later." />
      {settings.onboardedAt && <Notice tone="warn" title="You already have a plan">Completing setup again creates a new active strategy. Existing transactions are kept.</Notice>}
      <ActionForm action={completeSetup} className="mt-4 space-y-5">
        <Card>
          <CardTitle sub="How much you intend to put into NVIDIA in total, built up gradually">1. Investment budget</CardTitle>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Total NVIDIA budget (EUR)">
              <Input name="totalBudget" type="number" step="any" min="1" defaultValue={1000} required />
            </Field>
            <Field label="Monthly capacity from (EUR)">
              <Input name="monthlyMin" type="number" step="any" min="0" defaultValue={settings.monthlyCapacityMin} />
            </Field>
            <Field label="Monthly capacity to (EUR)">
              <Input name="monthlyMax" type="number" step="any" min="0" defaultValue={settings.monthlyCapacityMax} />
            </Field>
          </div>
        </Card>
        <Card>
          <CardTitle>2. Investment horizon</CardTitle>
          <Field label="Years" hint="A 20-30 year horizon means short-term price moves matter much less than whether the business stays strong.">
            <Input name="horizonYears" type="number" min="1" max="60" defaultValue={settings.horizonYears} required />
          </Field>
        </Card>
        <Card>
          <CardTitle sub="Stages scale with your budget">3. Strategy</CardTitle>
          <Field label="Strategy type">
            <Select name="strategyKind" defaultValue="balanced">
              <option value="balanced">Balanced gradual accumulation (recommended starting point)</option>
              <option value="custom">Custom (start from the balanced stages and edit them)</option>
            </Select>
          </Field>
          <ul className="mt-4 space-y-1.5 text-sm text-ink-soft">
            {DEFAULT_STAGES.map((s, i) => (
              <li key={s.name} className="flex gap-2">
                <span className="text-lavender">{i + 1}.</span>
                <span>
                  <span className="text-ink">{s.name}</span> · {s.plannedAmount / 10}% of budget · <span className="text-muted">{s.purpose}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardTitle sub="Price-based stages are measured as declines from this reference. It is never treated as a live price.">4. Reference price</CardTitle>
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="radio" name="referenceMode" value="brief" defaultChecked className="mt-1" />
              <span>Historical reference from the initial brief: <span className="text-ink">{fmtUsd(INITIAL_REFERENCE.price)}</span> on {fmtDateTime(INITIAL_REFERENCE.at)}</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="referenceMode" value="live" disabled={!quote} className="mt-1" />
              <span>
                Latest retrieved price{quote ? `: ${fmtUsd(quote.price)} (${quote.freshness.label}, ${fmtDateTime(quote.asOf)})` : " (unavailable: configure market data first)"}
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="referenceMode" value="manual" className="mt-1" />
              <span className="flex flex-wrap items-center gap-2">
                Enter manually: <Input name="referencePrice" type="number" step="0.01" min="0" placeholder="USD" className="w-32" />
              </span>
            </label>
          </div>
        </Card>
        <Submit>Create my plan</Submit>
      </ActionForm>
    </div>
  );
}
