import Link from "next/link";
import { Card, CardTitle, PageHeader, Badge, Notice, EmptyState, Disclosure } from "@/components/ui";
import { OutlookCard, OUTLOOK_META, THESIS_TONE, ACTION_LABELS } from "@/components/dashboard";
import { AnalystChat } from "@/components/analyst-chat";
import { assessmentHistory, getThread, latestOutlook, listThreads, thesisChangeLog } from "@/lib/ai/analyst";
import { aiStatus } from "@/lib/ai/provider";
import { getEvent } from "@/lib/services/news";
import { fmtDateTime, humanize } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "AI Analyst" };

export default async function AnalystPage({ searchParams }: { searchParams: Promise<{ thread?: string; event?: string }> }) {
  const sp = await searchParams;
  const threadId = sp.thread && /^[a-z0-9-]{8,64}$/i.test(sp.thread) ? sp.thread : null;
  const ai = aiStatus();
  const [outlook, history, changes, threads, messages, event] = await Promise.all([
    latestOutlook(),
    assessmentHistory(15),
    thesisChangeLog(10),
    listThreads(),
    threadId ? getThread(threadId) : Promise.resolve([]),
    sp.event ? getEvent(Number(sp.event)) : Promise.resolve(null),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="AI Analyst" sub="A skeptical, independent research analyst that knows your strategy. It challenges assumptions, separates business quality from stock valuation, and says when there is not enough evidence." />
      {!ai.configured && (
        <Notice tone="warn" title="AI is not configured">
          Set <code>{ai.missing}</code> (and optionally <code>AI_PROVIDER</code>) in your environment, then restart. See Settings for details.
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="space-y-4 xl:col-span-3">
          {event && (
            <Notice tone="lavender" title="Analysing a news development">
              {event.title} · <Link href={`/newsroom?event=${event.id}`} className="text-lavender">view in Newsroom</Link>
            </Notice>
          )}
          <AnalystChat key={threadId ?? "new"} threadId={threadId} initial={messages.map((m) => ({ ...m, createdAt: m.createdAt.toISOString() }))} eventId={event?.id} eventTitle={!threadId ? event?.title : undefined} enabled={ai.configured} disabledReason={`AI not configured (${ai.missing})`} />
        </div>

        <div className="space-y-6 xl:col-span-2">
          <Card accent="lavender">
            <CardTitle sub="Full latest assessment">Current outlook</CardTitle>
            <OutlookCard row={outlook} ai={ai} />
          </Card>

          <Card>
            <CardTitle sub="How the outlook has evolved and why">Assessment memory</CardTitle>
            {history.length ? (
              <ol className="space-y-3">
                {history.map((h) => {
                  const p = h.payload as { headline?: string; changesVsPrevious?: string; reasons?: string[]; counterarguments?: string[] };
                  return (
                    <li key={h.id} className="rounded-xl border border-line-soft bg-bg/30 p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-faint">{fmtDateTime(h.createdAt)}</span>
                        <Badge tone={OUTLOOK_META[h.outlook ?? "neutral"]?.tone}>{OUTLOOK_META[h.outlook ?? "neutral"]?.label}</Badge>
                        <Badge tone={THESIS_TONE[h.thesisStatus ?? ""] ?? "neutral"}>Thesis: {humanize(h.thesisStatus)}</Badge>
                        <Badge tone="muted">Risk: {humanize(h.riskLevel)}</Badge>
                      </div>
                      <p className="mt-1.5 text-sm text-ink-soft">{p.headline}</p>
                      <p className="mt-1 text-xs text-muted">Action: {ACTION_LABELS[h.strategyAction ?? ""] ?? "—"}</p>
                      <Disclosure summary="Evidence, counterarguments and changes" className="mt-1">
                        <p className="text-xs"><span className="text-lavender">Change vs previous: </span>{p.changesVsPrevious}</p>
                        <ul className="mt-1 list-disc pl-4 text-xs">{p.reasons?.map((r, i) => <li key={i}>{r}</li>)}</ul>
                        {p.counterarguments?.length ? <ul className="mt-1 list-disc pl-4 text-xs text-muted">{p.counterarguments.map((r, i) => <li key={i}>Counter: {r}</li>)}</ul> : null}
                        <p className="mt-1 text-[11px] text-faint">{h.sources.length} sources · {h.provider}:{h.model}</p>
                      </Disclosure>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <EmptyState title="No assessments stored yet" />
            )}
          </Card>

          {changes.length > 0 && (
            <Card>
              <CardTitle sub="Recorded whenever outlook or thesis status changes">Thesis change log</CardTitle>
              <ul className="space-y-2 text-sm">
                {changes.map((c) => (
                  <li key={c.id} className="border-l-2 border-lavender/40 pl-3">
                    <div className="text-xs text-faint">{fmtDateTime(c.createdAt)}</div>
                    <div className="text-ink-soft">{humanize(c.fromOutlook)} → {humanize(c.toOutlook)} · thesis {humanize(c.fromThesis)} → {humanize(c.toThesis)}</div>
                    <div className="text-xs text-muted">{c.reason}</div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <CardTitle right={<Link href="/analyst" className="text-xs text-lavender">New conversation</Link>}>Conversations</CardTitle>
            {threads.length ? (
              <ul className="space-y-1 text-sm">
                {threads.map((t) => (
                  <li key={t.threadId}>
                    <Link href={`/analyst?thread=${t.threadId}`} className={`block truncate rounded-lg px-2 py-1 hover:bg-surface-2 ${t.threadId === threadId ? "text-lavender" : "text-ink-soft"}`}>
                      {t.title}
                      <span className="ml-2 text-[11px] text-faint">{fmtDateTime(t.at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">No conversations yet.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
