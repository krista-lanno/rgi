export class ProviderError extends Error {
  constructor(
    public provider: string,
    message: string,
    public status?: number,
    public kind: "not_configured" | "http" | "rate_limited" | "parse" | "network" = "http",
  ) {
    super(`${provider}: ${message}`);
  }
}

/** Removes API keys/tokens from text before it is stored or shown. */
export function redact(s: string): string {
  return s.replace(/((?:api_?key|apikey|token|key)=)[^&\s]+/gi, "$1***");
}

export async function fetchWithTimeout(url: string, init: RequestInit & { timeoutMs?: number } = {}, provider = "http"): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
    if (res.status === 429) throw new ProviderError(provider, "rate limit reached (HTTP 429)", 429, "rate_limited");
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ProviderError(provider, `HTTP ${res.status} ${redact(body.slice(0, 200))}`, res.status);
    }
    return res;
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    const msg = e instanceof Error ? (e.name === "AbortError" ? "request timed out" : e.message) : String(e);
    throw new ProviderError(provider, redact(msg), undefined, "network");
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJson<T = unknown>(url: string, init: RequestInit & { timeoutMs?: number } = {}, provider = "http"): Promise<T> {
  const res = await fetchWithTimeout(url, init, provider);
  try {
    return (await res.json()) as T;
  } catch {
    throw new ProviderError(provider, "invalid JSON response", res.status, "parse");
  }
}

export const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "" || v === ".") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Human-readable error text. Database errors from Drizzle wrap the real cause behind a dump of the
 * query and parameters; this returns the underlying message instead.
 */
export function errMsg(e: unknown, max = 500): string {
  const cause = (e as { cause?: unknown })?.cause;
  const base = cause instanceof Error ? cause.message : e instanceof Error ? e.message : String(e);
  const firstLine = base.startsWith("Failed query:") ? "Database query failed (details in server log)" : base;
  return redact(firstLine).slice(0, max);
}

/** True for errors thrown by the database layer (so they are not blamed on a data provider). */
export const isDbError = (e: unknown) => typeof (e as { query?: unknown })?.query === "string";
