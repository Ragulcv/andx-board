"use client";

import { format } from "date-fns";
import { Avatar, Badge } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  CalendarIcon,
  CommentIcon,
  PriorityIcon,
  PullRequestIcon,
  SubtaskIcon,
  TicketTypeIcon,
} from "./icons";
import {
  PRIORITY_LABEL,
  SEVERITY_LABEL,
  TYPE_LABEL,
  isOverdue,
  type BoardTicket,
  type Severity,
} from "./types";

/**
 * Severity is the only loud thing on a card. BLOCKER and CRITICAL get the danger
 * tone; MAJOR warns; MINOR and TRIVIAL stay neutral so a board full of small
 * bugs does not read as a board on fire.
 */
const SEVERITY_VARIANT: Record<Severity, "danger" | "warning" | "neutral"> = {
  BLOCKER: "danger",
  CRITICAL: "danger",
  MAJOR: "warning",
  MINOR: "neutral",
  TRIVIAL: "neutral",
};

function Counter({
  icon,
  value,
  label,
}: {
  icon: React.ReactNode;
  value: number;
  label: string;
}) {
  if (value <= 0) return null;
  return (
    <span className="inline-flex items-center gap-0.5 text-text-3" title={`${value} ${label}`}>
      {icon}
      <span className="text-[11px] tabular-nums">{value}</span>
    </span>
  );
}

export interface TicketCardProps {
  ticket: BoardTicket;
  /** Reads as pending while an optimistic create is still in flight. */
  pending?: boolean;
  className?: string;
}

/**
 * Pure presentation. The drag wrapper and the click target live in Kanban and
 * ListView so this element stays cheap — it is the most-repeated node in the app.
 */
export function TicketCard({ ticket, pending = false, className }: TicketCardProps) {
  const overdue = isOverdue(ticket);
  const counts = ticket._count;

  return (
    <div className={cn("flex flex-col gap-2", pending && "opacity-60", className)}>
      <div className="flex items-center gap-1.5">
        <span title={TYPE_LABEL[ticket.type]} className="inline-flex shrink-0">
          <TicketTypeIcon type={ticket.type} />
          <span className="sr-only">{TYPE_LABEL[ticket.type]}</span>
        </span>
        <span className="font-mono text-[11px] tracking-tight text-text-3">
          {ticket.key || "…"}
        </span>
        <span className="ml-auto inline-flex shrink-0" title={`${PRIORITY_LABEL[ticket.priority]} priority`}>
          <PriorityIcon priority={ticket.priority} />
          <span className="sr-only">{PRIORITY_LABEL[ticket.priority]} priority</span>
        </span>
      </div>

      <p className="text-sm leading-snug text-text">{ticket.title}</p>

      {ticket.severity || ticket.labels.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          {ticket.severity ? (
            <Badge variant={SEVERITY_VARIANT[ticket.severity]} size="sm">
              {SEVERITY_LABEL[ticket.severity]}
            </Badge>
          ) : null}
          {ticket.labels.map((label) => (
            <span
              key={label.id}
              className="inline-flex max-w-[10rem] items-center gap-1 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-text-2"
            >
              {/* The dot carries the label's own colour so the chip body stays token-only. */}
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: label.color }}
              />
              <span className="truncate">{label.name}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-2.5">
        {ticket.dueDate ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[11px]",
              overdue ? "font-medium text-danger" : "text-text-3",
            )}
            title={overdue ? "Overdue" : "Due date"}
          >
            <CalendarIcon />
            {format(new Date(ticket.dueDate), "d MMM")}
          </span>
        ) : null}

        <Counter icon={<CommentIcon />} value={counts.comments} label="comments" />
        <Counter icon={<PullRequestIcon />} value={counts.pullRequests} label="pull requests" />
        <Counter icon={<SubtaskIcon />} value={counts.subtasks} label="subtasks" />

        {ticket.assignee ? (
          <Avatar
            className="ml-auto"
            size="xs"
            name={ticket.assignee.name}
            email={ticket.assignee.email}
            src={ticket.assignee.avatarUrl}
          />
        ) : null}
      </div>
    </div>
  );
}

export default TicketCard;
