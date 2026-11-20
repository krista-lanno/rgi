import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { fetchJson, ProviderError } from "../providers/http";
import { getDb, schema as s } from "../db/client";

/**
 * Model-provider abstraction. Every call returns schema-validated structured data, so the UI never
 * renders free-form model output as if it were data. Swap providers with AI_PROVIDER.
 *
 * Two purposes can use different models (useful on free tiers):
 *  - "analysis": outlook + chat (low volume, quality matters)  -> *_MODEL,      AI_DAILY_LIMIT
 *  - "news":     news summaries (higher volume)                  -> *_NEWS_MODEL, AI_NEWS_DAILY_LIMIT
 */
export type Purpose = "analysis" | "news";

export type StructuredRequest<T> = {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  schemaName: string;
  schemaDescription: string;
  maxTokens?: number;
  history?: { role: "user" | "assistant"; content: string }[];
};

export interface LLMProvider {
  name: string;
  model: string;
  purpose: Purpose;
  generate<T>(req: StructuredRequest<T>): Promise<T>;
}

const env = (k: string) => process.env[k]?.trim() || undefined;

function modelFor(provider: string, purpose: Purpose): string {
  if (provider === "openai") return (purpose === "news" ? env("OPENAI_NEWS_MODEL") : undefined) ?? env("OPENAI_MODEL") ?? "gpt-5";
  return (purpose === "news" ? env("ANTHROPIC_NEWS_MODEL") : undefined) ?? env("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5";
}

export function dailyLimit(purpose: Purpose): number | null {
  const v = Number(purpose === "news" ? env("AI_NEWS_DAILY_LIMIT") : env("AI_DAILY_LIMIT"));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function aiStatus(): { configured: boolean; provider: string; model: string; newsModel: string; missing?: string } {
  const p = (env("AI_PROVIDER") ?? "anthropic").toLowerCase() === "openai" ? "openai" : "anthropic";
  const keyName = p === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY";
  return { configured: !!env(keyName), provider: p, model: modelFor(p, "analysis"), newsModel: modelFor(p, "news"), missing: env(keyName) ? undefined : keyName };
}

// ---------------------------------------------------------------- daily usage (quota guard)

/** Gemini resets daily quotas at midnight Pacific time, so count per Pacific day. */
const quotaDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());

export async function usageToday(): Promise<{ model: string; purpose: string; requests: number }[]> {
  const db = await getDb();
  return db.select({ model: s.aiUsage.model, purpose: s.aiUsage.purpose, requests: s.aiUsage.requests }).from(s.aiUsage).where(eq(s.aiUsage.day, quotaDay()));
}

async function checkLimit(model: string, purpose: Purpose) {
  const limit = dailyLimit(purpose);
  if (limit == null) return;
  const db = await getDb();
  const [row] = await db.select().from(s.aiUsage).where(and(eq(s.aiUsage.day, quotaDay()), eq(s.aiUsage.model, model), eq(s.aiUsage.purpose, purpose)));
  if ((row?.requests ?? 0) >= limit) {
    throw new ProviderError("AI", `daily ${purpose} limit reached (${limit} requests for ${model}); resets at midnight Pacific time (10:00 Tallinn)`, 429, "rate_limited");
  }
}

/** Counted only when the provider actually processed the request (success or a 4xx other than 429). */
async function recordUsage(model: string, purpose: Purpose) {
  const db = await getDb();
  const day = quotaDay();
  await db
    .insert(s.aiUsage)
    .values({ day, model, purpose, requests: 1 })
    .onConflictDoUpdate({ target: [s.aiUsage.day, s.aiUsage.model, s.aiUsage.purpose], set: { requests: sql`${s.aiUsage.requests} + 1` } });
}

// ---------------------------------------------------------------- helpers

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Overloaded / unavailable / network errors: worth retrying and never counted against the quota. */
export const isTransient = (e: unknown) => e instanceof ProviderError && ((e.status != null && e.status >= 500) || e.kind === "network");
const countsAsUsage = (e: unknown) => e instanceof ProviderError && e.status != null && e.status >= 400 && e.status < 500 && e.status !== 429;

/** Retries transient failures (e.g. Gemini "503 high demand") with backoff: 3 s, then 8 s. */
async function send<T>(model: string, purpose: Purpose, fn: () => Promise<T>): Promise<T> {
  await checkLimit(model, purpose);
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fn();
      await recordUsage(model, purpose);
      return r;
    } catch (e) {
      if (isTransient(e) && attempt < 2) {
        await sleep(attempt === 0 ? 3000 : 8000);
        continue;
      }
      if (countsAsUsage(e)) await recordUsage(model, purpose);
      throw e;
    }
  }
}

function jsonSchema(schema: z.ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

async function validated<T>(schema: z.ZodType<T>, raw: unknown, retry: (err: string) => Promise<unknown>): Promise<T> {
  const first = schema.safeParse(raw);
  if (first.success) return first.data;
  const again = schema.safeParse(await retry(first.error.message.slice(0, 1500)));
  if (again.success) return again.data;
  throw new ProviderError("AI", `model output did not match the expected structure: ${again.error.message.slice(0, 300)}`, undefined, "parse");
}

function parseJsonText(text: string, provider: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {
        /* fall through */
      }
    }
    throw new ProviderError(provider, "response was not valid JSON", undefined, "parse");
  }
}

// ---------------------------------------------------------------- providers

class AnthropicProvider implements LLMProvider {
  name = "anthropic";
  constructor(public model: string, public purpose: Purpose, private key: string) {}

  private async call<T>(req: StructuredRequest<T>, extra?: string): Promise<unknown> {
    const messages = [...(req.history ?? []), { role: "user" as const, content: extra ? `${req.prompt}\n\nYour previous answer was invalid: ${extra}\nCall the tool again with valid input.` : req.prompt }];
    const body = {
      model: this.model,
      max_tokens: req.maxTokens ?? 4000,
      system: req.system,
      messages,
      tools: [{ name: req.schemaName, description: req.schemaDescription, input_schema: jsonSchema(req.schema) }],
      tool_choice: { type: "tool", name: req.schemaName },
    };
    const j = await send(this.model, this.purpose, () =>
      fetchJson<{ content: { type: string; input?: unknown }[] }>(
        "https://api.anthropic.com/v1/messages",
        { method: "POST", headers: { "x-api-key": this.key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 120_000 },
        "Anthropic",
      ),
    );
    const tool = j.content.find((c) => c.type === "tool_use");
    if (!tool) throw new ProviderError("Anthropic", "no structured output returned", undefined, "parse");
    return tool.input;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<T> {
    return validated(req.schema, await this.call(req), (err) => this.call(req, err));
  }
}

/**
 * OpenAI Chat Completions and compatible endpoints (Gemini, Groq, OpenRouter...).
 * Tries JSON-schema structured output first; if the endpoint rejects the schema (HTTP 400),
 * falls back to plain JSON mode with the schema in the prompt and remembers that for this process.
 */
const jsonModeOnly = new Set<string>();

class OpenAICompatibleProvider implements LLMProvider {
  name: string;
  constructor(public model: string, public purpose: Purpose, private key: string, private baseUrl: string) {
    this.name = /generativelanguage\.googleapis\.com/.test(baseUrl) ? "gemini" : /groq\.com/.test(baseUrl) ? "groq" : "openai";
  }

  private async call<T>(req: StructuredRequest<T>, extra?: string): Promise<unknown> {
    const schema = jsonSchema(req.schema);
    const useJsonMode = jsonModeOnly.has(this.baseUrl);
    const system = useJsonMode
      ? `${req.system}\n\nRespond with ONLY a JSON object (no prose, no code fences) that conforms to this JSON Schema named "${req.schemaName}":\n${JSON.stringify(schema)}`
      : req.system;
    const messages = [
      { role: "system", content: system },
      ...(req.history ?? []),
      { role: "user", content: extra ? `${req.prompt}\n\nYour previous answer was invalid: ${extra}` : req.prompt },
    ];
    const body = {
      model: this.model,
      messages,
      response_format: useJsonMode ? { type: "json_object" } : { type: "json_schema", json_schema: { name: req.schemaName, description: req.schemaDescription, schema, strict: false } },
    };
    try {
      const j = await send(this.model, this.purpose, () =>
        fetchJson<{ choices: { message: { content: string | null } }[] }>(
          `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
          { method: "POST", headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 120_000 },
          this.name,
        ),
      );
      const content = j.choices?.[0]?.message?.content;
      if (!content) throw new ProviderError(this.name, "empty response", undefined, "parse");
      return parseJsonText(content, this.name);
    } catch (e) {
      if (!useJsonMode && e instanceof ProviderError && e.status === 400) {
        jsonModeOnly.add(this.baseUrl);
        return this.call(req, extra);
      }
      throw e;
    }
  }

  async generate<T>(req: StructuredRequest<T>): Promise<T> {
    return validated(req.schema, await this.call(req), (err) => this.call(req, err));
  }
}

/**
 * If the analysis model stays overloaded after retries, answer with the news model instead.
 * `model` reflects the model that actually produced the answer, so stored assessments are honest about it.
 */
class FallbackProvider implements LLMProvider {
  name: string;
  model: string;
  purpose: Purpose;
  constructor(private primary: LLMProvider, private secondary: LLMProvider) {
    this.name = primary.name;
    this.model = primary.model;
    this.purpose = primary.purpose;
  }
  async generate<T>(req: StructuredRequest<T>): Promise<T> {
    try {
      return await this.primary.generate(req);
    } catch (e) {
      if (!isTransient(e)) throw e;
      const r = await this.secondary.generate(req);
      this.name = this.secondary.name;
      this.model = `${this.secondary.model} (fallback: ${this.primary.model} unavailable)`;
      return r;
    }
  }
}

function build(provider: string, model: string, purpose: Purpose): LLMProvider {
  if (provider === "openai") return new OpenAICompatibleProvider(model, purpose, env("OPENAI_API_KEY")!, env("OPENAI_BASE_URL") ?? "https://api.openai.com/v1");
  return new AnthropicProvider(model, purpose, env("ANTHROPIC_API_KEY")!);
}

export function getLLM(purpose: Purpose = "analysis"): LLMProvider {
  const st = aiStatus();
  if (!st.configured) throw new ProviderError("AI", `AI is not configured: set ${st.missing} (see Settings)`, undefined, "not_configured");
  const primary = build(st.provider, modelFor(st.provider, purpose), purpose);
  if (purpose === "analysis" && st.newsModel !== st.model) return new FallbackProvider(primary, build(st.provider, st.newsModel, "news"));
  return primary;
}
