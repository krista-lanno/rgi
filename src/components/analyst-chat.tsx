"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { askAnalystAction } from "@/app/actions";
import { Badge, Button, Disclosure, SourceLink, Textarea } from "./ui";
import type { SourceRef } from "@/lib/db/schema";

type Msg = { id: number | string; role: string; content: string; structured: Record<string, unknown> | null; createdAt: string | Date };

const QUICK = [
  "Should my next planned purchase proceed?",
  "Has anything changed my investment thesis in the last two weeks?",
  "Is the current decline market-driven or company-specific?",
  "Is NVIDIA still a strong business, and is the stock attractive at this valuation?",
  "Which warning signs from past crises are visible today?",
];

const ACTION: Record<string, string> = {
  continue_plan: "Continue with the existing plan",
  consider_next_purchase: "Consider the next planned purchase",
  wait_for_confirmation: "Wait for additional confirmation",
  delay_next_purchase: "Delay the next purchase",
  reassess_thesis: "Reassess the investment thesis",
};

function Answer({ s }: { s: Record<string, unknown> }) {
  const a = s as { kind: string; shortAnswer: string; strategyAction: string | null; whatChanged: string; meaningForNvidia: string; meaningForStrategy: string; monitorNext: string[]; counterarguments: string[]; uncertainty: string; body: string; confidence: string; sources: SourceRef[]; model?: string };
  const Section = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-faint">{n}. {title}</div>
      <div className="mt-1 text-sm leading-relaxed text-ink-soft">{children}</div>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {a.strategyAction && <Badge tone="lavender">{ACTION[a.strategyAction]}</Badge>}
        <Badge tone="muted">Confidence: {a.confidence}</Badge>
      </div>
      {a.kind === "decision" ? (
        <>
          <Section n={1} title="Short answer"><span className="font-display text-lg text-ink">{a.shortAnswer}</span></Section>
          <Section n={2} title="What has changed?">{a.whatChanged || "Nothing material in the available data."}</Section>
          <Section n={3} title="What does it mean for NVIDIA?">{a.meaningForNvidia}</Section>
          <Section n={4} title="What does it mean for my strategy?">{a.meaningForStrategy}</Section>
          <Section n={5} title="What should I monitor next?">
            <ul className="list-disc space-y-0.5 pl-4">{a.monitorNext.map((m, i) => <li key={i}>{m}</li>)}</ul>
          </Section>
          {a.counterarguments.length > 0 && (
            <div className="rounded-lg border border-rose/20 bg-rose/5 p-3 text-sm">
              <div className="text-[11px] uppercase tracking-wider text-rose">Counterarguments</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-soft">{a.counterarguments.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          )}
          <Section n={6} title="Sources and confidence">
            <p className="text-xs text-muted">{a.uncertainty}</p>
          </Section>
        </>
      ) : (
        <>
          <p className="font-display text-lg leading-snug text-ink">{a.shortAnswer}</p>
          <div className="whitespace-pre-line text-sm leading-relaxed text-ink-soft">{a.body}</div>
          {a.uncertainty && <p className="text-xs text-muted">{a.uncertainty}</p>}
        </>
      )}
      <Disclosure summary={`Sources (${a.sources?.length ?? 0})`}>
        {a.sources?.length ? (
          <ul className="space-y-1 text-xs">
            {a.sources.map((src) => (
              <li key={src.id}>
                <span className="text-faint">{src.id} </span>
                <SourceLink href={src.url}>{src.title}</SourceLink>
                <span className="text-faint">{src.publishedAt ? ` · ${new Date(src.publishedAt).toLocaleString("en-GB", { timeZone: "Europe/Tallinn", dateStyle: "medium", timeStyle: "short" })}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted">No sources cited.</p>
        )}
      </Disclosure>
      {a.model && <p className="text-[11px] text-faint">{a.model} · decision support, not financial advice</p>}
    </div>
  );
}

export function AnalystChat({ threadId: initialThread, initial, eventId, eventTitle, enabled, disabledReason }: { threadId: string | null; initial: Msg[]; eventId?: number; eventTitle?: string; enabled: boolean; disabledReason?: string }) {
  const router = useRouter();
  const [threadId, setThreadId] = useState(initialThread);
  const [messages, setMessages] = useState<Msg[]>(initial);
  const [text, setText] = useState(eventTitle ? `How does this development affect my investment thesis and next planned purchase: "${eventTitle}"?` : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (messages.length || pending) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);

  const send = (q: string) => {
    if (!q.trim() || pending) return;
    const tid = threadId ?? crypto.randomUUID();
    if (!threadId) setThreadId(tid);
    setError(null);
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: "user", content: q, structured: null, createdAt: new Date() }]);
    setText("");
    start(async () => {
      const r = await askAnalystAction(tid, q, eventId);
      if (!r.ok) {
        setError(r.message as string);
        return;
      }
      const msg = r.message as unknown as Msg;
      setMessages((m) => [...m, msg]);
      if (!initialThread) router.replace(`/analyst?thread=${tid}${eventId ? `&event=${eventId}` : ""}`, { scroll: false });
    });
  };

  return (
    <div className="flex flex-col">
      <div className="space-y-4">
        {messages.length === 0 && (
          <div className="rounded-xl border border-dashed border-line p-5">
            <p className="text-sm text-ink-soft">Ask about buying, waiting or reconsidering, a news development, valuation, or risks. The analyst only uses data stored in this app and cites it.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {QUICK.map((q) => (
                <button key={q} disabled={!enabled} onClick={() => send(q)} className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-left text-xs text-ink-soft hover:border-lavender/40 hover:text-ink disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={clsx("rounded-2xl p-4", m.role === "user" ? "ml-auto max-w-[85%] border border-lavender/25 bg-lavender/10 text-sm text-ink" : "border border-line bg-surface")}>
            {m.role === "user" ? m.content : m.structured ? <Answer s={m.structured} /> : <p className="whitespace-pre-line text-sm">{m.content}</p>}
          </div>
        ))}
        {pending && <div className="animate-pulse rounded-2xl border border-line bg-surface p-4 text-sm text-muted">Gathering data and analysing… this can take up to a minute.</div>}
        {error && <div className="rounded-xl border border-down/40 bg-down/5 p-3 text-sm text-down">{error}</div>}
        <div ref={endRef} />
      </div>
      <form
        className="sticky bottom-20 mt-4 rounded-2xl border border-line bg-surface/95 p-3 backdrop-blur lg:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <Textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
          placeholder={enabled ? "Ask the analyst… (Enter to send, Shift+Enter for a new line)" : disabledReason}
          disabled={!enabled || pending}
          maxLength={2000}
          aria-label="Question for the AI analyst"
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-faint">The analyst never executes trades. Any plan change needs your approval on the strategy page.</span>
          <Button type="submit" variant="primary" size="sm" disabled={!enabled || pending || !text.trim()}>Send</Button>
        </div>
      </form>
    </div>
  );
}
