export default function AppSectionLoading() {
  return (
    <div
      role="status"
      aria-label="Loading section"
      className="mx-auto w-full max-w-6xl px-4 py-8 lg:px-8"
    >
      <div className="h-2 w-20 overflow-hidden rounded-full bg-surface-3">
        <div className="section-loading-bar h-full w-2/5 rounded-full bg-accent" />
      </div>
      <div className="mt-5 h-7 w-52 animate-pulse rounded bg-surface-3" />
      <div className="mt-2 h-4 w-full max-w-md animate-pulse rounded bg-surface-2" />
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-24 animate-pulse rounded-xl border border-border bg-surface" />
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="h-72 animate-pulse rounded-xl border border-border bg-surface" />
        <div className="h-72 animate-pulse rounded-xl border border-border bg-surface" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
