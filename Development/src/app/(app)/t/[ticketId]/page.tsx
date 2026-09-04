import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { getViewer } from "@/lib/access";
import { getTicket } from "@/lib/queries";
import { isPastDueDate } from "@/lib/dates";
import { Avatar, Badge } from "@/components/ui";
import { TicketActions, TicketStatusControl } from "./ticket-actions";

const SEVERITY_VARIANT = {
  BLOCKER: "danger",
  CRITICAL: "danger",
  MAJOR: "warning",
  MINOR: "neutral",
  TRIVIAL: "neutral",
} as const;

const PRIORITY_VARIANT = {
  URGENT: "danger",
  HIGH: "warning",
  MEDIUM: "neutral",
  LOW: "neutral",
} as const;

// Typed manually rather than via the generated `PageProps<"/t/[ticketId]">`,
// because those types only exist after the route has been built once.
export default async function TicketPage({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const { ticketId } = await params;

  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // getTicket scopes to the viewer's org and re-checks project access, so an
  // unauthorised id is indistinguishable from a missing one.
  const ticket = await getTicket(ticketId, viewer).catch(() => null);
  if (!ticket) notFound();

  const overdue = ticket.dueDate && !ticket.closedAt && isPastDueDate(ticket.dueDate);

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8 lg:px-8">
      {/* Named, because the shell already contributes a nav landmark. */}
      <nav aria-label="Breadcrumb" className="mb-4 flex items-center gap-2 text-sm text-text-2">
        <Link href={`/p/${ticket.project.id}`} className="flex items-center gap-1.5 hover:text-text">
          <span
            className="size-2 rounded-full"
            style={{ backgroundColor: ticket.project.color }}
            aria-hidden="true"
          />
          {ticket.project.name}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono text-xs">{ticket.key}</span>
      </nav>

      <header className="mb-6">
        <h1 className="text-xl font-semibold">{ticket.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Badge variant="neutral" size="sm">{ticket.type}</Badge>
          <Badge variant={PRIORITY_VARIANT[ticket.priority]} size="sm">
            {ticket.priority}
          </Badge>
          {ticket.severity ? (
            <Badge variant={SEVERITY_VARIANT[ticket.severity]} size="sm">
              Severity: {ticket.severity}
            </Badge>
          ) : null}
          {ticket.size ? <Badge variant="neutral" size="sm">{ticket.size}</Badge> : null}
          {ticket.closedAt ? <Badge variant="success" size="sm">Closed</Badge> : null}
          {ticket.labels.map((l) => (
            <span
              key={l.id}
              className="rounded px-1.5 py-0.5 text-[11px]"
              style={{ backgroundColor: `${l.color}22`, color: l.color }}
            >
              {l.name}
            </span>
          ))}
        </div>
        <div className="mt-4">
          <TicketStatusControl
            ticketId={ticket.id}
            currentColumnId={ticket.columnId}
            columns={ticket.project.columns}
            canWrite={ticket.canWrite}
          />
        </div>
      </header>

      <dl className="mb-6 grid grid-cols-2 gap-4 rounded-lg border border-border bg-surface p-4 sm:grid-cols-4">
        <Field label="Assignee">
          {ticket.assignee ? (
            <span className="flex items-center gap-1.5">
              <Avatar name={ticket.assignee.name} email={ticket.assignee.email} size="xs" />
              <span className="truncate text-sm">
                {ticket.assignee.name ?? ticket.assignee.email}
              </span>
            </span>
          ) : (
            <span className="text-sm text-text-3">Unassigned</span>
          )}
        </Field>
        <Field label="Reporter">
          <span className="truncate text-sm">
            {ticket.reporter?.name ?? ticket.reporter?.email ?? "—"}
          </span>
        </Field>
        <Field label="Due">
          <span className={`text-sm ${overdue ? "text-danger" : ""}`}>
            {ticket.dueDate ? ticket.dueDate.toLocaleDateString() : "—"}
          </span>
        </Field>
        <Field label="Sprint">
          <span className="truncate text-sm">{ticket.sprint?.name ?? "—"}</span>
        </Field>
      </dl>

      {ticket.description ? (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-medium text-text-2">Description</h2>
          <p className="whitespace-pre-wrap rounded-lg border border-border bg-surface p-4 text-sm leading-relaxed">
            {ticket.description}
          </p>
        </section>
      ) : null}

      {ticket.subtasks.length > 0 ? (
        <section className="mb-6">
          <h2 className="mb-2 text-sm font-medium text-text-2">Subtasks</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {ticket.subtasks.map((s) => (
              <li key={s.id}>
                <Link href={`/t/${s.id}`} className="flex items-center gap-2 px-3 py-2 hover:bg-surface-2">
                  <span className="font-mono text-[11px] text-text-3">{s.key}</span>
                  <span className={`text-sm ${s.closedAt ? "text-text-3 line-through" : ""}`}>
                    {s.title}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <TicketActions
        ticketId={ticket.id}
        pullRequests={ticket.pullRequests.map((pr) => ({
          id: pr.id,
          url: pr.url,
          number: pr.number,
          title: pr.title,
          state: pr.state,
        }))}
        comments={ticket.comments.map((c) => ({
          id: c.id,
          body: c.body,
          createdAt: c.createdAt.toISOString(),
          authorName: c.author?.name ?? null,
          authorEmail: c.author?.email ?? null,
        }))}
      />

      <p className="mt-8 text-[11px] text-text-3">
        Created {formatDistanceToNow(ticket.createdAt, { addSuffix: true })}
        {" · "}Last activity {formatDistanceToNow(ticket.lastActivityAt, { addSuffix: true })}
      </p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-[11px] uppercase tracking-wide text-text-3">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}
