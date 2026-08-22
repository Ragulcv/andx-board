/**
 * Activity log and notification fan-out.
 *
 * Every meaningful mutation writes an Activity row. It serves three consumers:
 * the ticket history UI, the tree roll-ups, and the staleness agent — which is
 * why `Ticket.lastActivityAt` is bumped here rather than at each call site.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";

export type ActivityVerb =
  | "ticket.created"
  | "ticket.updated"
  | "ticket.moved"
  | "ticket.assigned"
  | "ticket.closed"
  | "ticket.commented"
  | "ticket.pr_linked"
  | "project.created"
  | "project.archived"
  | "member.added"
  | "member.removed"
  | "sprint.created"
  | "sprint.started"
  | "sprint.completed"
  | "sprint.cancelled"
  | "test.run_started"
  | "test.passed"
  | "test.failed"
  | "context.submitted"
  | "context.missed";

type LogInput = {
  orgId: string;
  actorId?: string | null;
  projectId?: string | null;
  ticketId?: string | null;
  verb: ActivityVerb;
  meta?: Prisma.InputJsonValue;
};

/**
 * Record an activity. Pass `tx` when inside a transaction so the log commits or
 * rolls back with the change it describes.
 */
export async function logActivity(
  input: LogInput,
  tx: Prisma.TransactionClient | typeof db = db,
) {
  const { orgId, actorId, projectId, ticketId, verb, meta } = input;

  await tx.activity.create({
    data: {
      orgId,
      actorId: actorId ?? null,
      projectId: projectId ?? null,
      ticketId: ticketId ?? null,
      verb,
      meta: meta ?? {},
    },
  });

  // Staleness is measured from the last human touch, so bump it here in the
  // same transaction rather than relying on `updatedAt` (which system jobs move).
  if (ticketId && actorId) {
    await tx.ticket.update({
      where: { id: ticketId },
      data: { lastActivityAt: new Date() },
    });
  }
}

type NotifyInput = {
  userId: string;
  type: string;
  title: string;
  body?: string;
  linkUrl?: string;
  meta?: Prisma.InputJsonValue;
};

/** Create an in-app notification. Email delivery is a separate, later step. */
export async function notify(
  input: NotifyInput,
  tx: Prisma.TransactionClient | typeof db = db,
) {
  return tx.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      linkUrl: input.linkUrl ?? null,
      meta: input.meta ?? {},
    },
  });
}

/** Notify several users at once, skipping the actor so nobody pings themselves. */
export async function notifyMany(
  userIds: string[],
  input: Omit<NotifyInput, "userId">,
  actorId?: string | null,
  tx: Prisma.TransactionClient | typeof db = db,
) {
  const targets = [...new Set(userIds)].filter((id) => id && id !== actorId);
  if (targets.length === 0) return;

  await tx.notification.createMany({
    data: targets.map((userId) => ({
      userId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      linkUrl: input.linkUrl ?? null,
      meta: input.meta ?? {},
    })),
  });
}
