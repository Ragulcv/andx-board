"use client";

import { useId, useMemo, useState, useTransition } from "react";
import {
  Button,
  EmptyState,
  Select,
  TabPanel,
  Tabs,
  useToast,
} from "@/components/ui";
import { createTicket, moveTickets } from "@/lib/actions/tickets";
import { cn } from "@/lib/cn";
import { PlusIcon, SearchIcon } from "./icons";
import { Kanban } from "./Kanban";
import { ListView } from "./ListView";
import { TicketDialog } from "./TicketDialog";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  TICKET_TYPES,
  TYPE_LABEL,
  memberLabel,
  type BoardColumn,
  type BoardLabel,
  type BoardMember,
  type BoardSprint,
  type BoardTicket,
  type TicketMove,
} from "./types";

type View = "kanban" | "list";

type DialogState =
  | { mode: "create"; columnId: string }
  | { mode: "edit"; ticketId: string }
  | null;

export interface BoardProps {
  projectId: string;
  columns: BoardColumn[];
  tickets: BoardTicket[];
  labels: BoardLabel[];
  members: BoardMember[];
  sprints: BoardSprint[];
  /**
   * Resolved on the server from `canWrite(access)`. The access helpers reach for
   * Prisma and NextAuth at module scope, so they can never cross into a client
   * bundle — the answer travels instead of the check.
   */
  canWrite: boolean;
  viewer: { id: string; name: string | null; email: string };
}

// The root layout provides the single ToastProvider for the whole app, so the
// board must not nest another — two stacks would render toasts twice over.
export function Board(props: BoardProps) {
  return <BoardInner {...props} />;
}

function BoardInner({
  projectId,
  columns,
  tickets: serverTickets,
  labels,
  members,
  sprints,
  canWrite,
  viewer,
}: BoardProps) {
  const { toast } = useToast();
  const idPrefix = useId();
  const [, startTransition] = useTransition();

  const [tickets, setTickets] = useState<BoardTicket[]>(serverTickets);

  // A router refresh can change existing rows without changing their IDs. A
  // guarded render-time reset preserves optimistic state between refreshes but
  // accepts every genuinely new server snapshot.
  const serverVersion = JSON.stringify(serverTickets);
  const [lastServerVersion, setLastServerVersion] = useState(serverVersion);
  if (serverVersion !== lastServerVersion) {
    setLastServerVersion(serverVersion);
    setTickets(serverTickets);
  }

  const [view, setView] = useState<View>("kanban");
  const [dialog, setDialog] = useState<DialogState>(null);

  const [query, setQuery] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [labelFilter, setLabelFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const filtersActive = Boolean(
    query.trim() || assigneeFilter || labelFilter || typeFilter || priorityFilter,
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tickets.filter((t) => {
      if (needle) {
        const haystack = `${t.title} ${t.key} ${t.description ?? ""}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      if (assigneeFilter && t.assignee?.id !== assigneeFilter) return false;
      if (labelFilter && !t.labels.some((l) => l.id === labelFilter)) return false;
      if (typeFilter && t.type !== typeFilter) return false;
      if (priorityFilter && t.priority !== priorityFilter) return false;
      return true;
    });
  }, [tickets, query, assigneeFilter, labelFilter, typeFilter, priorityFilter]);

  function clearFilters() {
    setQuery("");
    setAssigneeFilter("");
    setLabelFilter("");
    setTypeFilter("");
    setPriorityFilter("");
  }

  function handleReorder(next: BoardTicket[], moves: TicketMove[]) {
    const snapshot = tickets;
    setTickets(next);
    startTransition(async () => {
      const res = await moveTickets({ projectId, moves });
      if (!res.ok) {
        setTickets(snapshot);
        toast("Could not move that card", { variant: "error", description: res.error });
      }
    });
  }

  function handleQuickAdd(columnId: string, title: string) {
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // Server-side, a new ticket lands at the top of its column; match that here
    // so the card does not jump when the real row arrives.
    const topOrder = tickets
      .filter((t) => t.columnId === columnId)
      .reduce((min, t) => Math.min(min, t.order), 0);

    const optimistic: BoardTicket = {
      id: tempId,
      key: "",
      title,
      description: null,
      type: "TASK",
      priority: "MEDIUM",
      severity: null,
      size: null,
      columnId,
      order: topOrder - 1000,
      dueDate: null,
      closedAt: null,
      lastActivityAt: new Date(),
      assignee: null,
      labels: [],
      _count: { comments: 0, subtasks: 0, pullRequests: 0 },
    };

    setTickets((prev) => [...prev, optimistic]);

    startTransition(async () => {
      const res = await createTicket({ projectId, columnId, title });
      if (!res.ok) {
        setTickets((prev) => prev.filter((t) => t.id !== tempId));
        toast("Could not create that ticket", { variant: "error", description: res.error });
        return;
      }
      setTickets((prev) =>
        prev.map((t) => (t.id === tempId ? { ...t, id: res.data.id, key: res.data.key } : t)),
      );
    });
  }

  function handleCreated(ticket: BoardTicket) {
    const topOrder = tickets
      .filter((t) => t.columnId === ticket.columnId)
      .reduce((min, t) => Math.min(min, t.order), 0);
    setTickets((prev) => [...prev, { ...ticket, order: topOrder - 1000 }]);
  }

  function handleUpdated(ticket: BoardTicket) {
    setTickets((prev) => prev.map((t) => (t.id === ticket.id ? { ...t, ...ticket } : t)));
  }

  function handleDeleted(ticketId: string) {
    setTickets((prev) => prev.filter((t) => t.id !== ticketId));
  }

  const openTicket = dialog?.mode === "edit" ? tickets.find((t) => t.id === dialog.ticketId) : null;
  const defaultColumnId = dialog?.mode === "create" ? dialog.columnId : (columns[0]?.id ?? "");

  const filterSelectClass = "w-[calc(50%-0.25rem)] min-w-0 sm:w-[9.5rem]";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          idPrefix={idPrefix}
          label="Board views"
          value={view}
          onChange={(v) => setView(v as View)}
          tabs={[
            { value: "kanban", label: "Kanban" },
            { value: "list", label: "List", count: filtered.length },
          ]}
        />
        {canWrite && columns.length > 0 ? (
          <Button
            size="sm"
            variant="primary"
            className="ml-auto shrink-0"
            leadingIcon={<PlusIcon />}
            onClick={() => setDialog({ mode: "create", columnId: columns[0].id })}
          >
            New ticket
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="relative w-full sm:min-w-[12rem] sm:flex-1">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-3" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, key or description"
            aria-label="Search tickets"
            className={cn(
              "h-11 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-base text-text sm:h-9 sm:text-sm",
              "placeholder:text-text-3 transition-colors hover:border-border-strong",
            )}
          />
        </div>

        <Select
          aria-label="Filter by assignee"
          containerClassName={filterSelectClass}
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
        >
          <option value="">Anyone</option>
          {members.map((m) => (
            <option key={m.user.id} value={m.user.id}>
              {memberLabel(m.user)}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by label"
          containerClassName={filterSelectClass}
          value={labelFilter}
          onChange={(e) => setLabelFilter(e.target.value)}
        >
          <option value="">Any label</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by type"
          containerClassName={filterSelectClass}
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
        >
          <option value="">Any type</option>
          {TICKET_TYPES.map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by priority"
          containerClassName={filterSelectClass}
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
        >
          <option value="">Any priority</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </Select>

        {filtersActive ? (
          <Button size="sm" variant="ghost" onClick={clearFilters}>
            Clear
          </Button>
        ) : null}
      </div>

      {columns.length === 0 ? (
        <EmptyState
          title="This project has no columns yet"
          description="A project lead needs to add columns before work can be tracked here."
        />
      ) : (
        <>
          <TabPanel idPrefix={idPrefix} value="kanban" active={view === "kanban"}>
            <Kanban
              columns={columns}
              tickets={filtered}
              allTickets={tickets}
              canWrite={canWrite}
              filtered={filtersActive}
              onOpen={(t) => setDialog({ mode: "edit", ticketId: t.id })}
              onReorder={handleReorder}
              onQuickAdd={handleQuickAdd}
            />
          </TabPanel>

          <TabPanel idPrefix={idPrefix} value="list" active={view === "list"}>
            <ListView
              columns={columns}
              tickets={filtered}
              onOpen={(t) => setDialog({ mode: "edit", ticketId: t.id })}
            />
          </TabPanel>
        </>
      )}

      {dialog && (dialog.mode === "create" || openTicket) ? (
        <TicketDialog
          key={dialog.mode === "edit" ? dialog.ticketId : "create"}
          mode={dialog.mode}
          ticket={openTicket ?? null}
          defaultColumnId={defaultColumnId}
          projectId={projectId}
          columns={columns}
          labels={labels}
          members={members}
          sprints={sprints}
          canWrite={canWrite}
          viewer={viewer}
          onClose={() => setDialog(null)}
          onCreated={handleCreated}
          onUpdated={handleUpdated}
          onDeleted={handleDeleted}
        />
      ) : null}
    </div>
  );
}

export default Board;
