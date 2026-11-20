import { asc, desc, eq } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { getLLM } from "./provider";
import { ANALYST_SYSTEM } from "./prompts";
import { ChatSchema, OutlookSchema, type ChatAnswer, type Outlook } from "./schemas";
import { buildContext, filterSources } from "./context";
import { notify } from "../services/notifications";

const OUTLOOK_RANK: Record<string, number> = { negative: 0, cautious: 1, neutral: 2, cautiously_positive: 3, positive: 4 };

export async function generateOutlook(trigger: "manual" | "cron" = "manual") {
  const llm = getLLM();
  const { context, sources, dataAsOf, previousId, previous } = await buildContext();
  const out: Outlook = await llm.generate({
    system: ANALYST_SYSTEM,
    prompt: `Produce the current investment outlook assessment for NVIDIA for this investor.
Compare with previousAssessment (if any) and explain what changed and why.
Remember: keep "is it a strong business" separate from "is the stock attractive at this valuation".

CONTEXT (the only information you may use):
${JSON.stringify(context)}`,
    schema: OutlookSchema,
    schemaName: "investment_outlook",
    schemaDescription: "Structured NVIDIA investment outlook assessment",
    maxTokens: 4000,
  });
  const { refs, dropped } = filterSources(out.sourceIds, sources);
  if (dropped) out.dataLimitations.push(`${dropped} citation(s) referenced sources not in the context and were removed.`);
  const db = await getDb();
  const [row] = await db
    .insert(s.aiAssessments)
    .values({
      kind: "outlook",
      outlook: out.outlook,
      riskLevel: out.riskLevel,
      thesisStatus: out.thesisStatus,
      strategyAction: out.strategyAction,
      confidence: out.confidence,
      summary: out.headline,
      payload: { ...out, trigger },
      sources: refs,
      dataAsOf,
      provider: llm.name,
      model: llm.model,
      previousAssessmentId: previousId,
    })
    .returning();
  if (previous && (previous.outlook !== out.outlook || previous.thesisStatus !== out.thesisStatus)) {
    await db.insert(s.thesisChanges).values({ assessmentId: row.id, previousAssessmentId: previous.id, fromOutlook: previous.outlook, toOutlook: out.outlook, fromThesis: previous.thesisStatus, toThesis: out.thesisStatus, reason: out.changesVsPrevious });
    const worse = (OUTLOOK_RANK[out.outlook] ?? 2) < (OUTLOOK_RANK[previous.outlook ?? "neutral"] ?? 2);
    await notify({
      type: "thesis",
      importance: worse || out.thesisStatus === "at_risk" || out.thesisStatus === "weakening" ? "high" : "medium",
      title: `AI outlook changed: ${label(previous.outlook)} → ${label(out.outlook)}`,
      body: out.changesVsPrevious,
      link: "/analyst",
      dedupeKey: `thesis-${row.id}`,
    });
  }
  return row;
}

const label = (x: string | null) => (x ?? "none").replace(/_/g, " ");

export async function askAnalyst(threadId: string, question: string, focusEventId?: number) {
  const llm = getLLM();
  const db = await getDb();
  const history = (await db.select().from(s.chatMessages).where(eq(s.chatMessages.threadId, threadId)).orderBy(desc(s.chatMessages.createdAt)).limit(8)).reverse();
  await db.insert(s.chatMessages).values({ threadId, role: "user", content: question });
  const { context, sources, dataAsOf } = await buildContext({ focusEventId });
  const answer: ChatAnswer = await llm.generate({
    system: ANALYST_SYSTEM,
    history: history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    prompt: `Investor question: ${question}

If this is a buy / wait / reconsider question, use kind "decision" and fill every section (short answer, what changed, meaning for NVIDIA, meaning for my strategy, what to monitor, counterarguments, uncertainty). Otherwise use kind "general" and answer in "body".${focusEventId ? "\nThe question concerns focusEvent in the context: analyse it in the context of the investment thesis." : ""}

CONTEXT (the only information you may use):
${JSON.stringify(context)}`,
    schema: ChatSchema,
    schemaName: "analyst_answer",
    schemaDescription: "Structured answer from the investment research analyst",
    maxTokens: 3500,
  });
  const { refs, dropped } = filterSources(answer.sourceIds, sources);
  if (dropped) answer.uncertainty = `${answer.uncertainty} (${dropped} unverifiable citation(s) removed.)`.trim();
  let assessmentId: number | null = null;
  if (answer.kind === "decision") {
    const [a] = await db.insert(s.aiAssessments).values({ kind: "chat", strategyAction: answer.strategyAction, confidence: answer.confidence, summary: `${question} → ${answer.shortAnswer}`, payload: { question, ...answer }, sources: refs, dataAsOf, provider: llm.name, model: llm.model }).returning();
    assessmentId = a.id;
  }
  const text = answer.kind === "decision" ? `${answer.shortAnswer}\n\n${answer.meaningForStrategy}` : `${answer.shortAnswer}\n\n${answer.body}`;
  const [msg] = await db.insert(s.chatMessages).values({ threadId, role: "assistant", content: text, structured: { ...answer, sources: refs, model: `${llm.name}:${llm.model}` }, assessmentId }).returning();
  return msg;
}

export async function getThread(threadId: string) {
  const db = await getDb();
  return db.select().from(s.chatMessages).where(eq(s.chatMessages.threadId, threadId)).orderBy(asc(s.chatMessages.createdAt));
}

export async function listThreads() {
  const db = await getDb();
  const rows = await db.select().from(s.chatMessages).where(eq(s.chatMessages.role, "user")).orderBy(desc(s.chatMessages.createdAt)).limit(200);
  const seen = new Map<string, { threadId: string; title: string; at: Date }>();
  for (const r of rows) if (!seen.has(r.threadId)) seen.set(r.threadId, { threadId: r.threadId, title: r.content.slice(0, 80), at: r.createdAt });
  return [...seen.values()].slice(0, 20);
}

export async function latestOutlook() {
  const db = await getDb();
  const [row] = await db.select().from(s.aiAssessments).where(eq(s.aiAssessments.kind, "outlook")).orderBy(desc(s.aiAssessments.createdAt)).limit(1);
  return row ?? null;
}

export async function assessmentHistory(limit = 20) {
  const db = await getDb();
  return db.select().from(s.aiAssessments).where(eq(s.aiAssessments.kind, "outlook")).orderBy(desc(s.aiAssessments.createdAt)).limit(limit);
}

export async function thesisChangeLog(limit = 20) {
  const db = await getDb();
  return db.select().from(s.thesisChanges).orderBy(desc(s.thesisChanges.createdAt)).limit(limit);
}
