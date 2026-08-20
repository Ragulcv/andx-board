"use server";

/**
 * QA actions: test cases, runs, results and the failure -> bug bridge.
 *
 * Test cases are their own entity because they are RUN repeatedly across builds,
 * while a ticket is DONE once. That is why a result is (run x case) and why
 * filing a bug from a failure links the two rather than converting one into the
 * other.
 *
 * Every write resolves the incoming id to its project before checking access —
 * a run id or case id from the client proves nothing on its own.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  hideExistence,
  requireQaAccess,
  requireViewer,
} from "@/lib/access";
import { logActivity } from "@/lib/activity";
import { nextTicketKey } from "@/lib/projects";
import {
  Priority,
  Severity,
  TestRunStatus,
  TestStatus,
  TicketType,
} from "@/generated/prisma";

export type QaResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; error: string };

/**
 * A rule the caller broke that is not an access problem — surfaced verbatim so
 * the UI can show it, unlike an unexpected error which must stay opaque.
 */
class QaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QaError";
  }
}

async function guard<T>(fn: () => Promise<T>): Promise<QaResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as QaResult<T>;
  } catch (err) {
    if (err instanceof AccessError || err instanceof QaError) {
      return { ok: false, error: err.message };
    }
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Check the form" };
    }
    console.error(err);
    return { ok: false, error: "Something went wrong" };
  }
}

/** Refresh both QA surfaces a project write can be visible on. */
function revalidateProject(projectId: string) {
  revalidatePath("/qa");
  revalidatePath(`/qa/${projectId}`);
}

// ---------------------------------------------------------------------------
// Resolvers — turn a client-supplied id into a project we have checked.
// ---------------------------------------------------------------------------

async function caseForWrite(testCaseId: string) {
  const viewer = await requireViewer();
  const testCase = await db.testCase.findFirst({
    where: { id: testCaseId, project: { orgId: viewer.orgId } },
    select: { id: true, projectId: true, title: true, severity: true },
  });
  // Same message whether it is missing or invisible — never leak existence.
  if (!testCase) throw new AccessError("Test case not found", { notFound: true });
  // A case in an invisible project must read as missing, not as a project the
  // caller has now confirmed exists.
  await requireQaAccess(testCase.projectId, viewer).catch((err) =>
    hideExistence(err, "Test case not found"),
  );
  return { viewer, testCase };
}

async function runForWrite(testRunId: string) {
  const viewer = await requireViewer();
  const run = await db.testRun.findFirst({
    where: { id: testRunId, project: { orgId: viewer.orgId } },
    select: { id: true, projectId: true, name: true, buildLabel: true, status: true },
  });
  if (!run) throw new AccessError("Test run not found", { notFound: true });
  await requireQaAccess(run.projectId, viewer).catch((err) =>
    hideExistence(err, "Test run not found"),
  );
  return { viewer, run };
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------

const stepSchema = z.object({
  action: z.string().trim().min(1, "Every step needs an action").max(500),
  expected: z.string().trim().max(500).default(""),
});

const createCaseSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().trim().min(1, "Title is required").max(200),
  preconditions: z.string().trim().max(4000).optional(),
  steps: z.array(stepSchema).min(1, "Add at least one step").max(60),
  expectedResult: z.string().trim().max(4000).optional(),
  severity: z.nativeEnum(Severity).default(Severity.MAJOR),
});

export async function createTestCase(input: z.input<typeof createCaseSchema>) {
  return guard(async () => {
    const parsed = createCaseSchema.parse(input);
    const { viewer } = await requireQaAccess(parsed.projectId);

    const created = await db.testCase.create({
      data: {
        projectId: parsed.projectId,
        title: parsed.title,
        preconditions: parsed.preconditions || null,
        steps: parsed.steps,
        expectedResult: parsed.expectedResult || null,
        severity: parsed.severity,
        createdById: viewer.id,
      },
      select: { id: true, title: true },
    });

    revalidateProject(parsed.projectId);
    return created;
  });
}

const updateCaseSchema = z.object({
  testCaseId: z.string().min(1),
  title: z.string().trim().min(1, "Title is required").max(200).optional(),
  preconditions: z.string().trim().max(4000).nullable().optional(),
  steps: z.array(stepSchema).min(1, "Add at least one step").max(60).optional(),
  expectedResult: z.string().trim().max(4000).nullable().optional(),
  severity: z.nativeEnum(Severity).optional(),
});

export async function updateTestCase(input: z.input<typeof updateCaseSchema>) {
  return guard(async () => {
    const parsed = updateCaseSchema.parse(input);
    const { testCase } = await caseForWrite(parsed.testCaseId);

    await db.testCase.update({
      where: { id: testCase.id },
      data: {
        ...(parsed.title !== undefined && { title: parsed.title }),
        ...(parsed.preconditions !== undefined && {
          preconditions: parsed.preconditions || null,
        }),
        ...(parsed.steps !== undefined && { steps: parsed.steps }),
        ...(parsed.expectedResult !== undefined && {
          expectedResult: parsed.expectedResult || null,
        }),
        ...(parsed.severity !== undefined && { severity: parsed.severity }),
      },
    });

    revalidateProject(testCase.projectId);
  });
}

/**
 * Archive rather than delete: historical runs still reference the case, and a
 * deleted case would silently rewrite the build quality of past builds.
 */
export async function archiveTestCase(testCaseId: string, archived = true) {
  return guard(async () => {
    const id = z.string().min(1).parse(testCaseId);
    const { testCase } = await caseForWrite(id);

    await db.testCase.update({
      where: { id: testCase.id },
      data: { archived: Boolean(archived) },
    });

    revalidateProject(testCase.projectId);
  });
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

const createRunSchema = z.object({
  projectId: z.string().min(1),
  name: z.string().trim().min(1, "Name the run").max(120),
  buildLabel: z.string().trim().max(80).optional(),
  sprintId: z.string().min(1).nullable().optional(),
  /** Omit to include every non-archived case in the project. */
  testCaseIds: z.array(z.string().min(1)).max(500).optional(),
});

export async function createTestRun(input: z.input<typeof createRunSchema>) {
  return guard(async () => {
    const parsed = createRunSchema.parse(input);
    const { viewer } = await requireQaAccess(parsed.projectId);

    if (parsed.sprintId) {
      const sprint = await db.sprint.findFirst({
        where: { id: parsed.sprintId, projectId: parsed.projectId },
        select: { id: true },
      });
      if (!sprint) throw new QaError("That sprint is not on this project");
    }

    // Scope the selection to this project even when ids were supplied, so a
    // client cannot pull another project's cases into its run.
    const cases = await db.testCase.findMany({
      where: {
        projectId: parsed.projectId,
        archived: false,
        ...(parsed.testCaseIds?.length ? { id: { in: parsed.testCaseIds } } : {}),
      },
      select: { id: true },
    });
    if (cases.length === 0) {
      throw new QaError("Add at least one test case before starting a run");
    }

    const run = await db.$transaction(async (tx) => {
      const created = await tx.testRun.create({
        data: {
          projectId: parsed.projectId,
          name: parsed.name,
          buildLabel: parsed.buildLabel || null,
          sprintId: parsed.sprintId ?? null,
          createdById: viewer.id,
        },
        select: { id: true, name: true },
      });

      // Pre-creating an UNTESTED row per case makes "n of m recorded" a plain
      // count instead of a join against the case list at every render.
      await tx.testResult.createMany({
        data: cases.map((c) => ({
          testRunId: created.id,
          testCaseId: c.id,
          status: TestStatus.UNTESTED,
        })),
      });

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: parsed.projectId,
          verb: "test.run_started",
          meta: { runId: created.id, name: created.name, cases: cases.length },
        },
        tx,
      );

      return created;
    });

    revalidateProject(parsed.projectId);
    return { id: run.id, name: run.name, caseCount: cases.length };
  });
}

const recordSchema = z.object({
  testRunId: z.string().min(1),
  testCaseId: z.string().min(1),
  status: z.nativeEnum(TestStatus),
  notes: z.string().trim().max(4000).nullable().optional(),
});

export async function recordResult(input: z.input<typeof recordSchema>) {
  return guard(async () => {
    const parsed = recordSchema.parse(input);
    const { viewer, run } = await runForWrite(parsed.testRunId);
    const result = await db.$transaction(async (tx) => {
      // Results and completion take the same transaction lock. A write that
      // began before completion cannot land after the run becomes immutable.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qa-run:${run.id}`}))`;
      const currentRun = await tx.testRun.findUnique({
        where: { id: run.id },
        select: { status: true },
      });
      if (currentRun?.status !== TestRunStatus.IN_PROGRESS) {
        throw new QaError("This run is closed");
      }

      // Update-only is deliberate: the case set was snapshotted when the run
      // began and cannot be enlarged with an arbitrary same-project case.
      const existing = await tx.testResult.findUnique({
        where: { testRunId_testCaseId: { testRunId: run.id, testCaseId: parsed.testCaseId } },
        select: { id: true, testCase: { select: { id: true, title: true } } },
      });
      if (!existing) throw new AccessError("Result not found", { notFound: true });

      const updated = await tx.testResult.update({
        where: { id: existing.id },
        data: {
          status: parsed.status,
          ...(parsed.notes !== undefined && { notes: parsed.notes }),
          executedById: viewer.id,
          executedAt: parsed.status === TestStatus.UNTESTED ? null : new Date(),
        },
        select: { id: true, status: true, notes: true, executedAt: true, bugTicketId: true },
      });

      if (parsed.status === TestStatus.PASS || parsed.status === TestStatus.FAIL) {
        await logActivity(
          {
            orgId: viewer.orgId,
            actorId: viewer.id,
            projectId: run.projectId,
            verb: parsed.status === TestStatus.PASS ? "test.passed" : "test.failed",
            meta: {
              runId: run.id,
              testCaseId: existing.testCase.id,
              title: existing.testCase.title,
            },
          },
          tx,
        );
      }
      return updated;
    });

    revalidateProject(run.projectId);
    revalidatePath(`/qa/run/${run.id}`);
    return result;
  });
}

const fileBugSchema = z.object({
  testRunId: z.string().min(1),
  testCaseId: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  severity: z.nativeEnum(Severity).optional(),
});

/**
 * Turn a failing result into a BUG ticket and link the two.
 *
 * The severity comes from the test case, because severity is what QA measured.
 * Priority is only a starting guess for triage — the team moves it freely, which
 * is exactly why the two fields are separate in the schema.
 */
const TRIAGE_PRIORITY: Record<Severity, Priority> = {
  BLOCKER: Priority.URGENT,
  CRITICAL: Priority.HIGH,
  MAJOR: Priority.MEDIUM,
  MINOR: Priority.LOW,
  TRIVIAL: Priority.LOW,
};

export async function fileBugFromFailure(input: z.input<typeof fileBugSchema>) {
  return guard(async () => {
    const parsed = fileBugSchema.parse(input);
    const { viewer, run } = await runForWrite(parsed.testRunId);

    const created = await db.$transaction(async (tx) => {
      const resultId = `${run.id}:${parsed.testCaseId}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qa-bug:${resultId}`}))`;
      const result = await tx.testResult.findUnique({
        where: { testRunId_testCaseId: { testRunId: run.id, testCaseId: parsed.testCaseId } },
        select: {
          id: true,
          status: true,
          notes: true,
          bugTicket: { select: { id: true, key: true } },
          testCase: {
            select: {
              title: true,
              preconditions: true,
              steps: true,
              expectedResult: true,
              severity: true,
            },
          },
        },
      });
      if (!result) throw new AccessError("Result not found", { notFound: true });
      if (result.bugTicket) {
        return { ticketId: result.bugTicket.id, key: result.bugTicket.key, created: false };
      }
      if (result.status !== TestStatus.FAIL && result.status !== TestStatus.BLOCKED) {
        throw new QaError("Only a failed or blocked case can raise a bug");
      }

      const severity = parsed.severity ?? result.testCase.severity;
      const title = parsed.title || `${result.testCase.title} fails`;
      const column = await tx.column.findFirstOrThrow({
        where: { projectId: run.projectId },
        orderBy: { order: "asc" },
        select: { id: true },
      });
      const key = await nextTicketKey(tx, run.projectId);
      const top = await tx.ticket.aggregate({ where: { columnId: column.id }, _min: { order: true } });
      const ticket = await tx.ticket.create({
        data: {
          key,
          projectId: run.projectId,
          columnId: column.id,
          title,
          description: bugDescription({
            runName: run.name,
            buildLabel: run.buildLabel,
            caseTitle: result.testCase.title,
            preconditions: result.testCase.preconditions,
            steps: result.testCase.steps,
            expectedResult: result.testCase.expectedResult,
            notes: result.notes,
          }),
          type: TicketType.BUG,
          severity,
          priority: TRIAGE_PRIORITY[severity],
          reporterId: viewer.id,
          order: (top._min.order ?? 0) - 1,
        },
        select: { id: true, key: true },
      });
      await tx.testResult.update({ where: { id: result.id }, data: { bugTicketId: ticket.id } });
      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: run.projectId,
          ticketId: ticket.id,
          verb: "ticket.created",
          meta: { key, title },
        },
        tx,
      );
      return { ticketId: ticket.id, key: ticket.key, created: true };
    });

    revalidateProject(run.projectId);
    revalidatePath(`/qa/run/${run.id}`);
    return created;
  });
}

/** Steps are stored as free-form JSON, so read them defensively. */
function stepLines(steps: unknown): string[] {
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((raw, i) => {
    if (typeof raw !== "object" || raw === null) return [];
    const step = raw as { action?: unknown; expected?: unknown };
    const action = typeof step.action === "string" ? step.action : "";
    const expected = typeof step.expected === "string" ? step.expected : "";
    if (!action && !expected) return [];
    return [
      expected ? `${i + 1}. ${action} — expected: ${expected}` : `${i + 1}. ${action}`,
    ];
  });
}

function bugDescription(ctx: {
  runName: string;
  buildLabel: string | null;
  caseTitle: string;
  preconditions: string | null;
  steps: unknown;
  expectedResult: string | null;
  notes: string | null;
}): string {
  const build = ctx.buildLabel ? ` (build ${ctx.buildLabel})` : "";
  const parts = [
    `Found by test case "${ctx.caseTitle}" during run "${ctx.runName}"${build}.`,
  ];
  if (ctx.preconditions) parts.push(`Preconditions\n${ctx.preconditions}`);

  const lines = stepLines(ctx.steps);
  if (lines.length > 0) parts.push(`Steps to reproduce\n${lines.join("\n")}`);
  if (ctx.expectedResult) parts.push(`Expected result\n${ctx.expectedResult}`);
  if (ctx.notes) parts.push(`Tester notes\n${ctx.notes}`);

  return parts.join("\n\n");
}

export async function completeTestRun(testRunId: string) {
  return guard(async () => {
    const id = z.string().min(1).parse(testRunId);
    const { run } = await runForWrite(id);

    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qa-run:${run.id}`}))`;
      const current = await tx.testRun.findUnique({
        where: { id: run.id },
        select: { status: true, _count: { select: { results: { where: { status: TestStatus.UNTESTED } } } } },
      });
      if (current?.status !== TestRunStatus.IN_PROGRESS) {
        throw new QaError("Only an in-progress run can be completed");
      }
      if (current._count.results > 0) {
        throw new QaError(`Record every case before completing the run (${current._count.results} untested)`);
      }
      await tx.testRun.update({
        where: { id: run.id },
        data: { status: TestRunStatus.COMPLETED, completedAt: new Date() },
      });
    });

    revalidateProject(run.projectId);
    revalidatePath(`/qa/run/${run.id}`);
  });
}

export async function abandonTestRun(testRunId: string) {
  return guard(async () => {
    const id = z.string().min(1).parse(testRunId);
    const { run } = await runForWrite(id);
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`qa-run:${run.id}`}))`;
      const changed = await tx.testRun.updateMany({
        where: { id: run.id, status: TestRunStatus.IN_PROGRESS },
        data: { status: TestRunStatus.ABANDONED },
      });
      if (changed.count !== 1) throw new QaError("Only an in-progress run can be abandoned");
    });
    revalidateProject(run.projectId);
    revalidatePath(`/qa/run/${run.id}`);
  });
}
