import Link from "next/link";
import clsx from "clsx";
import type { ReactNode } from "react";
import { Badge, Disclosure, SourceLink, STATUS_TONE, type Tone } from "./ui";
import { ActionButton } from "./action-form";
import { generateOutlookAction } from "@/app/actions";
import { fmtAgo, fmtDateTime, humanize } from "@/lib/format";
import type { Outlook } from "@/lib/ai/schemas";
import type { SourceRef } from "@/lib/db/schema";
import { CATEGORY_LABELS, type Category } from "@/lib/calc/news";
import type { EventWithArticles } from "@/lib/services/news";

export const OUTLOOK_META: Record<string, { label: string; tone: Tone; desc: string }> = {
  positive: { label: "Positive", tone: "up", desc: "Fundamentals and outlook are improving." },
  cautiously_positive: { label: "Cautiously positive", tone: "lavender", desc: "Investment thesis remains intact, but risks exist." },
  neutral: { label: "Neutral", tone: "neutral", desc: "Insufficient evidence to change the current plan." },
  cautious: { label: "Cautious", tone: "warn", desc: "Important risks are increasing." },
  negative: { label: "Negative", tone: "down", desc: "Fundamental deterioration may invalidate the original thesis." },
};

export const ACTION_LABELS: Record<string, string> = {
  continue_plan: "Continue with the existing plan",
  consider_next_purchase: "Consider the next planned purchase",
  wait_for_confirmation: "Wait for additional confirmation",
  delay_next_purchase: "Delay the next purchase",
  reassess_thesis: "Reassess the investment thesis",
};

export const THESIS_TONE: Record<string, Tone> = { intact: "up", intact_with_risks: "lavender", weakening: "warn", at_risk: "down", insufficient_data: "muted" };
export const RISK_TONE: Record<string, Tone> = { low: "up", moderate: "lavender", elevated: "warn", high: "down" };

type AssessmentRow = { id: number; createdAt: Date; dataAsOf: Date | null; provider: string; model: string; payload: Record<string, unknown>; sources: SourceRef[] };

export function SourcesList({ sources }: { sources: SourceRef[] }) {
  if (!sources.length) return <p className="text-xs text-muted">No sources were cited.</p>;
  return (
    <ul className="space-y-1 text-xs">
      {sources.map((s) => (
        <li key={s.id} className="flex gap-2">
          <span className="shrink-0 text-faint">{s.id}</span>
          <span>
            <SourceLink href={s.url}>{s.title}</SourceLink>
            <span className="text-faint">
              {s.publisher ? ` · ${s.publisher}` : ""}
              {s.publishedAt ? ` · ${fmtDateTime(s.publishedAt)}` : ""}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function OutlookCard({ row, ai, compact = false }: { row: AssessmentRow | null; ai: { configured: boolean; provider: string; model: string; missing?: string }; compact?: boolean }) {
  if (!ai.configured && !row) {
    return (
      <div>
        <div className="flex items-center gap-2">
          <Badge tone="muted">Unavailable</Badge>
          <span className="text-sm text-muted">AI outlook is not configured</span>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">
          Set <code className="rounded bg-surface-3 px-1">{ai.missing}</code> in your environment to enable AI assessments. Everything else on this dashboard works without it, and no assessment is shown until a real one is generated from retrieved data.
        </p>
        <Link href="/settings" className="mt-3 inline-block text-sm text-lavender">Configure in Settings →</Link>
      </div>
    );
  }
  if (!row) {
    return (
      <div>
        <p className="text-sm text-ink-soft">No assessment yet. The analyst will review the stored price, fundamentals, news, risk indicators and your strategy, and cite its sources.</p>
        <div className="mt-3">
          <ActionButton action={generateOutlookAction} variant="primary" size="md" pendingLabel="Analysing… (up to a minute)">Generate first assessment</ActionButton>
        </div>
      </div>
    );
  }
  const o = row.payload as unknown as Outlook;
  const meta = OUTLOOK_META[o.outlook] ?? OUTLOOK_META.neutral;
  const ageH = (Date.now() - row.createdAt.getTime()) / 3_600_000;
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={meta.tone} className="px-3 py-1 text-xs">{meta.label}</Badge>
        <Badge tone={RISK_TONE[o.riskLevel] ?? "neutral"}>Risk: {humanize(o.riskLevel)}</Badge>
        <Badge tone={THESIS_TONE[o.thesisStatus] ?? "neutral"}>Thesis: {humanize(o.thesisStatus)}</Badge>
        <Badge tone="muted">Confidence: {o.confidence}</Badge>
        {ageH > 48 && <Badge tone="warn">Assessment is {Math.round(ageH / 24)} days old</Badge>}
      </div>
      <p className="mt-3 font-display text-xl leading-snug text-ink">{o.headline}</p>
      <p className="mt-1 text-xs text-faint">{meta.desc} An analytical classification, not a prediction.</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-line-soft bg-bg/40 p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Strategy</div>
          <div className="mt-1 text-sm text-ink">{ACTION_LABELS[o.strategyAction] ?? humanize(o.strategyAction)}</div>
          <div className="mt-1 text-xs text-muted">{o.strategyUnchanged ? "Balanced plan can stay as configured." : "The plan may need adjusting; any change needs your approval."}</div>
        </div>
        <div className="rounded-xl border border-line-soft bg-bg/40 p-3">
          <div className="text-[11px] uppercase tracking-wider text-faint">Next planned purchase</div>
          <div className="mt-1 text-sm text-ink-soft">{o.nextPurchase}</div>
        </div>
      </div>

      <div className="mt-4">
        <div className="text-[11px] uppercase tracking-wider text-faint">Why</div>
        <ul className="mt-1.5 space-y-1.5 text-sm text-ink-soft">
          {o.reasons.slice(0, 3).map((r, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-lavender">{i + 1}.</span>
              <span>{r}</span>
            </li>
          ))}
        </ul>
      </div>

      {!compact && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-faint">Is NVIDIA still a strong business?</div>
            <div className="mt-1 text-sm"><Badge tone={o.businessStrength.verdict === "strong" || o.businessStrength.verdict === "solid" ? "up" : o.businessStrength.verdict === "insufficient_data" ? "muted" : "warn"}>{humanize(o.businessStrength.verdict)}</Badge></div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{o.businessStrength.explanation}</p>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-faint">Is the stock attractive at this valuation?</div>
            <div className="mt-1 text-sm"><Badge tone={o.stockAttractiveness.verdict === "attractive" ? "up" : o.stockAttractiveness.verdict === "reasonable" ? "lavender" : o.stockAttractiveness.verdict === "insufficient_data" ? "muted" : "warn"}>{humanize(o.stockAttractiveness.verdict)}</Badge></div>
            <p className="mt-1 text-xs leading-relaxed text-muted">{o.stockAttractiveness.explanation}</p>
          </div>
        </div>
      )}

      <div className="mt-4 rounded-xl border border-champagne/20 bg-champagne/5 px-3 py-2 text-sm">
        <span className="text-[11px] uppercase tracking-wider text-champagne">Most important upcoming event</span>
        <div className="text-ink-soft">{o.upcomingEvent}</div>
      </div>

      <div className="mt-4 space-y-2">
        {o.counterarguments?.length > 0 && (
          <Disclosure summary="Counterarguments">
            <ul className="list-disc space-y-1 pl-4">{o.counterarguments.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </Disclosure>
        )}
        {o.dataLimitations?.length > 0 && (
          <Disclosure summary={`Data limitations (${o.dataLimitations.length})`}>
            <ul className="list-disc space-y-1 pl-4">{o.dataLimitations.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </Disclosure>
        )}
        <Disclosure summary={`Sources (${row.sources.length})`}>
          <SourcesList sources={row.sources} />
        </Disclosure>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3 text-[11px] text-faint">
        <span>
          Assessed {fmtDateTime(row.createdAt)} ({fmtAgo(row.createdAt)}) · {row.provider}:{row.model}
          {row.dataAsOf && ` · data as of ${fmtDateTime(row.dataAsOf)}`}
        </span>
        <span className="flex items-center gap-2">
          <Link href="/analyst" className="text-lavender">History & chat →</Link>
          {ai.configured && <ActionButton action={generateOutlookAction} pendingLabel="Analysing…">Re-assess</ActionButton>}
        </span>
      </div>
    </div>
  );
}

export function NewsItem({ ev, expanded = false }: { ev: EventWithArticles; expanded?: boolean }) {
  const top = ev.articles[0];
  const publishers = [...new Set(ev.articles.map((a) => a.publisher))];
  return (
    <article id={`event-${ev.id}`} className="rounded-xl border border-line-soft bg-bg/30 p-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={STATUS_TONE[ev.importance]}>{humanize(ev.importance)} importance</Badge>
        <Badge tone="neutral">{CATEGORY_LABELS[ev.category as Category] ?? ev.category}</Badge>
        <Badge tone={STATUS_TONE[ev.verification]}>{humanize(ev.verification)}</Badge>
        {ev.impact && <Badge tone={STATUS_TONE[ev.impact]}>Impact: {ev.impact}</Badge>}
        {ev.confidence && <Badge tone="muted">Confidence: {ev.confidence}</Badge>}
        {ev.hasPrimarySource && <Badge tone="champagne">Primary source</Badge>}
      </div>
      <h3 className="mt-2 text-[15px] font-medium leading-snug text-ink">
        {top ? <SourceLink href={top.url}>{ev.title}</SourceLink> : ev.title}
      </h3>
      <div className="mt-1 text-xs text-faint">
        {publishers.slice(0, 4).join(", ")}
        {publishers.length > 4 && ` +${publishers.length - 4}`} · {fmtDateTime(ev.lastPublishedAt)}
        {ev.articleCount > 1 && ` · ${ev.articleCount} articles grouped`}
      </div>
      {ev.aiSummary ? (
        <div className="mt-2 space-y-1.5 text-sm leading-relaxed">
          <p className="text-ink-soft">{ev.aiSummary}</p>
          {ev.whyItMatters && (
            <p className="text-muted">
              <span className="text-lavender">Why it matters: </span>
              {ev.whyItMatters}
            </p>
          )}
          <p className="text-[11px] text-faint">AI-generated summary ({ev.aiModel}) based on headlines/excerpts. Check the original source.</p>
        </div>
      ) : top?.originalSummary ? (
        <div className="mt-2">
          <p className="line-clamp-3 text-sm text-muted">{top.originalSummary}</p>
          <p className="mt-1 text-[11px] text-faint">Source excerpt (not AI-generated).{ev.aiError ? ` AI analysis failed: ${ev.aiError}` : " AI analysis pending or not configured."}</p>
        </div>
      ) : (
        <p className="mt-2 text-[11px] text-faint">No summary available.{ev.aiError ? ` AI analysis failed: ${ev.aiError}` : ""}</p>
      )}
      {expanded && (
        <div className="mt-3 space-y-2">
          {ev.details && (
            <Disclosure summary="Detailed analysis">
              <p className="whitespace-pre-line">{ev.details}</p>
            </Disclosure>
          )}
          {ev.articles.length > 0 && (
            <Disclosure summary={`All coverage (${ev.articles.length})`}>
              <ul className="space-y-1 text-xs">
                {ev.articles.map((a) => (
                  <li key={a.id}>
                    <SourceLink href={a.url}>{a.title}</SourceLink>
                    <span className="text-faint"> · {a.publisher} · published {fmtDateTime(a.publishedAt)} · retrieved {fmtDateTime(a.retrievedAt)}</span>
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
          <Link href={`/analyst?event=${ev.id}`} className="inline-flex text-xs text-lavender hover:text-ink">Ask the AI analyst about this in the context of my thesis →</Link>
        </div>
      )}
    </article>
  );
}

export function MetricTile({ label, value, sub, tone, children }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "up" | "down" | "warn"; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line-soft bg-bg/30 p-3">
      <div className="text-[11px] uppercase tracking-wider text-faint">{label}</div>
      <div className={clsx("tabular mt-1 text-lg", tone === "up" ? "text-up" : tone === "down" ? "text-down" : tone === "warn" ? "text-warn" : "text-ink")}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
      {children}
    </div>
  );
}
