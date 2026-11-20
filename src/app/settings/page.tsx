import { Card, CardTitle, PageHeader, Badge, Field, Input, Select, Table, Td, Notice, Button, SourceLink, Disclosure } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { getSettings } from "@/lib/services/strategy";
import { listSources } from "@/lib/services/sources";
import { recentJobs } from "@/lib/services/jobs";
import { JOB_LABELS, type JobName } from "@/lib/services/refresh";
import { aiStatus, dailyLimit, usageToday } from "@/lib/ai/provider";
import { emailConfigured } from "@/lib/services/notifications";
import { dbDriver } from "@/lib/db/client";
import { authEnabled } from "@/lib/auth";
import { fmtAgo, fmtDateTime, humanize } from "@/lib/format";
import { addFeed, deleteFeed, importPriceCsv, logout, runJobAction, toggleSource, updateSettings } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings" };

const INTEGRATIONS = [
  { key: "twelvedata", name: "Twelve Data", env: "TWELVE_DATA_API_KEY", data: "NVDA & SOXX quotes, daily/weekly/intraday history, peer quotes", free: "800 credits/day, 8/minute (throttled automatically)", docs: "https://twelvedata.com/pricing" },
  { key: "finnhub", name: "Finnhub", env: "FINNHUB_API_KEY", data: "Quote fallback, US market status, company news", free: "60 calls/minute; no candles on free tier", docs: "https://finnhub.io/pricing" },
  { key: "fred", name: "FRED", env: "FRED_API_KEY", data: "10Y/2Y yields, VIX, Nasdaq, S&P 500, EUR/USD", free: "Free key; daily data with ~1 day lag", docs: "https://fred.stlouisfed.org/docs/api/api_key.html" },
  { key: "sec_companyfacts", name: "SEC EDGAR", env: "SEC_USER_AGENT", data: "Official financial statements, filings, earnings releases", free: "No key; max 10 requests/second; User-Agent with e-mail required", docs: "https://www.sec.gov/search-filings/edgar-application-programming-interfaces" },
];

export default async function SettingsPage() {
  const [settings, sources, jobs, usage] = await Promise.all([getSettings(), listSources(), recentJobs(25), usageToday()]);
  const used = (purpose: string) => usage.filter((u) => u.purpose === purpose).reduce((a, u) => a + u.requests, 0);
  const lim = (purpose: "analysis" | "news") => dailyLimit(purpose) ?? "no limit";
  const ai = aiStatus();
  const env = (k: string) => !!process.env[k] && (k !== "SEC_USER_AGENT" || /@/.test(process.env[k] ?? ""));
  const srcByKey = new Map(sources.map((s) => [s.key, s]));
  const etfRows = [...settings.etfHoldings, ...(settings.etfHoldings.some((h) => h.ticker === "VWCE") ? [] : [{ ticker: "VWCE", valueEur: 0, nvdaWeightPct: 0, weightSource: "" }]), { ticker: "", valueEur: 0, nvdaWeightPct: 0, weightSource: "" }];

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" sub="Your profile, portfolio context, data sources, API keys and scheduled updates." />

      {!authEnabled() && <Notice tone="warn" title="No password set">The app is open to anyone who can reach it. Fine on your own computer; set APP_PASSWORD and SESSION_SECRET before hosting it anywhere.</Notice>}

      <Card>
        <CardTitle sub="Keys live in environment variables on the server (.env.local or your host's settings) and are never sent to the browser">Integrations</CardTitle>
        <Table head={["Provider", "Provides", "Configured", "Last success", "Last error", "Free tier"]}>
          {INTEGRATIONS.map((i) => {
            const src = srcByKey.get(i.key);
            const failing = src?.lastErrorAt && (!src.lastSuccessAt || src.lastErrorAt > src.lastSuccessAt);
            return (
              <tr key={i.key}>
                <Td><SourceLink href={i.docs}>{i.name}</SourceLink><div className="text-[11px] text-faint">{i.env}</div></Td>
                <Td className="text-xs text-muted">{i.data}</Td>
                <Td>{env(i.env) ? <Badge tone="up">Yes</Badge> : <Badge tone="muted">No</Badge>}</Td>
                <Td className="text-xs">{src?.lastSuccessAt ? fmtAgo(src.lastSuccessAt) : "—"}</Td>
                <Td className="max-w-64 text-xs">{failing ? <span className="text-down">{src!.lastError}</span> : <span className="text-faint">—</span>}</Td>
                <Td className="text-xs text-faint">{i.free}</Td>
              </tr>
            );
          })}
          <tr>
            <Td>AI ({ai.provider})<div className="text-[11px] text-faint">AI_PROVIDER, {ai.provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY"}</div></Td>
            <Td className="text-xs text-muted">Outlook & chat: {ai.model} · news: {ai.newsModel}</Td>
            <Td>{ai.configured ? <Badge tone="up">Yes</Badge> : <Badge tone="muted">No</Badge>}</Td>
            <Td colSpan={3} className="text-xs text-faint">Requests today (Pacific day): analysis {used("analysis")}/{lim("analysis")}, news {used("news")}/{lim("news")}. Set AI_DAILY_LIMIT / AI_NEWS_DAILY_LIMIT to stay inside free quotas.</Td>
          </tr>
          <tr>
            <Td>E-mail (Resend)<div className="text-[11px] text-faint">RESEND_API_KEY, NOTIFY_EMAIL_TO/FROM</div></Td>
            <Td className="text-xs text-muted">Optional notification e-mails</Td>
            <Td>{emailConfigured() ? <Badge tone="up">Yes</Badge> : <Badge tone="muted">No</Badge>}</Td>
            <Td colSpan={3} className="text-xs text-faint">Free tier ~100 e-mails/day; needs a verified sender domain.</Td>
          </tr>
          <tr>
            <Td>Scheduler<div className="text-[11px] text-faint">CRON_SECRET</div></Td>
            <Td className="text-xs text-muted">Protects /api/cron/refresh</Td>
            <Td>{env("CRON_SECRET") ? <Badge tone="up">Yes</Badge> : <Badge tone="muted">No</Badge>}</Td>
            <Td colSpan={3} className="text-xs text-faint">Database: {dbDriver() === "pg" ? "PostgreSQL (DATABASE_URL)" : "embedded PGlite (./.data)"} · Password gate: {authEnabled() ? "on" : "off"}</Td>
          </tr>
        </Table>
        <p className="mt-3 text-xs text-muted">Full setup instructions, endpoints and fallbacks: README.md and docs/INTEGRATIONS.md in the repository. After changing environment variables, restart the app.</p>
      </Card>

      <Card>
        <div id="portfolio" className="scroll-mt-24" />
        <CardTitle sub="Used for exposure and concentration warnings. Lightyear is not connected: update values occasionally.">Investor profile & portfolio context</CardTitle>
        <ActionForm action={updateSettings} className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Location"><Input name="location" defaultValue={settings.location} /></Field>
            <Field label="Platform"><Input name="platform" defaultValue={settings.platform} /></Field>
            <Field label="Horizon (years)"><Input name="horizonYears" type="number" min="1" max="60" defaultValue={settings.horizonYears} /></Field>
            <Field label="Tolerable drawdown %"><Input name="maxDrawdownTolerancePct" type="number" min="0" max="100" defaultValue={settings.maxDrawdownTolerancePct} /></Field>
            <Field label="Monthly from (EUR)"><Input name="monthlyCapacityMin" type="number" min="0" defaultValue={settings.monthlyCapacityMin} /></Field>
            <Field label="Monthly to (EUR)"><Input name="monthlyCapacityMax" type="number" min="0" defaultValue={settings.monthlyCapacityMax} /></Field>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-ink-soft">ETF holdings (indirect NVIDIA exposure)</div>
            <div className="space-y-2">
              {etfRows.map((h, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-4">
                  <Input name="etfTicker" defaultValue={h.ticker} placeholder="Ticker, e.g. VWCE" aria-label="ETF ticker" />
                  <Input name="etfValue" type="number" step="any" min="0" defaultValue={h.valueEur || ""} placeholder="Value in EUR" aria-label="ETF value in EUR" />
                  <Input name="etfWeight" type="number" step="any" min="0" max="100" defaultValue={h.nvdaWeightPct || ""} placeholder="NVIDIA weight %" aria-label="NVIDIA weight percent" />
                  <Input name="etfWeightSource" defaultValue={h.weightSource ?? ""} placeholder="Weight source & date" aria-label="Weight source" />
                </div>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-faint">Look up NVIDIA&apos;s current weight in each ETF on the issuer&apos;s holdings page (for VWCE: Vanguard&apos;s fund page, Holdings tab). The app does not guess this value. Leave a ticker empty to remove a row.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Other stocks (EUR)" hint="Individual stocks excl. NVIDIA"><Input name="otherHoldingsValueEur" type="number" step="any" min="0" defaultValue={settings.otherHoldingsValueEur} /></Field>
            <Field label="Cash outside plan (EUR)" hint="Not counted in %"><Input name="cashOutsidePlanEur" type="number" step="any" min="0" defaultValue={settings.cashOutsidePlanEur} /></Field>
            <Field label="Direct target min %"><Input name="targetAllocationMinPct" type="number" step="0.5" min="0" defaultValue={settings.targetAllocationMinPct} /></Field>
            <Field label="Direct target max %"><Input name="targetAllocationMaxPct" type="number" step="0.5" min="0" defaultValue={settings.targetAllocationMaxPct} /></Field>
            <Field label="Concentration warning %"><Input name="concentrationWarningPct" type="number" step="0.5" min="0" defaultValue={settings.concentrationWarningPct} /></Field>
            <Field label="Review every (days)"><Input name="reviewIntervalDays" type="number" min="1" max="365" defaultValue={settings.reviewIntervalDays} /></Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Notify me about" hint="Minimum importance for e-mail; all notifications appear in-app">
              <Select name="notifyMinImportance" defaultValue={settings.notifyMinImportance}>
                <option value="high">High importance only</option>
                <option value="medium">Medium and high</option>
                <option value="low">Everything</option>
              </Select>
            </Field>
            <label className="mt-6 flex items-center gap-2 text-sm text-ink-soft">
              <input type="checkbox" name="emailNotifications" defaultChecked={settings.emailNotifications} disabled={!emailConfigured()} />
              Send e-mail notifications {!emailConfigured() && <span className="text-xs text-faint">(configure Resend first)</span>}
            </label>
          </div>
          <Submit>Save settings</Submit>
        </ActionForm>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle sub="Run any update now. The scheduler runs what is due every ~15 minutes.">Data updates</CardTitle>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(JOB_LABELS) as JobName[]).map((j) => (
              <ActionForm key={j} action={runJobAction}>
                <input type="hidden" name="job" value={j} />
                <Submit size="sm" variant="secondary">{JOB_LABELS[j]}</Submit>
              </ActionForm>
            ))}
          </div>
          <Table head={["Job", "When", "Status", "Items", "Message"]} className="mt-4">
            {jobs.map((j) => (
              <tr key={j.id}>
                <Td className="text-xs">{JOB_LABELS[j.job as JobName] ?? j.job}<div className="text-[10px] text-faint">{j.trigger}</div></Td>
                <Td className="whitespace-nowrap text-xs text-muted">{fmtDateTime(j.startedAt)}</Td>
                <Td><Badge tone={j.status === "success" ? "up" : j.status === "partial" ? "warn" : j.status === "running" ? "lavender" : "down"}>{j.status}</Badge></Td>
                <Td className="tabular text-xs">{j.itemsProcessed}</Td>
                <Td className="max-w-72 text-xs text-muted">{j.message?.slice(0, 240)}</Td>
              </tr>
            ))}
          </Table>
          {!jobs.length && <p className="mt-2 text-xs text-muted">No updates have run yet.</p>}
        </Card>

        <Card>
          <CardTitle sub="Real historical data without an API key">Import price history (CSV)</CardTitle>
          <ActionForm action={importPriceCsv} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Symbol">
                <Select name="symbol" defaultValue="NVDA">
                  <option>NVDA</option>
                  <option>SOXX</option>
                </Select>
              </Field>
              <Field label="CSV file" className="sm:col-span-2"><Input name="file" type="file" accept=".csv,text/csv" required /></Field>
            </div>
            <Submit size="sm">Import</Submit>
          </ActionForm>
          <p className="mt-2 text-xs text-muted">Download daily history from Nasdaq.com (NVDA → Historical quotes → Download) or another source with Date and Close columns. Use split-adjusted prices. Imported rows are labelled &quot;csv_import&quot; and later API data overwrites the same dates.</p>
          {authEnabled() && (
            <form action={logout} className="mt-6 border-t border-line-soft pt-4">
              <Button type="submit" size="sm" variant="ghost">Sign out</Button>
            </form>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle sub="Primary sources are preferred; aggregators are used for coverage and their original publisher is shown">News & filing sources</CardTitle>
        <Table head={["Source", "Type", "Reliability", "Status", "Last success", "Last error", ""]}>
          {sources.filter((s) => s.kind === "news" || s.kind === "filings").map((s) => (
            <tr key={s.id}>
              <Td><SourceLink href={s.url}>{s.name}</SourceLink></Td>
              <Td className="text-xs">{s.kind}</Td>
              <Td><Badge tone={s.reliability === "primary" ? "champagne" : s.reliability === "reputable" ? "lavender" : "neutral"}>{s.reliability}</Badge></Td>
              <Td>{s.enabled ? <Badge tone="up">On</Badge> : <Badge tone="muted">Off</Badge>}</Td>
              <Td className="text-xs">{s.lastSuccessAt ? fmtAgo(s.lastSuccessAt) : "—"}</Td>
              <Td className="max-w-56 text-xs text-down">{s.lastErrorAt && (!s.lastSuccessAt || s.lastErrorAt > s.lastSuccessAt) ? s.lastError : ""}</Td>
              <Td>
                <div className="flex gap-1">
                  <form action={toggleSource}>
                    <input type="hidden" name="id" value={s.id} />
                    <Button size="sm" variant="ghost" type="submit">{s.enabled ? "Disable" : "Enable"}</Button>
                  </form>
                  {s.isCustom && (
                    <form action={deleteFeed}>
                      <input type="hidden" name="id" value={s.id} />
                      <Button size="sm" variant="ghost" type="submit">Remove</Button>
                    </form>
                  )}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
        <Disclosure summary="Add an RSS/Atom feed" className="mt-4">
          <ActionForm action={addFeed} resetOnSuccess className="grid gap-2 sm:grid-cols-4">
            <Input name="name" placeholder="Name" required />
            <Input name="url" type="url" placeholder="https://…" required className="sm:col-span-2" />
            <Select name="reliability" defaultValue="reputable">
              <option value="primary">Primary (official)</option>
              <option value="reputable">Reputable publication</option>
              <option value="aggregator">Aggregator</option>
              <option value="other">Other</option>
            </Select>
            <div><Submit size="sm">Add feed</Submit></div>
          </ActionForm>
          <p className="mt-2 text-[11px] text-faint">Avoid social media and anonymous blogs as sources. Respect each publisher&apos;s terms; this is for personal research.</p>
        </Disclosure>
      </Card>
      <p className="text-center text-[11px] text-faint">Sources marked {humanize("aggregator")} (Google News, Finnhub) link to the original publisher&apos;s article.</p>
    </div>
  );
}
