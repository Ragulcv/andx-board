"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  hideExistence,
  isOrgAdmin,
  requireProjectAccess,
  requireViewer,
} from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { analyzeContextSubmission, hasLlm } from "@/lib/ai";
import { AI_HOURLY, consumeUsageQuota } from "@/lib/usage-quota";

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

const submitSchema = z.object({
  projectId: z.string(),
  // Generous cap: a mature CLAUDE.md can be long, but not unbounded.
  content: z.string().trim().min(20, "That looks too short to be a context file").max(200_000),
});

/**
 * Submit a CLAUDE.md snapshot for a project.
 *
 * Three things happen, matching what was asked for: the submission is recorded
 * (compliance), it is chained to the previous one (diffing), and it is analysed
 * for drift against the project's open tickets (health).
 */
export async function submitContext(input: z.input<typeof submitSchema>) {
  return guard(async () => {
    const parsed = submitSchema.parse(input);
    const viewer = await requireViewer();
    await requireProjectAccess(parsed.projectId, viewer);
    const contributor = await db.projectMember.findFirst({
      where: {
        projectId: parsed.projectId,
        userId: viewer.id,
        role: { in: ["DEVELOPER", "LEAD"] },
      },
      select: { id: true },
    });
    if (!contributor) {
      throw new AccessError("Only project developers and leads submit context");
    }

    const previous = await db.contextSubmission.findFirst({
      where: { projectId: parsed.projectId, userId: viewer.id },
      orderBy: { submittedAt: "desc" },
      select: { id: true, content: true },
    });

    // Skip the LLM round trip when nothing changed — this runs every 3 days per
    // developer per project, so identical resubmissions would be pure cost.
    const unchanged = previous?.content.trim() === parsed.content.trim();

    const [activeSprint, openTickets] = await Promise.all([
      db.sprint.findFirst({
        where: { projectId: parsed.projectId, status: "ACTIVE" },
        select: { id: true },
      }),
      db.ticket.findMany({
        where: { projectId: parsed.projectId, closedAt: null },
        select: { title: true },
        take: 60,
      }),
    ]);

    if (!unchanged && hasLlm()) {
      await consumeUsageQuota(`ai:${viewer.orgId}:${viewer.id}`, AI_HOURLY);
    }

    const analysis = unchanged
      ? null
      : await analyzeContextSubmission({
          content: parsed.content,
          previous: previous?.content ?? null,
          openTicketTitles: openTickets.map((t) => t.title),
        });

    const submission = await db.contextSubmission.create({
      data: {
        projectId: parsed.projectId,
        userId: viewer.id,
        sprintId: activeSprint?.id ?? null,
        content: parsed.content,
        // previousId is unique, so chaining can only ever be one-to-one.
        previousId: previous?.id ?? null,
        analysis: analysis
          ? { ...analysis }
          : unchanged
            ? { unchanged: true }
            : undefined,
      },
      select: { id: true },
    });

    await logActivity({
      orgId: viewer.orgId,
      actorId: viewer.id,
      projectId: parsed.projectId,
      verb: "context.submitted",
      meta: { submissionId: submission.id, unchanged },
    });

    revalidatePath("/context");
    return {
      id: submission.id,
      unchanged,
      analysis,
    };
  });
}

export type ComplianceRow = {
  projectId: string;
  projectName: string;
  projectColor: string;
  userId: string;
  userName: string | null;
  userEmail: string;
  lastSubmittedAt: Date | null;
  daysSince: number | null;
  /** True when the cadence window has elapsed since the last submission. */
  overdue: boolean;
};

/**
 * Who owes a context submission. Members see their own rows; org admins see
 * everyone's, which is the point of tracking it at all.
 *
 * This file is `"use server"`, so every exported function is a callable endpoint
 * and every parameter is client-controlled. It must therefore take no viewer:
 * an earlier signature accepted one as an optional argument, which let any
 * signed-in member post `{ orgRole: "OWNER" }` and read the whole org's roster.
 * `requireViewer` is request-cached, so resolving it here is free.
 */
export async function getContextCompliance(): Promise<ComplianceRow[]> {
  const v = await requireViewer();

  const org = await db.org.findUniqueOrThrow({
    where: { id: v.orgId },
    select: { contextCadenceDays: true },
  });

  // Only developers on a project owe a submission for it. Viewers do not.
  const pairs = await db.projectMember.findMany({
    where: {
      project: { orgId: v.orgId, archived: false },
      role: { in: ["DEVELOPER", "LEAD"] },
      ...(isOrgAdmin(v.orgRole) ? {} : { userId: v.id }),
    },
    select: {
      userId: true,
      projectId: true,
      user: { select: { name: true, email: true } },
      project: { select: { name: true, color: true } },
    },
  });

  if (pairs.length === 0) return [];

  // Grouped rather than listed: one row per pair regardless of how much history
  // the org has accumulated. Reading every submission and keeping the newest
  // would grow without bound as submissions pile up every three days.
  const latest = await db.contextSubmission.groupBy({
    by: ["projectId", "userId"],
    where: {
      projectId: { in: pairs.map((p) => p.projectId) },
      userId: { in: pairs.map((p) => p.userId) },
    },
    _max: { submittedAt: true },
  });

  const latestByPair = new Map<string, Date>();
  for (const row of latest) {
    if (row._max.submittedAt) {
      latestByPair.set(`${row.projectId}:${row.userId}`, row._max.submittedAt);
    }
  }

  const now = Date.now();
  const dayMs = 86_400_000;

  return pairs
    .map((p) => {
      const last = latestByPair.get(`${p.projectId}:${p.userId}`) ?? null;
      const daysSince = last ? Math.floor((now - last.getTime()) / dayMs) : null;
      return {
        projectId: p.projectId,
        projectName: p.project.name,
        projectColor: p.project.color,
        userId: p.userId,
        userName: p.user.name,
        userEmail: p.user.email,
        lastSubmittedAt: last,
        daysSince,
        // Never submitted counts as overdue — that is the case worth chasing.
        overdue: daysSince === null || daysSince >= org.contextCadenceDays,
      };
    })
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return (b.daysSince ?? 9999) - (a.daysSince ?? 9999);
    });
}

/** Submission history for one project, newest first. */
export async function getContextHistory(projectId: string, limit = 20) {
  const id = z.string().min(1).parse(projectId);
  // The page size is an argument, and arguments come from the client.
  const take = z.number().int().min(1).max(100).catch(20).parse(limit);
  const viewer = await requireViewer();
  await requireProjectAccess(id, viewer);

  return db.contextSubmission.findMany({
    where: {
      projectId: id,
      // Members see their own history; admins see the whole project's.
      ...(isOrgAdmin(viewer.orgRole) ? {} : { userId: viewer.id }),
    },
    orderBy: { submittedAt: "desc" },
    take,
    select: {
      id: true,
      submittedAt: true,
      analysis: true,
      previousId: true,
      user: { select: { id: true, name: true, email: true } },
    },
  });
}

/** Full content of one submission plus its predecessor, for a diff view. */
export async function getContextDiff(submissionId: string) {
  return guard(async () => {
    const viewer = await requireViewer();

    const submission = await db.contextSubmission.findFirst({
      where: { id: submissionId, project: { orgId: viewer.orgId } },
      select: {
        id: true,
        content: true,
        submittedAt: true,
        analysis: true,
        projectId: true,
        userId: true,
        previous: { select: { content: true, submittedAt: true } },
      },
    });
    if (!submission) throw new AccessError("Not found", { notFound: true });

    // Same wording as a missing row, or the difference between the two answers
    // tells the caller which submission ids are real.
    await requireProjectAccess(submission.projectId, viewer).catch((err) =>
      hideExistence(err, "Not found"),
    );
    if (!isOrgAdmin(viewer.orgRole) && submission.userId !== viewer.id) {
      throw new AccessError("Not found", { notFound: true });
    }

    return {
      current: submission.content,
      previous: submission.previous?.content ?? null,
      submittedAt: submission.submittedAt,
      previousAt: submission.previous?.submittedAt ?? null,
      analysis: submission.analysis,
    };
  });
}
