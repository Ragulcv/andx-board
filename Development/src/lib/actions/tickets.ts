"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  hideExistence,
  requireProjectWrite,
  requireTicketWrite,
  requireViewer,
} from "@/lib/access";
import { logActivity, notify } from "@/lib/activity";
import { nextTicketKey } from "@/lib/projects";
import { sendTicketAssignedEmail } from "@/lib/mail";
import { appUrl } from "@/lib/app-url";
import {
  ColumnCategory,
  Priority,
  Severity,
  TicketSize,
  TicketType,
} from "@/generated/prisma";

export type ActionResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; error: string };

async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as ActionResult<T>;
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    // The schemas above carry field-level messages ("Title is required"); without
    // this branch every one of them reached the user as "Something went wrong".
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Check the form" };
    }
    console.error(err);
    return { ok: false, error: "Something went wrong" };
  }
}

/**
 * Assert a column belongs to the project being written to. Without this, a
 * client could move a ticket into another project's column.
 */
async function assertColumnInProject(columnId: string, projectId: string) {
  const column = await db.column.findFirst({
    where: { id: columnId, projectId },
    select: { id: true, category: true },
  });
  if (!column) throw new AccessError("Unknown column");
  return column;
}

/**
 * Assert every label belongs to the project being written to.
 *
 * Labels are project-scoped rows, but the relation to a ticket is not. Without
 * this a member could connect another project's label to their own ticket, which
 * both writes across a project boundary and renders that label's name and colour
 * back to someone who may not see the project it came from.
 */
async function assertLabelsInProject(labelIds: string[], projectId: string) {
  if (labelIds.length === 0) return;
  const ids = [...new Set(labelIds)];
  const found = await db.label.count({ where: { id: { in: ids }, projectId } });
  if (found !== ids.length) throw new AccessError("Unknown label");
}

/** Same reasoning as labels: a sprint from another project is not ours to use. */
async function assertSprintInProject(sprintId: string, projectId: string) {
  const sprint = await db.sprint.findFirst({
    where: { id: sprintId, projectId },
    select: { id: true },
  });
  if (!sprint) throw new AccessError("Unknown sprint");
}

/** Assert an assignee is actually a member of the project (or an org admin). */
async function assertAssignable(userId: string, projectId: string, orgId: string) {
  const member = await db.projectMember.findUnique({
    where: { userId_projectId: { userId, projectId } },
    select: { id: true },
  });
  if (member) return;

  const admin = await db.membership.findFirst({
    where: { userId, orgId, role: { in: ["OWNER", "ADMIN"] } },
    select: { id: true },
  });
  if (!admin) throw new AccessError("That person is not on this project");
}

const createSchema = z.object({
  projectId: z.string(),
  columnId: z.string().optional(),
  title: z.string().trim().min(1, "Title is required").max(200),
  description: z.string().trim().max(10_000).optional(),
  type: z.nativeEnum(TicketType).default(TicketType.TASK),
  priority: z.nativeEnum(Priority).default(Priority.MEDIUM),
  severity: z.nativeEnum(Severity).nullable().optional(),
  size: z.nativeEnum(TicketSize).nullable().optional(),
  assigneeId: z.string().nullable().optional(),
  sprintId: z.string().nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
  labelIds: z.array(z.string()).optional(),
});

export async function createTicket(input: z.input<typeof createSchema>) {
  return guard(async () => {
    const parsed = createSchema.parse(input);
    const { viewer } = await requireProjectWrite(parsed.projectId);

    // Default to the leftmost column so quick-add needs no column choice.
    const columnId =
      parsed.columnId ??
      (
        await db.column.findFirstOrThrow({
          where: { projectId: parsed.projectId },
          orderBy: { order: "asc" },
          select: { id: true },
        })
      ).id;
    const targetColumn = await db.column.findFirst({
      where: { id: columnId, projectId: parsed.projectId },
      select: { category: true },
    });
    if (!targetColumn) throw new AccessError("Column not found", { notFound: true });

    if (parsed.assigneeId) {
      await assertAssignable(parsed.assigneeId, parsed.projectId, viewer.orgId);
    }
    if (parsed.labelIds?.length) {
      await assertLabelsInProject(parsed.labelIds, parsed.projectId);
    }
    if (parsed.sprintId) await assertSprintInProject(parsed.sprintId, parsed.projectId);

    const ticket = await db.$transaction(async (tx) => {
      const key = await nextTicketKey(tx, parsed.projectId);

      // New cards go to the top of the column.
      const top = await tx.ticket.aggregate({
        where: { columnId },
        _min: { order: true },
      });
      const order = (top._min.order ?? 0) - 1;

      const created = await tx.ticket.create({
        data: {
          key,
          projectId: parsed.projectId,
          columnId,
          title: parsed.title,
          description: parsed.description ?? null,
          type: parsed.type,
          priority: parsed.priority,
          severity: parsed.severity ?? null,
          size: parsed.size ?? null,
          assigneeId: parsed.assigneeId ?? null,
          sprintId: parsed.sprintId ?? null,
          dueDate: parsed.dueDate ?? null,
          reporterId: viewer.id,
          order,
          closedAt: targetColumn.category === "DONE" ? new Date() : null,
          ...(parsed.labelIds?.length && {
            labels: { connect: parsed.labelIds.map((id) => ({ id })) },
          }),
        },
        include: { project: { select: { name: true } } },
      });

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: parsed.projectId,
          ticketId: created.id,
          verb: "ticket.created",
          meta: { key, title: parsed.title },
        },
        tx,
      );

      return created;
    });

    if (ticket.assigneeId && ticket.assigneeId !== viewer.id) {
      await notifyAssignee(ticket.assigneeId, {
        ticketId: ticket.id,
        ticketKey: ticket.key,
        title: ticket.title,
        projectName: ticket.project.name,
        actorName: viewer.name ?? viewer.email,
      });
    }

    revalidatePath(`/p/${parsed.projectId}`);
    return { id: ticket.id, key: ticket.key };
  });
}

async function notifyAssignee(
  assigneeId: string,
  ctx: {
    ticketId: string;
    ticketKey: string;
    title: string;
    projectName: string;
    actorName: string;
  },
) {
  const url = appUrl(`/t/${ctx.ticketId}`);

  await notify({
    userId: assigneeId,
    type: "ticket.assigned",
    title: `${ctx.ticketKey} assigned to you`,
    body: ctx.title,
    linkUrl: `/t/${ctx.ticketId}`,
  });

  const user = await db.user.findUnique({
    where: { id: assigneeId },
    select: { email: true },
  });
  if (!user) return;

  // Email must never take down the mutation that triggered it.
  try {
    const mailed = await sendTicketAssignedEmail({
      to: user.email,
      ticketKey: ctx.ticketKey,
      ticketTitle: ctx.title,
      projectName: ctx.projectName,
      url,
      assignerName: ctx.actorName,
    });
    if (!mailed.ok) console.error("assignment email delivery failed", mailed.error);
  } catch (err) {
    console.error("assignment email failed", err);
  }
}

const updateSchema = createSchema
  .partial()
  .omit({ projectId: true })
  .extend({ ticketId: z.string() });

export async function updateTicket(input: z.input<typeof updateSchema>) {
  return guard(async () => {
    const parsed = updateSchema.parse(input);
    const { viewer, ticket } = await requireTicketWrite(parsed.ticketId);

    const before = await db.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { project: { select: { name: true } } },
    });

    if (parsed.columnId) await assertColumnInProject(parsed.columnId, ticket.projectId);
    if (parsed.assigneeId) {
      await assertAssignable(parsed.assigneeId, ticket.projectId, viewer.orgId);
    }
    if (parsed.labelIds?.length) {
      await assertLabelsInProject(parsed.labelIds, ticket.projectId);
    }
    if (parsed.sprintId) await assertSprintInProject(parsed.sprintId, ticket.projectId);

    // Moving into a DONE column stamps closedAt; moving back out clears it.
    let closedAt = before.closedAt;
    if (parsed.columnId && parsed.columnId !== before.columnId) {
      const column = await assertColumnInProject(parsed.columnId, ticket.projectId);
      closedAt = column.category === ColumnCategory.DONE ? new Date() : null;
    }

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.ticket.update({
        where: { id: ticket.id },
        data: {
          ...(parsed.title !== undefined && { title: parsed.title }),
          ...(parsed.description !== undefined && { description: parsed.description }),
          ...(parsed.type !== undefined && { type: parsed.type }),
          ...(parsed.priority !== undefined && { priority: parsed.priority }),
          ...(parsed.severity !== undefined && { severity: parsed.severity }),
          ...(parsed.size !== undefined && { size: parsed.size }),
          ...(parsed.assigneeId !== undefined && { assigneeId: parsed.assigneeId }),
          ...(parsed.sprintId !== undefined && { sprintId: parsed.sprintId }),
          ...(parsed.dueDate !== undefined && { dueDate: parsed.dueDate }),
          ...(parsed.columnId !== undefined && { columnId: parsed.columnId }),
          ...(parsed.labelIds && { labels: { set: parsed.labelIds.map((id) => ({ id })) } }),
          closedAt,
        },
      });

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: ticket.projectId,
          ticketId: ticket.id,
          verb: closedAt && !before.closedAt ? "ticket.closed" : "ticket.updated",
          meta: { key: before.key },
        },
        tx,
      );

      return row;
    });

    const assigneeChanged =
      parsed.assigneeId !== undefined && parsed.assigneeId !== before.assigneeId;
    if (assigneeChanged && updated.assigneeId && updated.assigneeId !== viewer.id) {
      await notifyAssignee(updated.assigneeId, {
        ticketId: updated.id,
        ticketKey: updated.key,
        title: updated.title,
        projectName: before.project.name,
        actorName: viewer.name ?? viewer.email,
      });
    }

    revalidatePath(`/p/${ticket.projectId}`);
    revalidatePath(`/t/${ticket.id}`);
  });
}

const moveSchema = z.object({
  projectId: z.string(),
  /** Every card that changed position, with its destination column and index. */
  moves: z
    .array(z.object({ ticketId: z.string(), columnId: z.string(), order: z.number().int() }))
    .min(1)
    .max(500),
});

/**
 * Persist a drag-and-drop reorder. Written as one transaction so the board can
 * never be left half-reordered.
 */
export async function moveTickets(input: z.input<typeof moveSchema>) {
  return guard(async () => {
    const parsed = moveSchema.parse(input);
    const { viewer } = await requireProjectWrite(parsed.projectId);

    // Validate every id belongs to this project before writing anything.
    const [tickets, columns] = await Promise.all([
      db.ticket.findMany({
        where: { id: { in: parsed.moves.map((m) => m.ticketId) }, projectId: parsed.projectId },
        select: { id: true, columnId: true },
      }),
      db.column.findMany({
        where: { projectId: parsed.projectId },
        select: { id: true, category: true },
      }),
    ]);

    if (tickets.length !== new Set(parsed.moves.map((m) => m.ticketId)).size) {
      throw new AccessError("Some tickets are not in this project");
    }
    const columnsById = new Map(columns.map((c) => [c.id, c]));
    if (parsed.moves.some((m) => !columnsById.has(m.columnId))) {
      throw new AccessError("Unknown column");
    }

    const priorColumn = new Map(tickets.map((t) => [t.id, t.columnId]));
    const now = new Date();

    await db.$transaction(
      parsed.moves.map((m) => {
        const movedColumn = priorColumn.get(m.ticketId) !== m.columnId;
        const isDone = columnsById.get(m.columnId)!.category === ColumnCategory.DONE;
        return db.ticket.update({
          where: { id: m.ticketId },
          data: {
            columnId: m.columnId,
            order: m.order,
            ...(movedColumn && { closedAt: isDone ? now : null, lastActivityAt: now }),
          },
        });
      }),
    );

    // One log line per drag, not per card, or the feed becomes unreadable.
    const changed = parsed.moves.filter((m) => priorColumn.get(m.ticketId) !== m.columnId);
    if (changed.length > 0) {
      await logActivity({
        orgId: viewer.orgId,
        actorId: viewer.id,
        projectId: parsed.projectId,
        ticketId: changed[0].ticketId,
        verb: "ticket.moved",
        meta: { count: changed.length },
      });
    }

    revalidatePath(`/p/${parsed.projectId}`);
  });
}

export async function deleteTicket(ticketId: string) {
  return guard(async () => {
    const { ticket } = await requireTicketWrite(ticketId);
    await db.ticket.delete({ where: { id: ticketId } });
    revalidatePath(`/p/${ticket.projectId}`);
  });
}

export async function addComment(ticketId: string, body: string) {
  return guard(async () => {
    const text = z.string().trim().min(1).max(10_000).parse(body);
    const { viewer, ticket } = await requireTicketWrite(ticketId);

    const comment = await db.$transaction(async (tx) => {
      const row = await tx.comment.create({
        data: { ticketId, authorId: viewer.id, body: text },
        include: { author: { select: { id: true, name: true, email: true } } },
      });
      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: ticket.projectId,
          ticketId,
          verb: "ticket.commented",
        },
        tx,
      );
      return row;
    });

    // Tell the assignee someone replied, unless they wrote it themselves.
    const full = await db.ticket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { assigneeId: true, key: true, title: true },
    });
    if (full.assigneeId && full.assigneeId !== viewer.id) {
      await notify({
        userId: full.assigneeId,
        type: "ticket.commented",
        title: `New comment on ${full.key}`,
        body: text.slice(0, 140),
        linkUrl: `/t/${ticketId}`,
      });
    }

    revalidatePath(`/t/${ticketId}`);
    return {
      id: comment.id,
      body: comment.body,
      createdAt: comment.createdAt,
      author: comment.author,
    };
  });
}

const prSchema = z.object({
  ticketId: z.string(),
  url: z.string().url("Enter a valid URL"),
});

/**
 * Link a pull request. Stored as a bare URL today; when the GitHub App is
 * installed, webhooks backfill the live fields on this same row.
 *
 * The persisted row comes back because unlinking is keyed on its id: a caller
 * that invented a placeholder id could not undo the link it had just made
 * without reloading the page first.
 */
export async function attachPullRequest(input: z.input<typeof prSchema>) {
  return guard(async () => {
    const parsed = prSchema.parse(input);
    const { viewer, ticket } = await requireTicketWrite(parsed.ticketId);

    const match = parsed.url.match(/github\.com\/[^/]+\/[^/]+\/pull\/(\d+)/);

    const pr = await db.pullRequest.upsert({
      where: { ticketId_url: { ticketId: parsed.ticketId, url: parsed.url } },
      create: {
        ticketId: parsed.ticketId,
        url: parsed.url,
        number: match ? Number(match[1]) : null,
      },
      update: {},
      select: { id: true, url: true, number: true, title: true, state: true },
    });

    await logActivity({
      orgId: viewer.orgId,
      actorId: viewer.id,
      projectId: ticket.projectId,
      ticketId: parsed.ticketId,
      verb: "ticket.pr_linked",
      meta: { url: parsed.url },
    });

    revalidatePath(`/t/${parsed.ticketId}`);
    return pr;
  });
}

export async function removePullRequest(prId: string) {
  return guard(async () => {
    const viewer = await requireViewer();
    const pr = await db.pullRequest.findFirst({
      where: { id: prId, ticket: { project: { orgId: viewer.orgId } } },
      select: { id: true, ticketId: true },
    });
    if (!pr) throw new AccessError("Not found", { notFound: true });

    // Reworded so a PR hanging off a project the viewer cannot see reads exactly
    // like a PR id that was never real.
    await requireTicketWrite(pr.ticketId, viewer).catch((err) =>
      hideExistence(err, "Not found"),
    );
    await db.pullRequest.delete({ where: { id: prId } });
    revalidatePath(`/t/${pr.ticketId}`);
  });
}
