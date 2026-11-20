"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-down/40 bg-surface p-6">
      <h1 className="font-display text-xl text-ink">Something went wrong</h1>
      <p className="mt-2 text-sm text-muted">The page could not be loaded. If you use an external database, check DATABASE_URL and that migrations have run (<code>npm run db:setup</code>).</p>
      <pre className="mt-3 overflow-x-auto rounded-lg bg-bg p-3 text-xs text-down">{error.message}</pre>
      <button onClick={reset} className="mt-4 rounded-xl border border-line bg-surface-2 px-3 py-2 text-sm text-ink hover:bg-surface-3">Try again</button>
    </div>
  );
}
