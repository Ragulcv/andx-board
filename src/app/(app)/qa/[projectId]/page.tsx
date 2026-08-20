import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { AccessError, canManageQa, getViewer, requireProjectAccess } from "@/lib/access";
import { getBuildQuality } from "@/lib/queries";
import { parseSteps, type SeverityValue, type TestStatusValue, type RunStatusValue } from "../shared";
import { QaWorkspace, type CaseRow, type RunRow } from "./QaWorkspace";

export const metadata: Metadata = { title: "QA — AndX Board" };

export default async function ProjectQaPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // A project the viewer cannot see must look identical to one that never
  // existed, so the access error collapses into a 404.
  const { access } = await requireProjectAccess(projectId, viewer).catch((err: unknown) => {
    if (err instanceof AccessError) notFound();
    throw err;
  });

  const [project, quality, cases, runs, blockers, sprints] = await Promise.all([
    db.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { id: true, name: true, key: true, color: true },
    }),
    getBuildQuality(projectId, viewer),
    db.testCase.findMany({
      where: { projectId, archived: false },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }],
      take: 500,
      select: {
        id: true,
        title: true,
        preconditions: true,
        expectedResult: true,
        steps: true,
        severity: true,
        results: {
          // Only executed rows, so "last result" never means a pre-created
          // UNTESTED placeholder from a run nobody has started.
          where: { executedAt: { not: null } },
          orderBy: { executedAt: "desc" },
          take: 1,
          select: {
            status: true,
            executedAt: true,
            testRun: { select: { id: true, name: true } },
          },
        },
      },
    }),
    db.testRun.findMany({
      where: { projectId },
      orderBy: { startedAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        buildLabel: true,
        status: true,
        startedAt: true,
        completedAt: true,
        results: { select: { status: true } },
      },
    }),
    db.ticket.findMany({
      where: { projectId, type: "BUG", closedAt: null, severity: "BLOCKER" },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, key: true, title: true },
    }),
    db.sprint.findMany({
      where: { projectId, status: { in: ["PLANNED", "ACTIVE"] } },
      orderBy: { startDate: "desc" },
      take: 20,
      select: { id: true, name: true },
    }),
  ]);

  const caseRows: CaseRow[] = cases.map((c) => {
    const last = c.results[0];
    return {
      id: c.id,
      title: c.title,
      preconditions: c.preconditions,
      expectedResult: c.expectedResult,
      steps: parseSteps(c.steps),
      severity: c.severity as SeverityValue,
      lastResult: last
        ? {
            status: last.status as TestStatusValue,
            executedAt: last.executedAt,
            runId: last.testRun.id,
            runName: last.testRun.name,
          }
        : null,
    };
  });

  const runRows: RunRow[] = runs.map((r) => {
    const tally = { pass: 0, fail: 0, blocked: 0, skipped: 0, untested: 0 };
    for (const result of r.results) {
      if (result.status === "PASS") tally.pass++;
      else if (result.status === "FAIL") tally.fail++;
      else if (result.status === "BLOCKED") tally.blocked++;
      else if (result.status === "SKIPPED") tally.skipped++;
      else tally.untested++;
    }
    return {
      id: r.id,
      name: r.name,
      buildLabel: r.buildLabel,
      status: r.status as RunStatusValue,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      tally,
      total: r.results.length,
    };
  });

  return (
    <QaWorkspace
      project={project}
      quality={quality}
      cases={caseRows}
      runs={runRows}
      blockers={blockers}
      sprints={sprints}
      canManage={canManageQa(access)}
    />
  );
}
