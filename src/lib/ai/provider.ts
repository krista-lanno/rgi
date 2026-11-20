import { z } from "zod";
import { fetchJson, ProviderError } from "../providers/http";

/**
 * Model-provider abstraction. Every call returns schema-validated structured data, so the UI never
 * renders free-form model output as if it were data. Swap providers with AI_PROVIDER.
 */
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
  generate<T>(req: StructuredRequest<T>): Promise<T>;
}

export function aiStatus(): { configured: boolean; provider: string; model: string; missing?: string } {
  const p = (process.env.AI_PROVIDER ?? "anthropic").toLowerCase();
  if (p === "openai") return { configured: !!process.env.OPENAI_API_KEY, provider: "openai", model: process.env.OPENAI_MODEL ?? "gpt-5", missing: process.env.OPENAI_API_KEY ? undefined : "OPENAI_API_KEY" };
  return { configured: !!process.env.ANTHROPIC_API_KEY, provider: "anthropic", model: process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5", missing: process.env.ANTHROPIC_API_KEY ? undefined : "ANTHROPIC_API_KEY" };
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

class AnthropicProvider implements LLMProvider {
  name = "anthropic";
  constructor(public model: string, private key: string) {}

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
    const j = await fetchJson<{ content: { type: string; input?: unknown }[] }>(
      "https://api.anthropic.com/v1/messages",
      { method: "POST", headers: { "x-api-key": this.key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 120_000 },
      "Anthropic",
    );
    const tool = j.content.find((c) => c.type === "tool_use");
    if (!tool) throw new ProviderError("Anthropic", "no structured output returned", undefined, "parse");
    return tool.input;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<T> {
    return validated(req.schema, await this.call(req), (err) => this.call(req, err));
  }
}

class OpenAIProvider implements LLMProvider {
  name = "openai";
  constructor(public model: string, private key: string, private baseUrl: string) {}

  private async call<T>(req: StructuredRequest<T>, extra?: string): Promise<unknown> {
    const messages = [
      { role: "system", content: req.system },
      ...(req.history ?? []),
      { role: "user", content: extra ? `${req.prompt}\n\nYour previous answer was invalid: ${extra}` : req.prompt },
    ];
    const body = {
      model: this.model,
      messages,
      response_format: { type: "json_schema", json_schema: { name: req.schemaName, description: req.schemaDescription, schema: jsonSchema(req.schema), strict: false } },
    };
    const j = await fetchJson<{ choices: { message: { content: string } }[] }>(
      `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
      { method: "POST", headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" }, body: JSON.stringify(body), timeoutMs: 120_000 },
      "OpenAI",
    );
    try {
      return JSON.parse(j.choices[0].message.content);
    } catch {
      throw new ProviderError("OpenAI", "response was not valid JSON", undefined, "parse");
    }
  }

  async generate<T>(req: StructuredRequest<T>): Promise<T> {
    return validated(req.schema, await this.call(req), (err) => this.call(req, err));
  }
}

export function getLLM(): LLMProvider {
  const st = aiStatus();
  if (!st.configured) throw new ProviderError("AI", `AI is not configured: set ${st.missing} (see Settings)`, undefined, "not_configured");
  if (st.provider === "openai") return new OpenAIProvider(st.model, process.env.OPENAI_API_KEY!, process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1");
  return new AnthropicProvider(st.model, process.env.ANTHROPIC_API_KEY!);
}
