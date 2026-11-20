import { and, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { getDb, schema as s } from "../db/client";
import { fetchFeed } from "../providers/rss";
import { fhCompanyNews, finnhubConfigured } from "../providers/finnhub";
import { secRecentFilings, NVDA_CIK } from "../providers/sec";
import { canonicalUrl, classify, findMatchingEvent, importanceScore, isReputable, normalizeTitle, titleTokens, type Category } from "../calc/news";
import { markSource } from "./sources";
import { errMsg } from "../providers/http";
import { notify } from "./notifications";
import { aiStatus, getLLM } from "../ai/provider";
import { NewsEnrichSchema } from "../ai/schemas";
import { NEWS_SYSTEM } from "../ai/prompts";
import type { JobResult } from "./jobs";

type RawItem = { title: string; url: string; publisher: string; publishedAt: Date; summary: string | null; sourceKey: string; isPrimary: boolean };

const MAX_AGE_DAYS = 10;

const FORM_LABELS: Record<string, string> = {
  "10-Q": "Quarterly report (10-Q)",
  "10-K": "Annual report (10-K)",
  "4": "Insider transaction report (Form 4)",
  "144": "Notice of proposed insider sale (Form 144)",
  "DEF 14A": "Proxy statement (DEF 14A)",
  "SC 13G": "Large shareholder ownership report (13G)",
  "SC 13G/A": "Large shareholder ownership update (13G/A)",
  "S-8": "Employee stock plan registration (S-8)",
};
const ITEM_LABELS: Record<string, string> = {
  "1.01": "material agreement",
  "2.02": "results of operations / earnings",
  "2.05": "restructuring costs",
  "2.06": "material impairment",
  "4.01": "auditor change",
  "4.02": "non-reliance on prior financial statements",
  "5.02": "director or officer change",
  "5.07": "shareholder vote results",
  "7.01": "Regulation FD disclosure",
  "8.01": "other events",
};

async function collectSecFilings(): Promise<RawItem[]> {
  const filings = await secRecentFilings(NVDA_CIK);
  const cutoff = new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10);
  return filings
    .filter((f) => f.filingDate >= cutoff && (f.form === "8-K" || FORM_LABELS[f.form]))
    .map((f) => {
      let label = FORM_LABELS[f.form];
      if (f.form === "8-K") {
        const items = f.items.split(",").map((i) => ITEM_LABELS[i.trim()]).filter(Boolean);
        label = `Current report (8-K): ${items.join(", ") || "event"}`;
      }
      return { title: `NVIDIA SEC filing: ${label}`, url: f.url, publisher: "SEC EDGAR", publishedAt: new Date(`${f.filingDate}T12:00:00Z`), summary: f.description || null, sourceKey: "sec_filings", isPrimary: true };
    });
}

async function collectAll(): Promise<{ items: RawItem[]; errors: string[] }> {
  const db = await getDb();
  const sources = await db.select().from(s.dataSources).where(and(eq(s.dataSources.enabled, true), inArray(s.dataSources.kind, ["news", "filings"])));
  const items: RawItem[] = [];
  const errors: string[] = [];
  let lastGoogle = 0;
  for (const src of sources) {
    try {
      if (src.url?.includes("news.google.com")) {
        const wait = 4000 - (Date.now() - lastGoogle);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        lastGoogle = Date.now();
      }
      if (src.key === "sec_filings") {
        items.push(...(await collectSecFilings()));
      } else if (src.key === "finnhub_news") {
        if (!finnhubConfigured()) continue;
        const to = new Date().toISOString().slice(0, 10);
        const from = new Date(Date.now() - MAX_AGE_DAYS * 86_400_000).toISOString().slice(0, 10);
        for (const n of (await fhCompanyNews("NVDA", from, to)).slice(0, 60)) {
          items.push({ title: n.headline, url: n.url, publisher: n.source || "Finnhub", publishedAt: new Date(n.datetime * 1000), summary: n.summary || null, sourceKey: src.key, isPrimary: false });
        }
      } else if (src.url) {
        const primary = src.reliability === "primary";
        for (const it of (await fetchFeed(src.url)).slice(0, 50)) {
          items.push({ title: it.title, url: it.url, publisher: it.publisher ?? src.name, publishedAt: it.publishedAt && !Number.isNaN(it.publishedAt.getTime()) ? it.publishedAt : new Date(), summary: it.summary, sourceKey: src.key, isPrimary: primary });
        }
      }
      await markSource(src.key, { ok: true });
    } catch (e) {
      await markSource(src.key, { ok: false, error: e });
      errors.push(`${src.name}: ${errMsg(e)}`);
    }
  }
  const cutoff = Date.now() - MAX_AGE_DAYS * 86_400_000;
  return { items: items.filter((i) => i.publishedAt.getTime() >= cutoff && i.publishedAt.getTime() <= Date.now() + 3_600_000), errors };
}

/** Ingests articles, removes duplicates and groups related coverage into events. */
export async function ingestItems(items: RawItem[]): Promise<{ added: number; newEventIds: number[] }> {
  const db = await getDb();
  const since = new Date(Date.now() - 14 * 86_400_000);
  const events = await db.select({ id: s.newsEvents.id, tokens: s.newsEvents.tokens, lastPublishedAt: s.newsEvents.lastPublishedAt }).from(s.newsEvents).where(gte(s.newsEvents.lastPublishedAt, since));
  const candidates = events.map((e) => ({ ...e }));
  const recentArticles = await db.select({ normalizedTitle: s.newsArticles.normalizedTitle, eventId: s.newsArticles.eventId }).from(s.newsArticles).where(gte(s.newsArticles.publishedAt, since));
  const byTitle = new Map(recentArticles.map((a) => [a.normalizedTitle, a.eventId]));
  let added = 0;
  const newEventIds: number[] = [];
  const touched = new Set<number>();

  for (const it of items.sort((a, b) => a.publishedAt.getTime() - b.publishedAt.getTime())) {
    const canon = canonicalUrl(it.url);
    const norm = normalizeTitle(it.title, it.publisher);
    if (!norm) continue;
    const tokens = titleTokens(norm);
    const cls = classify(it.title, it.summary, it.isPrimary);

    let eventId: number | null = byTitle.get(norm) ?? null;
    // SEC filings with identical generic titles (e.g. Form 4) should only merge on the same day
    if (eventId == null && !(it.isPrimary && it.sourceKey === "sec_filings")) eventId = findMatchingEvent(tokens, it.publishedAt, candidates);
    if (eventId == null && it.sourceKey === "sec_filings") eventId = findMatchingEvent(tokens, it.publishedAt, candidates, 0.9, 20);

    const inserted = await db
      .insert(s.newsArticles)
      .values({ url: it.url, canonicalUrl: canon, title: it.title, normalizedTitle: norm, publisher: it.publisher, sourceKey: it.sourceKey, isPrimarySource: it.isPrimary, publishedAt: it.publishedAt, originalSummary: it.summary, eventId })
      .onConflictDoNothing({ target: s.newsArticles.canonicalUrl })
      .returning({ id: s.newsArticles.id });
    if (!inserted.length) continue; // exact URL already stored
    added++;

    if (eventId == null) {
      const { score, importance } = importanceScore({ priorityRank: cls.priorityRank, hasPrimary: it.isPrimary, reputableCount: isReputable(it.publisher) ? 1 : 0, articleCount: 1, clickbait: cls.clickbait });
      const [ev] = await db
        .insert(s.newsEvents)
        .values({ title: it.title, tokens, category: cls.category, priorityRank: cls.priorityRank, importance, importanceScore: score, verification: cls.verification, firstPublishedAt: it.publishedAt, lastPublishedAt: it.publishedAt, articleCount: 1, hasPrimarySource: it.isPrimary, hidden: cls.clickbait })
        .returning({ id: s.newsEvents.id });
      eventId = ev.id;
      newEventIds.push(ev.id);
      candidates.push({ id: ev.id, tokens, lastPublishedAt: it.publishedAt });
      await db.update(s.newsArticles).set({ eventId }).where(eq(s.newsArticles.id, inserted[0].id));
    }
    byTitle.set(norm, eventId);
    touched.add(eventId);
  }

  // Recompute aggregate fields for touched events
  for (const id of touched) {
    const arts = await db.select().from(s.newsArticles).where(eq(s.newsArticles.eventId, id));
    const [ev] = await db.select().from(s.newsEvents).where(eq(s.newsEvents.id, id));
    if (!ev || !arts.length) continue;
    const hasPrimary = arts.some((a) => a.isPrimarySource);
    const reputable = new Set(arts.filter((a) => isReputable(a.publisher)).map((a) => a.publisher)).size;
    const best = arts.reduce((a, b) => (classify(b.title, b.originalSummary, b.isPrimarySource).priorityRank < classify(a.title, a.originalSummary, a.isPrimarySource).priorityRank ? b : a));
    const cls = classify(best.title, best.originalSummary, best.isPrimarySource);
    const rank = Math.min(ev.priorityRank, cls.priorityRank);
    const { score, importance } = importanceScore({ priorityRank: rank, hasPrimary, reputableCount: reputable, articleCount: arts.length, clickbait: ev.hidden && arts.length === 1 });
    const times = arts.map((a) => a.publishedAt.getTime());
    await db
      .update(s.newsEvents)
      .set({
        articleCount: arts.length,
        hasPrimarySource: hasPrimary,
        priorityRank: rank,
        importanceScore: score,
        // keep the AI's importance once it has assessed the event
        importance: ev.aiProcessedAt ? ev.importance : importance,
        verification: hasPrimary ? "confirmed" : ev.verification,
        firstPublishedAt: new Date(Math.min(...times)),
        lastPublishedAt: new Date(Math.max(...times)),
        hidden: ev.hidden && arts.length === 1,
      })
      .where(eq(s.newsEvents.id, id));
  }
  return { added, newEventIds };
}

export async function enrichEvents(limit = 12): Promise<{ enriched: number; error?: string }> {
  if (!aiStatus().configured) return { enriched: 0, error: "AI not configured" };
  const db = await getDb();
  const pending = await db
    .select()
    .from(s.newsEvents)
    .where(and(isNull(s.newsEvents.aiProcessedAt), eq(s.newsEvents.hidden, false), gte(s.newsEvents.lastPublishedAt, new Date(Date.now() - 7 * 86_400_000))))
    .orderBy(s.newsEvents.priorityRank, desc(s.newsEvents.lastPublishedAt))
    .limit(limit);
  if (!pending.length) return { enriched: 0 };
  const llm = getLLM("news");
  let enriched = 0;
  for (let i = 0; i < pending.length; i += 6) {
    const batch = pending.slice(i, i + 6);
    const payload = [];
    for (const ev of batch) {
      const arts = await db.select().from(s.newsArticles).where(eq(s.newsArticles.eventId, ev.id)).limit(6);
      payload.push({ eventId: ev.id, ruleBasedCategory: ev.category, articles: arts.map((a) => ({ headline: a.title, publisher: a.publisher, primarySource: a.isPrimarySource, publishedAt: a.publishedAt.toISOString(), excerpt: a.originalSummary?.slice(0, 400) ?? null })) });
    }
    try {
      const out = await llm.generate({
        system: NEWS_SYSTEM,
        prompt: `Assess these news events for a long-term NVIDIA investor. Return one item per eventId.\n\n${JSON.stringify(payload, null, 1)}`,
        schema: NewsEnrichSchema,
        schemaName: "news_assessment",
        schemaDescription: "Structured assessment of news events",
        maxTokens: 4000,
      });
      for (const it of out.items) {
        const ev = batch.find((b) => b.id === it.eventId);
        if (!ev) continue;
        await db
          .update(s.newsEvents)
          .set({ aiSummary: it.summary, whyItMatters: it.whyItMatters, impact: it.impact, importance: it.importance, confidence: it.confidence, verification: ev.hasPrimarySource ? "confirmed" : it.verification, category: it.category as Category, details: it.details, aiModel: `${llm.name}:${llm.model}`, aiProcessedAt: new Date(), aiError: null })
          .where(eq(s.newsEvents.id, ev.id));
        enriched++;
        if (it.importance === "high") {
          const type = ev.priorityRank === 1 ? "earnings" : ev.priorityRank === 2 ? "regulatory" : ev.priorityRank === 3 ? "customer" : ev.priorityRank === 4 ? "governance" : "news";
          await notify({ type, importance: "high", title: ev.title, body: it.whyItMatters, link: `/newsroom?event=${ev.id}`, dedupeKey: `event-${ev.id}` });
        }
      }
    } catch (e) {
      const msg = errMsg(e, 300);
      await db.update(s.newsEvents).set({ aiError: msg }).where(inArray(s.newsEvents.id, batch.map((b) => b.id)));
      return { enriched, error: msg };
    }
  }
  return { enriched };
}

export async function refreshNews(): Promise<JobResult> {
  const { items, errors } = await collectAll();
  const { added, newEventIds } = await ingestItems(items);
  const db = await getDb();
  // Without AI, still alert on rule-based high-priority primary-source events (e.g. earnings filings)
  if (newEventIds.length) {
    const evs = await db.select().from(s.newsEvents).where(inArray(s.newsEvents.id, newEventIds));
    for (const ev of evs) {
      if (ev.hasPrimarySource && ev.priorityRank <= 2) {
        await notify({ type: ev.priorityRank === 1 ? "earnings" : "regulatory", importance: "high", title: ev.title, body: "Primary-source filing or release detected.", link: `/newsroom?event=${ev.id}`, dedupeKey: `primary-${ev.id}` });
      }
    }
  }
  const ai = await enrichEvents();
  const msgs = [...errors];
  if (ai.error && ai.error !== "AI not configured") msgs.push(`AI: ${ai.error}`);
  return { items: added, status: msgs.length ? (added || ai.enriched ? "partial" : "error") : "success", message: [`${added} new articles, ${newEventIds.length} new events, ${ai.enriched} AI-assessed`, ...msgs].join(" | ") };
}

// ---------------------------------------------------------------- readers

export type EventFilters = { category?: string; importance?: string; impact?: string; source?: string; days?: number; verification?: string; showHidden?: boolean };

export async function listEvents(f: EventFilters = {}, limit = 60) {
  const db = await getDb();
  const conds: SQL[] = [gte(s.newsEvents.lastPublishedAt, new Date(Date.now() - (f.days ?? 7) * 86_400_000))];
  if (!f.showHidden) conds.push(eq(s.newsEvents.hidden, false));
  if (f.category) conds.push(eq(s.newsEvents.category, f.category));
  if (f.importance) conds.push(eq(s.newsEvents.importance, f.importance));
  if (f.impact) conds.push(eq(s.newsEvents.impact, f.impact));
  if (f.verification === "confirmed") conds.push(eq(s.newsEvents.verification, "confirmed"));
  if (f.verification === "unconfirmed") conds.push(sql`${s.newsEvents.verification} <> 'confirmed'`);
  if (f.source) conds.push(sql`exists (select 1 from news_articles a where a.event_id = ${s.newsEvents.id} and a.publisher ilike ${"%" + f.source + "%"})`);
  const events = await db
    .select()
    .from(s.newsEvents)
    .where(and(...conds))
    .orderBy(sql`case ${s.newsEvents.importance} when 'high' then 0 when 'medium' then 1 else 2 end`, s.newsEvents.priorityRank, desc(s.newsEvents.lastPublishedAt))
    .limit(limit);
  if (!events.length) return [];
  const arts = await db.select().from(s.newsArticles).where(inArray(s.newsArticles.eventId, events.map((e) => e.id))).orderBy(desc(s.newsArticles.isPrimarySource), s.newsArticles.publishedAt);
  return events.map((e) => ({ ...e, articles: arts.filter((a) => a.eventId === e.id) }));
}

export type EventWithArticles = Awaited<ReturnType<typeof listEvents>>[number];

export async function getEvent(id: number) {
  const db = await getDb();
  const [ev] = await db.select().from(s.newsEvents).where(eq(s.newsEvents.id, id));
  if (!ev) return null;
  const articles = await db.select().from(s.newsArticles).where(eq(s.newsArticles.eventId, id));
  return { ...ev, articles };
}

export async function newsPublishers() {
  const db = await getDb();
  const rows = await db.selectDistinct({ p: s.newsArticles.publisher }).from(s.newsArticles).where(gte(s.newsArticles.publishedAt, new Date(Date.now() - 30 * 86_400_000)));
  return rows.map((r) => r.p).sort();
}
