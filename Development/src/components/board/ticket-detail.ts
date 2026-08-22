"use server";

/**
 * Read-only loader for the ticket dialog.
 *
 * The board payload is deliberately lean — no description, comments or pull
 * requests — because it is fetched 500 rows at a time. Those three only matter
 * once someone actually opens a ticket, so they are pulled on demand here.
 *
 * This is board-view plumbing rather than a domain mutation, which is why it
 * sits with the board instead of in `src/lib/actions/`.
 */
import { AccessError, getViewer } from "@/lib/access";
import { getTicket } from "@/lib/queries";

type TicketRow = NonNullable<Awaited<ReturnType<typeof getTicket>>>;

/** Derived so the GitHub webhook backfill cannot widen the enum behind our back. */
export type PrState = TicketRow["pullRequests"][number]["state"];

export type TicketPr = {
  id: string;
  url: string;
  number: number | null;
  title: string | null;
  state: PrState;
};

/**
 * Shaped by hand rather than derived, because `addComment` returns a narrower
 * author (no avatarUrl) and the optimistic path has to build one of these too.
 */
export type TicketComment = {
  id: string;
  body: string;
  createdAt: Date;
  author: {
    id: string;
    name: string | null;
    email: string;
    avatarUrl?: string | null;
  } | null;
};

export type TicketDetail = {
  id: string;
  description: string | null;
  sprintId: string | null;
  assigneeId: string | null;
  comments: TicketComment[];
  pullRequests: TicketPr[];
};

export type TicketDetailResult =
  | { ok: true; data: TicketDetail }
  | { ok: false; error: string };

export async function loadTicketDetail(ticketId: string): Promise<TicketDetailResult> {
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "You must be signed in" };

    const ticket = await getTicket(ticketId, viewer);
    // Same message for missing and forbidden — never confirm a ticket exists.
    if (!ticket) return { ok: false, error: "Ticket not found" };

    return {
      ok: true,
      data: {
        id: ticket.id,
        description: ticket.description,
        sprintId: ticket.sprintId,
        assigneeId: ticket.assigneeId,
        comments: ticket.comments.map((c) => ({
          id: c.id,
          body: c.body,
          createdAt: c.createdAt,
          author: c.author,
        })),
        pullRequests: ticket.pullRequests.map((pr) => ({
          id: pr.id,
          url: pr.url,
          number: pr.number,
          title: pr.title,
          state: pr.state,
        })),
      },
    };
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: "Ticket not found" };
    console.error(err);
    return { ok: false, error: "Something went wrong" };
  }
}
