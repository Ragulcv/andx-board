import { redirect } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { formatDistanceToNow } from "date-fns";
import { getViewer, isOrgAdmin } from "@/lib/access";
import { db } from "@/lib/db";
import { getVisibleProjects } from "@/lib/queries";
import { getContextCompliance } from "@/lib/actions/context";
import { Avatar, Badge, EmptyState } from "@/components/ui";
import { ContextSubmitForm } from "./submit-form";

export const metadata: Metadata = { title: "Project context — AndX Board" };

export default async function ContextPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const [projects, compliance, cadence] = await Promise.all([
    getVisibleProjects(viewer),
    getContextCompliance(),
    db.org
      .findUniqueOrThrow({
        where: { id: viewer.orgId },
        select: { contextCadenceDays: true },
      })
      .then((o) => o.contextCadenceDays),
  ]);

  const mine = compliance.filter((r) => r.userId === viewer.id);
  const others = compliance.filter((r) => r.userId !== viewer.id);
  const eligibleProjectIds = new Set(mine.map((row) => row.projectId));
  const overdueCount = compliance.filter((r) => r.overdue).length;
  const history = await db.contextSubmission.findMany({
    where: {
      projectId: { in: projects.map((project) => project.id) },
      ...(isOrgAdmin(viewer.orgRole) ? {} : { userId: viewer.id }),
    },
    orderBy: { submittedAt: "desc" },
    take: 20,
    select: {
      id: true,
      submittedAt: true,
      previousId: true,
      project: { select: { name: true, color: true } },
      user: { select: { name: true, email: true } },
    },
  });

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Project context</h1>
        <p className="mt-1 max-w-2xl text-sm text-text-2">
          Developers submit their CLAUDE.md every {cadence} days. Each submission is
          kept, compared against the previous one, and checked for drift between what
          the file claims and what the tickets show is actually being built.
        </p>
      </header>

      {mine.length > 0 ? (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-medium text-text-2">Your projects</h2>
          <ul className="mb-4 space-y-1.5">
            {mine.map((row) => (
              <li
                key={row.projectId}
                className="flex items-center gap-3 rounded border border-border bg-surface px-3 py-2"
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: row.projectColor }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-sm">{row.projectName}</span>
                <span className="text-[11px] text-text-3">
                  {row.lastSubmittedAt
                    ? `Last ${formatDistanceToNow(row.lastSubmittedAt, { addSuffix: true })}`
                    : "Never submitted"}
                </span>
                <Badge variant={row.overdue ? "danger" : "success"} size="sm">
                  {row.overdue ? "Due" : "Up to date"}
                </Badge>
              </li>
            ))}
          </ul>

          <ContextSubmitForm
            projects={projects
              .filter((project) => eligibleProjectIds.has(project.id))
              .map((p) => ({ id: p.id, name: p.name }))}
          />
        </section>
      ) : (
        <EmptyState
          title="No context submissions expected"
          description="Only developers and leads on a project submit context files."
        />
      )}

      {isOrgAdmin(viewer.orgRole) && others.length > 0 ? (
        <section>
          <h2 className="mb-1 text-sm font-medium text-text-2">Everyone else</h2>
          <p className="mb-3 text-[11px] text-text-3">
            {overdueCount > 0
              ? `${overdueCount} submission${overdueCount === 1 ? "" : "s"} outstanding.`
              : "Everyone is up to date."}
          </p>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {others.map((row) => (
              <li
                key={`${row.projectId}:${row.userId}`}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <Avatar name={row.userName} email={row.userEmail} size="xs" />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {row.userName ?? row.userEmail}
                </span>
                <span className="hidden min-w-0 flex-1 truncate text-xs text-text-3 sm:block">
                  {row.projectName}
                </span>
                <span className="text-[11px] text-text-3">
                  {row.daysSince === null
                    ? "Never"
                    : `${row.daysSince}d ago`}
                </span>
                <Badge variant={row.overdue ? "danger" : "neutral"} size="sm">
                  {row.overdue ? "Due" : "OK"}
                </Badge>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-8" aria-labelledby="context-history">
        <h2 id="context-history" className="mb-3 text-sm font-medium text-text-2">
          Recent submissions
        </h2>
        {history.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-text-3">
            Submitted context snapshots will appear here.
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {history.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/context/${item.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2"
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.project.color }} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.project.name}</span>
                    <span className="block truncate text-[11px] text-text-3">
                      {item.user.name ?? item.user.email} · {formatDistanceToNow(item.submittedAt, { addSuffix: true })}
                    </span>
                  </span>
                  <Badge variant="neutral" size="sm">{item.previousId ? "Compare" : "First"}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
