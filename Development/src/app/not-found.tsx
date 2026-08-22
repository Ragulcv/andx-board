import Link from "next/link";

/**
 * Shown for an unknown URL and for anything that calls `notFound()` — which
 * includes a ticket the viewer is not entitled to see. The wording has to cover
 * both without hinting at which one happened: "you may not have been added to
 * it" is the only allowed way to describe a project you cannot see.
 *
 * A server component, so it can render on a 404 with no session and no client JS.
 */
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-start gap-5 rounded-xl border border-border bg-surface p-6">
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-text">Not found</h1>
          <p className="text-sm leading-relaxed text-text-2">
            This page does not exist. If you followed a link to a ticket or project,
            it may have been deleted, or you may not have been added to it.
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex h-8 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-surface px-3 text-xs font-medium text-text transition-colors duration-150 hover:bg-surface-2"
        >
          Back to overview
        </Link>
      </div>
    </main>
  );
}
