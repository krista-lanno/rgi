export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-label="Loading">
      <div className="h-8 w-64 rounded-lg bg-surface-2" />
      <div className="grid gap-4 md:grid-cols-2">
        <div className="h-48 rounded-2xl bg-surface" />
        <div className="h-48 rounded-2xl bg-surface" />
      </div>
      <div className="h-72 rounded-2xl bg-surface" />
    </div>
  );
}
