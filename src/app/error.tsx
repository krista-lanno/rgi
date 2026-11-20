"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-down/40 bg-surface p-6">
      <h1 className="font-display text-xl text-ink">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted">
        The page could not be loaded. Open{" "}
        <a href="/api/health" className="text-lavender underline">/api/health</a> to see the actual cause (database connection, missing tables or missing configuration).
      </p>
      <pre className="mt-3 overflow-x-auto rounded-lg bg-bg p-3 text-xs text-down">
        {error.message}
        {error.digest ? `\n\nDigest: ${error.digest} (search for it in your server / Vercel runtime logs)` : ""}
      </pre>
      <button onClick={reset} className="mt-4 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink hover:bg-surface-3">Try again</button>
    </div>
  );
}
