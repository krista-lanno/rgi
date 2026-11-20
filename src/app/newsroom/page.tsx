import { Card, PageHeader, Select, Button, EmptyState, Badge, LinkButton } from "@/components/ui";
import { NewsItem } from "@/components/dashboard";
import { ActionForm, Submit } from "@/components/action-form";
import { listEvents, newsPublishers, getEvent } from "@/lib/services/news";
import { lastJob } from "@/lib/services/jobs";
import { aiStatus } from "@/lib/ai/provider";
import { CATEGORY_LABELS, PRIORITY_LABELS } from "@/lib/calc/news";
import { fmtAgo, fmtDateTime } from "@/lib/format";
import { runJobAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Newsroom" };

type SP = { category?: string; importance?: string; impact?: string; source?: string; days?: string; verification?: string; hidden?: string; event?: string };

export default async function NewsroomPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const filters = { category: sp.category || undefined, importance: sp.importance || undefined, impact: sp.impact || undefined, source: sp.source || undefined, verification: sp.verification || undefined, days: Number(sp.days) || 7, showHidden: sp.hidden === "1" };
  const [events, publishers, job, focus] = await Promise.all([listEvents(filters, 80), newsPublishers(), lastJob("news"), sp.event ? getEvent(Number(sp.event)) : null]);
  const ai = aiStatus();
  const active = Object.entries(sp).filter(([k, v]) => v && k !== "event").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Newsroom"
        sub="A short list of the developments that matter, grouped by event and ranked by importance. Primary sources first; duplicates and clickbait filtered."
        right={
          <ActionForm action={runJobAction} className="flex items-center gap-2">
            <input type="hidden" name="job" value="news" />
            <span className="text-xs text-faint">Updated {fmtAgo(job?.finishedAt ?? job?.startedAt)}</span>
            <Submit size="sm" variant="secondary">Fetch news now</Submit>
          </ActionForm>
        }
      />

      {!ai.configured && <p className="text-xs text-warn">AI summaries are off ({ai.missing} not set). Events are still collected, de-duplicated and ranked by rules; summaries show source excerpts.</p>}

      {focus && (
        <Card accent="lavender">
          <div className="mb-2 flex items-center justify-between">
            <Badge tone="lavender">Selected event</Badge>
            <LinkButton href="/newsroom" size="sm" variant="ghost">Close</LinkButton>
          </div>
          <NewsItem ev={focus} expanded />
        </Card>
      )}

      <Card>
        <form method="get" className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-8">
          <Select name="category" defaultValue={sp.category ?? ""} aria-label="Category">
            <option value="">All categories</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select name="importance" defaultValue={sp.importance ?? ""} aria-label="Importance">
            <option value="">Any importance</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </Select>
          <Select name="impact" defaultValue={sp.impact ?? ""} aria-label="Sentiment">
            <option value="">Any sentiment</option>
            <option value="positive">Positive</option>
            <option value="neutral">Neutral</option>
            <option value="negative">Negative</option>
          </Select>
          <Select name="verification" defaultValue={sp.verification ?? ""} aria-label="Verification">
            <option value="">Confirmed + unconfirmed</option>
            <option value="confirmed">Confirmed only</option>
            <option value="unconfirmed">Unconfirmed only</option>
          </Select>
          <Select name="source" defaultValue={sp.source ?? ""} aria-label="Source">
            <option value="">All sources</option>
            {publishers.map((p) => <option key={p} value={p}>{p}</option>)}
          </Select>
          <Select name="days" defaultValue={String(filters.days)} aria-label="Date range">
            <option value="1">Last 24 hours</option>
            <option value="3">Last 3 days</option>
            <option value="7">Last 7 days</option>
            <option value="14">Last 14 days</option>
            <option value="30">Last 30 days</option>
          </Select>
          <Select name="hidden" defaultValue={sp.hidden ?? ""} aria-label="Filtered items">
            <option value="">Hide clickbait</option>
            <option value="1">Show filtered items</option>
          </Select>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" className="flex-1">Filter</Button>
            {active > 0 && <LinkButton href="/newsroom" variant="ghost">Clear</LinkButton>}
          </div>
        </form>
      </Card>

      {events.length ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {events.map((e) => <NewsItem key={e.id} ev={e} expanded />)}
        </div>
      ) : (
        <EmptyState title={active ? "No events match these filters" : "No news yet"}>
          {active ? "Try widening the date range or clearing filters." : `Last fetch: ${job ? `${job.status} at ${fmtDateTime(job.startedAt)}${job.message ? ` (${job.message.slice(0, 300)})` : ""}` : "never"}. Check data sources in Settings.`}
        </EmptyState>
      )}

      <details className="text-xs text-muted">
        <summary className="cursor-pointer text-lavender">How ranking works</summary>
        <ol className="mt-2 list-decimal space-y-0.5 pl-5">
          {Object.values(PRIORITY_LABELS).map((l) => <li key={l}>{l}</li>)}
        </ol>
        <p className="mt-2">Primary sources (SEC filings, NVIDIA releases) and multiple reputable outlets raise importance. Articles about the same story within 72 hours are grouped. Headlines that look like clickbait or minor price-move stories are hidden by default. When AI is configured it re-assesses importance, sentiment and verification from the headlines and excerpts.</p>
      </details>
    </div>
  );
}
