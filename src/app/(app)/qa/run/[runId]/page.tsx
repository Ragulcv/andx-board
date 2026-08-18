import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { AccessError, canManageQa, getViewer, requireProjectAccess } from "@/lib/access";
import {
  parseSteps,
  type RunStatusValue,
  type SeverityValue,
  type TestStatusValue,
} from "../../shared";
import { RunExecution, type RunItem } from "./RunExecution";

export const metadata: Metadata = { title: "Test run — AndX Board" };

export default async function TestRunPage({
  params,
}: {
  params: Promise<{ runId: string }>;
}) {
  const { runId } = await params;

  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // Scope by org first so a run id from another tenant is a 404, not a probe.
  const run = await db.testRun.findFirst({
    where: { id: runId, project: { orgId: viewer.orgId } },
    select: {
      id: true,
      name: true,
      buildLabel: true,
      status: true,
      startedAt: true,
      completedAt: true,
      projectId: true,
      project: { select: { id: true, name: true, key: true, color: true } },
      results: {
        // Severity first, then a stable tiebreaker. Without one, Postgres is
        // free to return equal-severity cases in a different order on every
        // request, so "case 2 of 3" — which the tester navigates by, and which
        // the keyboard shortcuts act on — would point at a different case after
        // a refresh.
        orderBy: [{ testCase: { severity: "asc" } }, { testCase: { createdAt: "asc" } }],
        select: {
          status: true,
          notes: true,
          bugTicketId: true,
          bugTicket: { select: { id: true, key: true } },
          testCase: {
            select: {
              id: true,
              title: true,
              preconditions: true,
              expectedResult: true,
              steps: true,
              severity: true,
            },
          },
        },
      },
    },
  });
  if (!run) notFound();

  const { access } = await requireProjectAccess(run.projectId, viewer).catch((err: unknown) => {
    if (err instanceof AccessError) notFound();
    throw err;
  });

  const items: RunItem[] = run.results.map((r) => ({
    testCaseId: r.testCase.id,
    title: r.testCase.title,
    preconditions: r.testCase.preconditions,
    expectedResult: r.testCase.expectedResult,
    steps: parseSteps(r.testCase.steps),
    severity: r.testCase.severity as SeverityValue,
    status: r.status as TestStatusValue,
    notes: r.notes ?? "",
    bug: r.bugTicket ? { id: r.bugTicket.id, key: r.bugTicket.key } : null,
  }));

  return (
    <RunExecution
      run={{
        id: run.id,
        name: run.name,
        buildLabel: run.buildLabel,
        status: run.status as RunStatusValue,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        project: run.project,
      }}
      items={items}
      canManage={canManageQa(access)}
    />
  );
}
