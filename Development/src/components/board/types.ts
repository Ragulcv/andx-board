/**
 * Board prop types are derived from the query layer instead of restated, so a
 * change to what `getBoard` selects breaks compilation here rather than drifting
 * silently into a runtime `undefined`.
 *
 * `import type` keeps the server-only query module out of the client bundle.
 */
import type { getBoard } from "@/lib/queries";
import { isPastDueDate } from "@/lib/dates";

export type BoardData = Awaited<ReturnType<typeof getBoard>>;

export type BoardProject = BoardData["project"];
export type BoardColumn = BoardData["columns"][number];
export type BoardLabel = BoardData["labels"][number];
export type BoardMember = BoardData["members"][number];
export type BoardSprint = BoardData["sprints"][number];

/**
 * Cards carry no description — `getBoard` keeps the payload small on purpose.
 * The dialog loads it on open and we keep it on the local record afterwards so
 * search can reach it without a second round trip.
 */
export type BoardTicket = BoardData["tickets"][number] & {
  description?: string | null;
};

export type TicketType = BoardTicket["type"];
export type Priority = BoardTicket["priority"];
export type Severity = NonNullable<BoardTicket["severity"]>;
export type TicketSize = NonNullable<BoardTicket["size"]>;
export type ColumnCategory = BoardColumn["category"];

/** One entry of the `moveTickets` payload. */
export type TicketMove = { ticketId: string; columnId: string; order: number };

export const TICKET_TYPES = ["TASK", "BUG", "CHORE"] as const satisfies readonly TicketType[];
export const PRIORITIES = ["URGENT", "HIGH", "MEDIUM", "LOW"] as const satisfies readonly Priority[];
export const SEVERITIES = [
  "BLOCKER",
  "CRITICAL",
  "MAJOR",
  "MINOR",
  "TRIVIAL",
] as const satisfies readonly Severity[];
export const SIZES = ["S", "M", "L", "XL"] as const satisfies readonly TicketSize[];

export const TYPE_LABEL: Record<TicketType, string> = {
  TASK: "Task",
  BUG: "Bug",
  CHORE: "Chore",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  URGENT: "Urgent",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  BLOCKER: "Blocker",
  CRITICAL: "Critical",
  MAJOR: "Major",
  MINOR: "Minor",
  TRIVIAL: "Trivial",
};

export const SIZE_LABEL: Record<TicketSize, string> = {
  S: "S",
  M: "M",
  L: "L",
  XL: "XL",
};

/** Sort ranks: most urgent / most severe first. */
export const PRIORITY_RANK: Record<Priority, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

export const SEVERITY_RANK: Record<Severity, number> = {
  BLOCKER: 0,
  CRITICAL: 1,
  MAJOR: 2,
  MINOR: 3,
  TRIVIAL: 4,
};

/** Overdue only counts while the ticket is still open — closed work is not late. */
export function isOverdue(ticket: Pick<BoardTicket, "dueDate" | "closedAt">): boolean {
  if (!ticket.dueDate || ticket.closedAt) return false;
  return isPastDueDate(ticket.dueDate);
}

export function memberLabel(user: BoardMember["user"]): string {
  return user.name?.trim() || user.email;
}
