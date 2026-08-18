"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { Avatar, Badge, EmptyState } from "@/components/ui";
import { cn } from "@/lib/cn";
import { CalendarIcon, PriorityIcon, SortIcon, TicketTypeIcon } from "./icons";
import {
  PRIORITY_LABEL,
  PRIORITY_RANK,
  SEVERITY_LABEL,
  SIZE_LABEL,
  TYPE_LABEL,
  isOverdue,
  memberLabel,
  type BoardColumn,
  type BoardTicket,
  type Severity,
} from "./types";

type SortKey = "title" | "priority" | "due" | "status";
type SortDir = "asc" | "desc";

const SEVERITY_VARIANT: Record<Severity, "danger" | "warning" | "neutral"> = {
  BLOCKER: "danger",
  CRITICAL: "danger",
  MAJOR: "warning",
  MINOR: "neutral",
  TRIVIAL: "neutral",
};

/** Undated work sorts last in either direction — "no date" is not "far future". */
const NO_DUE = Number.POSITIVE_INFINITY;

function LabelChips({ labels }: { labels: BoardTicket["labels"] }) {
  if (labels.length === 0) return <span className="text-text-3">—</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <span
          key={label.id}
          className="inline-flex max-w-[8rem] items-center gap-1 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-text-2"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: label.color }}
          />
          <span className="truncate">{label.name}</span>
        </span>
      ))}
    </span>
  );
}

function DueCell({ ticket }: { ticket: BoardTicket }) {
  if (!ticket.dueDate) return <span className="text-text-3">—</span>;
  const overdue = isOverdue(ticket);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap",
        overdue ? "font-medium text-danger" : "text-text-2",
      )}
    >
      <CalendarIcon />
      {format(new Date(ticket.dueDate), "d MMM yyyy")}
    </span>
  );
}

function AssigneeCell({ ticket }: { ticket: BoardTicket }) {
  if (!ticket.assignee) return <span className="text-text-3">Unassigned</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Avatar
        size="xs"
        name={ticket.assignee.name}
        email={ticket.assignee.email}
        src={ticket.assignee.avatarUrl}
      />
      <span className="truncate text-text-2">{memberLabel(ticket.assignee)}</span>
    </span>
  );
}

function SortHeader({
  column,
  label,
  active,
  dir,
  onToggle,
}: {
  column: SortKey;
  label: string;
  active: boolean;
  dir: SortDir;
  onToggle: (key: SortKey) => void;
}) {
  return (
    <th
      scope="col"
      // aria-sort belongs on the header cell, not on the control inside it.
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className="px-3 py-2 text-left font-medium"
    >
      <button
        type="button"
        onClick={() => onToggle(column)}
        className={cn(
          "inline-flex items-center gap-1 rounded transition-colors hover:text-text",
          active ? "text-text" : "text-text-3",
        )}
      >
        {label}
        {active ? <SortIcon dir={dir} /> : null}
      </button>
    </th>
  );
}

export interface ListViewProps {
  columns: readonly BoardColumn[];
  tickets: readonly BoardTicket[];
  onOpen: (ticket: BoardTicket) => void;
}

export function ListView({ columns, tickets, onOpen }: ListViewProps) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: "status",
    dir: "asc",
  });

  const columnById = useMemo(
    () => new Map(columns.map((c, index) => [c.id, { ...c, index }])),
    [columns],
  );

  const rows = useMemo(() => {
    const factor = sort.dir === "asc" ? 1 : -1;
    const rank = (ticket: BoardTicket) => columnById.get(ticket.columnId)?.index ?? 999;

    return [...tickets].sort((a, b) => {
      switch (sort.key) {
        case "title":
          return factor * a.title.localeCompare(b.title);
        case "priority":
          return factor * (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
        case "due": {
          const av = a.dueDate ? new Date(a.dueDate).getTime() : NO_DUE;
          const bv = b.dueDate ? new Date(b.dueDate).getTime() : NO_DUE;
          if (av === bv) return 0;
          if (av === NO_DUE) return 1;
          if (bv === NO_DUE) return -1;
          return factor * (av - bv);
        }
        case "status":
        default:
          return factor * (rank(a) - rank(b)) || a.order - b.order;
      }
    });
  }, [tickets, sort, columnById]);

  function toggle(key: SortKey) {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" },
    );
  }

  const sortHeader = (key: SortKey, label: string) => (
    <SortHeader
      column={key}
      label={label}
      active={sort.key === key}
      dir={sort.dir}
      onToggle={toggle}
    />
  );

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No tickets match"
        description="Try clearing a filter or widening the search."
      />
    );
  }

  return (
    <div>
      {/* Table for pointer-sized screens; the same rows collapse to cards below sm. */}
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface sm:block">
        <table className="w-full text-sm">
          <caption className="sr-only">Tickets in this project</caption>
          <thead className="border-b border-border text-xs uppercase tracking-wide text-text-3">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Key
              </th>
              {sortHeader("title", "Title")}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Type
              </th>
              {sortHeader("status", "Status")}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Assignee
              </th>
              {sortHeader("priority", "Priority")}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Severity
              </th>
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Size
              </th>
              {sortHeader("due", "Due")}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Labels
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((ticket) => (
              // The row is a convenience click target; the title cell holds the
              // real control so the table keeps its row semantics for screen readers.
              <tr
                key={ticket.id}
                onClick={() => onOpen(ticket)}
                className="cursor-pointer border-b border-border last:border-0 transition-colors hover:bg-surface-2"
              >
                <td className="px-3 py-2 font-mono text-xs text-text-3">{ticket.key || "…"}</td>
                <td className="max-w-xs px-3 py-2 text-text">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpen(ticket);
                    }}
                    aria-label={`Open ${ticket.key || "ticket"}: ${ticket.title}`}
                    className="line-clamp-2 text-left hover:text-accent"
                  >
                    {ticket.title}
                  </button>
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1.5 text-text-2">
                    <TicketTypeIcon type={ticket.type} />
                    {TYPE_LABEL[ticket.type]}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-text-2">
                  {columnById.get(ticket.columnId)?.name ?? "—"}
                </td>
                <td className="px-3 py-2">
                  <AssigneeCell ticket={ticket} />
                </td>
                <td className="px-3 py-2">
                  <span className="inline-flex items-center gap-1 text-text-2">
                    <PriorityIcon priority={ticket.priority} />
                    {PRIORITY_LABEL[ticket.priority]}
                  </span>
                </td>
                <td className="px-3 py-2">
                  {ticket.severity ? (
                    <Badge variant={SEVERITY_VARIANT[ticket.severity]} size="sm">
                      {SEVERITY_LABEL[ticket.severity]}
                    </Badge>
                  ) : (
                    <span className="text-text-3">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-text-2">
                  {ticket.size ? SIZE_LABEL[ticket.size] : <span className="text-text-3">—</span>}
                </td>
                <td className="px-3 py-2">
                  <DueCell ticket={ticket} />
                </td>
                <td className="px-3 py-2">
                  <LabelChips labels={ticket.labels} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col gap-2 sm:hidden">
        {rows.map((ticket) => (
          <button
            key={ticket.id}
            type="button"
            onClick={() => onOpen(ticket)}
            aria-label={`Open ${ticket.key || "ticket"}: ${ticket.title}`}
            className="rounded-xl border border-border bg-surface p-3 text-left transition-colors hover:border-border-strong"
          >
            <div className="flex items-center gap-1.5">
              <TicketTypeIcon type={ticket.type} />
              <span className="font-mono text-[11px] text-text-3">{ticket.key || "…"}</span>
              <span className="ml-auto text-[11px] text-text-3">
                {columnById.get(ticket.columnId)?.name ?? "—"}
              </span>
            </div>
            <p className="mt-1 text-sm leading-snug text-text">{ticket.title}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 text-text-2">
                <PriorityIcon priority={ticket.priority} />
                {PRIORITY_LABEL[ticket.priority]}
              </span>
              {ticket.severity ? (
                <Badge variant={SEVERITY_VARIANT[ticket.severity]} size="sm">
                  {SEVERITY_LABEL[ticket.severity]}
                </Badge>
              ) : null}
              {ticket.size ? <span className="text-text-3">Size {SIZE_LABEL[ticket.size]}</span> : null}
              <DueCell ticket={ticket} />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <AssigneeCell ticket={ticket} />
              <span className="ml-auto">
                <LabelChips labels={ticket.labels} />
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export default ListView;
