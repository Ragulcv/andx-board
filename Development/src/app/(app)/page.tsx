import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { getViewer, isOrgAdmin } from "@/lib/access";
import { getActivityFeed, getMyWork, getProjectTree } from "@/lib/queries";
import { Avatar, Badge, EmptyState } from "@/components/ui";
import { isPastDueDate } from "@/lib/dates";

export const metadata: Metadata = { title: "Overview — AndX Board" };

export default async function OverviewPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const [tree, myWork, feed] = await Promise.all([
    getProjectTree(viewer),
    getMyWork(viewer),
    getActivityFeed(viewer, 20),
  ]);

  const totals = tree.reduce(
    (acc, node) => ({
      open: acc.open + node.rollup.open,
      overdue: acc.overdue + node.rollup.overdue,
    }),
    { open: 0, overdue: 0 },
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-8">
        <h1 className="text-xl font-semibold">
          {viewer.name ? `Hello, ${viewer.name.split(" ")[0]}` : "Overview"}
        </h1>
        <p className="mt-1 text-sm text-text-2">
          {isOrgAdmin(viewer.orgRole)
            ? "Everything across the organisation."
            : "Your projects and assigned work."}
        </p>
      </header>

      <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Assigned to you" value={myWork.length} />
        <Stat label="Open tickets" value={totals.open} />
        <Stat
          label="Overdue"
          value={totals.overdue}
          tone={totals.overdue > 0 ? "danger" : undefined}
        />
        <Stat label="Projects" value={countNodes(tree)} />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="my-work">
          <h2 id="my-work" className="mb-3 text-sm font-medium text-text-2">
            Your work
          </h2>
          {myWork.length === 0 ? (
            <EmptyState
              title="Nothing assigned"
              description="Tickets assigned to you will appear here."
            />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
              {myWork.slice(0, 12).map((t) => {
                const overdue = t.dueDate && isPastDueDate(t.dueDate);
                return (
                  <li key={t.id}>
                    <Link
                      href={`/t/${t.id}`}
                      className="grid min-h-14 grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 px-3 py-2.5 hover:bg-surface-2 sm:flex sm:gap-3"
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.project.color }}
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-mono text-[11px] text-text-3">
                        {t.key}
                      </span>
                      <span className="min-w-0 truncate text-sm sm:flex-1">{t.title}</span>
                      {t.dueDate ? (
                        <span
                          className={`col-start-3 shrink-0 text-[11px] sm:col-auto ${overdue ? "text-danger" : "text-text-3"}`}
                        >
                          {t.dueDate.toLocaleDateString(undefined, {
                            month: "short",
                            day: "numeric",
                          })}
                        </span>
                      ) : null}
                      <Badge variant="neutral" size="sm" className="col-start-3 justify-self-start sm:col-auto">
                        {t.column.name}
                      </Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="activity">
          <h2 id="activity" className="mb-3 text-sm font-medium text-text-2">
            Recent activity
          </h2>
          {feed.length === 0 ? (
            <EmptyState title="Nothing yet" description="Activity will show up here." />
          ) : (
            <ul className="space-y-3">
              {feed.map((a) => (
                <li key={a.id} className="flex gap-2.5 text-sm">
                  <Avatar
                    name={a.actor?.name}
                    email={a.actor?.email}
                    size="xs"
                    className="mt-0.5 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-text-2">
                      <span className="text-text">
                        {a.actor?.name ?? a.actor?.email ?? "Someone"}
                      </span>{" "}
                      {describeVerb(a.verb)}{" "}
                      {a.ticket ? (
                        <Link
                          href={`/t/${a.ticket.id}`}
                          className="font-mono text-[11px] text-accent hover:underline"
                        >
                          {a.ticket.key}
                        </Link>
                      ) : a.project ? (
                        <span className="text-text">{a.project.name}</span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-text-3">
                      {formatDistanceToNow(a.createdAt, { addSuffix: true })}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "danger";
}) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <p className="text-[11px] uppercase tracking-wide text-text-3">{label}</p>
      <p
        className={`mt-1 text-2xl font-semibold tabular-nums ${
          tone === "danger" && value > 0 ? "text-danger" : "text-text"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function countNodes(nodes: { children: unknown[] }[]): number {
  return nodes.reduce(
    (sum, n) => sum + 1 + countNodes(n.children as { children: unknown[] }[]),
    0,
  );
}

const VERBS: Record<string, string> = {
  "ticket.created": "created",
  "ticket.updated": "updated",
  "ticket.moved": "moved",
  "ticket.assigned": "assigned",
  "ticket.closed": "closed",
  "ticket.commented": "commented on",
  "ticket.pr_linked": "linked a PR to",
  "project.created": "created project",
  "project.archived": "archived",
  "member.added": "added someone to",
  "sprint.created": "planned a sprint for",
  "sprint.started": "started a sprint for",
  "sprint.completed": "completed a sprint for",
  "sprint.cancelled": "cancelled a sprint for",
  "test.failed": "recorded a failure on",
  "test.passed": "passed a test on",
  "context.submitted": "submitted context for",
};

function describeVerb(verb: string) {
  return VERBS[verb] ?? verb.replace(/[._]/g, " ");
}
