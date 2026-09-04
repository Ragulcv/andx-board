import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/access";
import { getMyWork } from "@/lib/queries";
import { isPastDueDate } from "@/lib/dates";
import { Badge, EmptyState } from "@/components/ui";
import { NotificationList } from "./notification-list";

export const metadata = { title: "My work" };

type MyTicket = Awaited<ReturnType<typeof getMyWork>>[number];

export default async function MyWorkPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const [work, notifications] = await Promise.all([
    getMyWork(viewer),
    // Scoped to the viewer's own id — notifications are never shared.
    db.notification.findMany({
      where: { userId: viewer.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        linkUrl: true,
        readAt: true,
        createdAt: true,
      },
    }),
  ]);

  // getMyWork already sorts by due date, so grouping in encounter order puts the
  // most urgent project at the top without a second sort.
  const groups: { id: string; name: string; color: string; tickets: MyTicket[] }[] = [];
  const byId = new Map<string, (typeof groups)[number]>();
  for (const ticket of work) {
    let group = byId.get(ticket.project.id);
    if (!group) {
      group = {
        id: ticket.project.id,
        name: ticket.project.name,
        color: ticket.project.color,
        tickets: [],
      };
      byId.set(group.id, group);
      groups.push(group);
    }
    group.tickets.push(ticket);
  }

  const now = new Date();
  const overdueCount = work.filter((t) => t.dueDate && isPastDueDate(t.dueDate, now)).length;

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-8">
        <h1 className="text-xl font-semibold">My work</h1>
        <p className="mt-1 text-sm text-text-2">
          {work.length === 0
            ? "Nothing open is assigned to you."
            : `${work.length} open ${work.length === 1 ? "ticket" : "tickets"}${
                overdueCount > 0 ? `, ${overdueCount} overdue` : ""
              }.`}
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        <section aria-labelledby="assigned">
          <h2 id="assigned" className="mb-3 text-sm font-medium text-text-2">
            Assigned to you
          </h2>

          {groups.length === 0 ? (
            <EmptyState
              title="Nothing assigned"
              description="Work assigned to you shows up here, soonest due first."
            />
          ) : (
            <div className="space-y-6">
              {groups.map((group) => (
                <div key={group.id}>
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: group.color }}
                      aria-hidden="true"
                    />
                    <Link
                      href={`/p/${group.id}`}
                      className="text-sm font-medium hover:underline"
                    >
                      {group.name}
                    </Link>
                    <span className="text-xs text-text-3">{group.tickets.length}</span>
                  </div>

                  <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
                    {group.tickets.map((ticket) => {
                      const overdue = ticket.dueDate !== null && isPastDueDate(ticket.dueDate, now);
                      return (
                        <li key={ticket.id}>
                          <Link
                            href={`/t/${ticket.id}`}
                            className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-surface-2 sm:flex"
                          >
                            <span className="shrink-0 font-mono text-[11px] text-text-3">
                              {ticket.key}
                            </span>
                            <span className="min-w-0 truncate text-sm sm:flex-1">
                              {ticket.title}
                            </span>
                            {ticket.dueDate ? (
                              overdue ? (
                                <Badge variant="danger" size="sm" className="col-start-2 justify-self-start sm:col-auto">
                                  Overdue{" "}
                                  {ticket.dueDate.toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </Badge>
                              ) : (
                                <span className="col-start-2 shrink-0 text-[11px] text-text-3 sm:col-auto">
                                  {ticket.dueDate.toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </span>
                              )
                            ) : (
                              <span className="col-start-2 shrink-0 text-[11px] text-text-3 sm:col-auto">
                                No due date
                              </span>
                            )}
                            <Badge variant="neutral" size="sm" className="col-start-2 justify-self-start sm:col-auto">
                              {ticket.column.name}
                            </Badge>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        <NotificationList
          notifications={notifications.map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            linkUrl: n.linkUrl,
            read: n.readAt !== null,
            createdAt: n.createdAt.toISOString(),
          }))}
        />
      </div>
    </div>
  );
}
