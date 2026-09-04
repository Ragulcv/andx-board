import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { Badge } from "@/components/ui";
import { getContextDiff } from "@/lib/actions/context";

export const metadata: Metadata = { title: "Context snapshot — AndX Board" };

export default async function ContextSnapshotPage({
  params,
}: {
  params: Promise<{ submissionId: string }>;
}) {
  const { submissionId } = await params;
  const result = await getContextDiff(submissionId);
  if (!result.ok) notFound();
  const snapshot = result.data;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 lg:px-8">
      <Link href="/context" className="text-xs text-text-2 hover:text-text hover:underline">
        ← Project context
      </Link>
      <header className="mt-4 mb-6">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">Context snapshot</h1>
          <Badge variant={snapshot.previous ? "info" : "neutral"}>
            {snapshot.previous ? "Compared with previous" : "First submission"}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-text-2">
          Submitted {format(snapshot.submittedAt, "d MMM yyyy, HH:mm")}
        </p>
      </header>

      {snapshot.analysis ? (
        <section className="mb-6 rounded-lg border border-border bg-surface p-4" aria-labelledby="analysis">
          <h2 id="analysis" className="mb-2 text-sm font-medium">Stored analysis</h2>
          <pre className="overflow-x-auto whitespace-pre-wrap text-xs leading-5 text-text-2">{JSON.stringify(snapshot.analysis, null, 2)}</pre>
        </section>
      ) : null}

      <div className={snapshot.previous ? "grid gap-4 lg:grid-cols-2" : "grid"}>
        {snapshot.previous ? (
          <ContextFile title="Previous" date={snapshot.previousAt} content={snapshot.previous} />
        ) : null}
        <ContextFile title="Current" date={snapshot.submittedAt} content={snapshot.current} />
      </div>
    </div>
  );
}

function ContextFile({ title, date, content }: { title: string; date: Date | null; content: string }) {
  return (
    <section className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {date ? <span className="text-[11px] text-text-3">{format(date, "d MMM yyyy")}</span> : null}
      </div>
      <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-5 text-text-2">{content}</pre>
    </section>
  );
}
