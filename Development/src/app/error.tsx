"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

/**
 * Last-resort error boundary, covering the auth screens and anything that fails
 * outside the app shell. It renders without the sidebar because at this point we
 * cannot assume there is a session to build one from.
 *
 * `error.message` is deliberately not shown: in production Next replaces it with
 * an opaque digest so server internals stay on the server, and in development
 * printing it here would train us to expect it in production too.
 */
export default function RootError({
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
    <main className="flex min-h-dvh items-center justify-center bg-bg px-4 py-16">
      <div className="flex w-full max-w-md flex-col items-start gap-5 rounded-xl border border-border bg-surface p-6">
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold text-text">Something went wrong</h1>
          <p className="text-sm leading-relaxed text-text-2">
            AndX Board hit an unexpected error. Try again — if it persists, pass the
            reference below to an admin.
          </p>
        </div>

        {error.digest ? (
          <p className="rounded-md border border-border bg-surface-2 px-2.5 py-1.5 text-[11px] text-text-3">
            Reference <span className="font-mono text-text-2">{error.digest}</span>
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={reset}>
            Try again
          </Button>
          <Button variant="secondary" size="sm" onClick={() => router.push("/")}>
            Go to the board
          </Button>
        </div>
      </div>
    </main>
  );
}
