"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  hideExistence,
  requireProjectManage,
  requireViewer,
} from "@/lib/access";
import { logActivity, notifyMany } from "@/lib/activity";
import { startOfLocalDay } from "@/lib/dates";

export type SprintActionResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; error: string };

async function guard<T>(fn: () => Promise<T>): Promise<SprintActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as SprintActionResult<T>;
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Check the form" };
    }
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      err.code === "P2002"
    ) {
      return { ok: false, error: "Another sprint is already active for this project" };
    }
    console.error(err);
    return { ok: false, error: "Something went wrong" };
  }
}

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date");

const createSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(80),
  goal: z.string().trim().max(500).nullable().optional(),
  startDate: dateString,
  endDate: dateString,
});

function atUtcNoon(value: string) {
  return new Date(`${value}T12:00:00.000Z`);
}

function refreshSprintViews(projectId: string) {
  revalidatePath("/");
  revalidatePath("/pulse");
  revalidatePath(`/p/${projectId}`);
}

export async function createSprint(input: z.input<typeof createSchema>) {
  return guard(async () => {
    const parsed = createSchema.parse(input);
    const { viewer } = await requireProjectManage(parsed.projectId);
    const startDate = atUtcNoon(parsed.startDate);
    const endDate = atUtcNoon(parsed.endDate);

    if (endDate < startDate) {
      throw new AccessError("End date must be on or after the start date");
    }

    const duplicate = await db.sprint.findFirst({
      where: {
        projectId: parsed.projectId,
        name: { equals: parsed.name, mode: "insensitive" },
        status: { in: ["PLANNED", "ACTIVE"] },
      },
      select: { id: true },
    });
    if (duplicate) throw new AccessError("An open sprint already uses that name");

    const sprint = await db.$transaction(async (tx) => {
      const created = await tx.sprint.create({
        data: {
          projectId: parsed.projectId,
          name: parsed.name,
          goal: parsed.goal || null,
          startDate,
          endDate,
        },
        select: { id: true, name: true },
      });

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: parsed.projectId,
          verb: "sprint.created",
          meta: { sprintId: created.id, name: created.name },
        },
        tx,
      );
      return created;
    });

    refreshSprintViews(parsed.projectId);
    return sprint;
  });
}

async function manageableSprint(sprintId: string) {
  const viewer = await requireViewer();
  const sprint = await db.sprint.findFirst({
    where: { id: sprintId, project: { orgId: viewer.orgId } },
    select: { id: true, projectId: true, name: true, status: true },
  });
  if (!sprint) throw new AccessError("Sprint not found", { notFound: true });

  await requireProjectManage(sprint.projectId, viewer).catch((err) =>
    hideExistence(err, "Sprint not found"),
  );
  return { viewer, sprint };
}

export async function startSprint(sprintId: string) {
  return guard(async () => {
    const parsedId = z.string().min(1).parse(sprintId);
    const { viewer, sprint } = await manageableSprint(parsedId);
    if (sprint.status !== "PLANNED") {
      throw new AccessError("Only a planned sprint can be started");
    }

    const active = await db.sprint.findFirst({
      where: { projectId: sprint.projectId, status: "ACTIVE" },
      select: { name: true },
    });
    if (active) {
      throw new AccessError(`Complete ${active.name} before starting another sprint`);
    }

    await db.$transaction(async (tx) => {
      const updated = await tx.sprint.updateMany({
        where: { id: sprint.id, status: "PLANNED" },
        data: { status: "ACTIVE" },
      });
      if (updated.count !== 1) throw new AccessError("This sprint has already changed");

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: sprint.projectId,
          verb: "sprint.started",
          meta: { sprintId: sprint.id, name: sprint.name },
        },
        tx,
      );

      const members = await tx.projectMember.findMany({
        where: { projectId: sprint.projectId },
        select: { userId: true },
      });
      await notifyMany(
        members.map((member) => member.userId),
        {
          type: "sprint.started",
          title: `${sprint.name} started`,
          body: "The sprint is active. Review your assigned work and due dates.",
          linkUrl: `/p/${sprint.projectId}`,
          meta: { sprintId: sprint.id },
        },
        viewer.id,
        tx,
      );
    });

    refreshSprintViews(sprint.projectId);
  });
}

const completeSchema = z.object({
  sprintId: z.string().min(1),
  review: z.string().trim().min(1, "Add a short sprint review").max(4_000),
});

export async function completeSprint(input: z.input<typeof completeSchema>) {
  return guard(async () => {
    const parsed = completeSchema.parse(input);
    const { viewer, sprint } = await manageableSprint(parsed.sprintId);
    if (sprint.status !== "ACTIVE") {
      throw new AccessError("Only an active sprint can be completed");
    }

    await db.$transaction(async (tx) => {
      const completedAt = new Date();
      const [total, done, overdue, unassigned, blocked] = await Promise.all([
        tx.ticket.count({ where: { sprintId: sprint.id } }),
        tx.ticket.count({ where: { sprintId: sprint.id, closedAt: { not: null } } }),
        tx.ticket.count({ where: { sprintId: sprint.id, closedAt: null, dueDate: { lt: startOfLocalDay(completedAt) } } }),
        tx.ticket.count({ where: { sprintId: sprint.id, closedAt: null, assigneeId: null } }),
        tx.ticket.count({ where: { sprintId: sprint.id, closedAt: null, column: { category: "BLOCKED" } } }),
      ]);
      const updated = await tx.sprint.updateMany({
        where: { id: sprint.id, status: "ACTIVE" },
        data: {
          status: "COMPLETED",
          review: parsed.review,
          completedAt,
          completedTotal: total,
          completedDone: done,
          completedOverdue: overdue,
          completedUnassigned: unassigned,
          completedBlocked: blocked,
        },
      });
      if (updated.count !== 1) throw new AccessError("This sprint has already changed");

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: sprint.projectId,
          verb: "sprint.completed",
          meta: { sprintId: sprint.id, name: sprint.name },
        },
        tx,
      );

      const members = await tx.projectMember.findMany({
        where: { projectId: sprint.projectId },
        select: { userId: true },
      });
      await notifyMany(
        members.map((member) => member.userId),
        {
          type: "sprint.completed",
          title: `${sprint.name} completed`,
          body: parsed.review.slice(0, 240),
          linkUrl: "/pulse",
          meta: { sprintId: sprint.id },
        },
        viewer.id,
        tx,
      );
    });

    refreshSprintViews(sprint.projectId);
  });
}

export async function cancelSprint(sprintId: string) {
  return guard(async () => {
    const id = z.string().min(1).parse(sprintId);
    const { viewer, sprint } = await manageableSprint(id);
    if (sprint.status !== "PLANNED" && sprint.status !== "ACTIVE") {
      throw new AccessError("Only a planned or active sprint can be cancelled");
    }

    await db.$transaction(async (tx) => {
      const updated = await tx.sprint.updateMany({
        where: { id: sprint.id, status: { in: ["PLANNED", "ACTIVE"] } },
        data: { status: "CANCELLED" },
      });
      if (updated.count !== 1) throw new AccessError("This sprint has already changed");
      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: sprint.projectId,
          verb: "sprint.cancelled",
          meta: { sprintId: sprint.id, name: sprint.name },
        },
        tx,
      );
    });

    refreshSprintViews(sprint.projectId);
  });
}
