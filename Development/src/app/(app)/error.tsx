"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/**
 * Error boundary for everything behind auth. It renders inside the app layout,
 * so the sidebar survives and the person keeps their bearings.
 *
 * The digest is the only identifier shown: Next replaces server error messages
 * with it in production precisely so stack traces and SQL never reach a browser,
 * and it is what makes a support report matchable to a server log line.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-lg flex-col items-start gap-5 px-4 py-20 lg:px-8">
      <div className="space-y-1.5">
        <h1 className="text-lg font-semibold text-text">Something went wrong</h1>
        <p className="text-sm leading-relaxed text-text-2">
          This page failed to load. Nothing you were working on has been lost. Try
          again, and if it keeps happening tell an admin.
        </p>
      </div>

      {error.digest ? (
        <p className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-[11px] text-text-3">
          Reference <span className="font-mono text-text-2">{error.digest}</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" onClick={reset}>
          Try again
        </Button>
        <Button variant="secondary" size="sm" onClick={() => router.push("/")}>
          Back to overview
        </Button>
      </div>
    </div>
  );
}
