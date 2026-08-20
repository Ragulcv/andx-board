import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/access";
import { getBuildQuality, getVisibleProjects } from "@/lib/queries";
import { Badge, EmptyState } from "@/components/ui";
import {
  RUN_STATUS_LABEL,
  ScoreHero,
  ScoreVerdict,
  formatDay,
  runStatusVariant,
  type RunStatusValue,
} from "./shared";

export const metadata: Metadata = { title: "QA — AndX Board" };

export default async function QaHomePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const projects = await getVisibleProjects(viewer);

  // One grouped count instead of a query per project — it only exists to tell
  // "score of 100 because everything passes" apart from "no tests written yet".
  const caseCounts = await db.testCase.groupBy({
    by: ["projectId"],
    where: { projectId: { in: projects.map((p) => p.id) }, archived: false },
    _count: { _all: true },
  });
  const casesByProject = new Map(caseCounts.map((c) => [c.projectId, c._count._all]));

  const cards = await Promise.all(
    projects.map(async (project) => ({
      project,
      quality: await getBuildQuality(project.id, viewer),
      caseCount: casesByProject.get(project.id) ?? 0,
    })),
  );

  // Worst first: this page exists to surface the build you should not ship.
  cards.sort((a, b) => a.quality.score - b.quality.score);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 lg:px-8">
      <header className="mb-6">
        <h1 className="text-xl font-semibold">Quality</h1>
        <p className="mt-1 text-sm text-text-2">
          Test cases, runs and build quality for every project you can see.
        </p>
      </header>

      <section
        aria-labelledby="score-explainer"
        className="mb-8 rounded-lg border border-border bg-surface p-4"
      >
        <h2 id="score-explainer" className="text-sm font-medium">
          What the build-quality score means
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm leading-6 text-text-2">
          It is <span className="font-medium text-text">not a pass rate</span>. Every test case
          and every open bug is weighted by severity, so one failing blocker costs sixteen times
          what a failing trivial case does. Half the number is test health from the most recent
          run; the other half is the load of bugs still open. Above 80 is healthy, 50 to 80 needs
          attention, below 50 means do not ship.
        </p>
      </section>

      {cards.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Once you are added to a project, its build quality shows up here."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {cards.map(({ project, quality, caseCount }) => (
            <li key={project.id} className="min-w-0">
              <Link
                href={`/qa/${project.id}`}
                className="flex h-full min-w-0 gap-3 rounded-lg border border-border bg-surface p-3 transition-colors hover:border-border-strong sm:gap-4 sm:p-4"
              >
                <ScoreHero score={quality.score} size="md" className="shrink-0" />

                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: project.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-sm font-medium">{project.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-text-3">
                      {project.key}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-text-2">
                    <ScoreVerdict score={quality.score} />
                    {caseCount === 0 ? " — no test cases written yet" : null}
                  </p>

                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5">
                      <dt className="text-text-3">Open bugs</dt>
                      <dd className="font-medium tabular-nums">{quality.openBugCount}</dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <dt className="text-text-3">Blockers</dt>
                      <dd
                        className={`font-medium tabular-nums ${
                          quality.blockers > 0 ? "text-danger" : ""
                        }`}
                      >
                        {quality.blockers}
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-3 border-t border-border pt-2.5">
                    {quality.latestRun ? (
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Badge
                          variant={runStatusVariant(quality.latestRun.status as RunStatusValue)}
                          size="sm"
                          dot
                        >
                          {RUN_STATUS_LABEL[quality.latestRun.status as RunStatusValue]}
                        </Badge>
                        <span className="min-w-0 flex-1 truncate text-xs text-text-2">
                          {quality.latestRun.name}
                          {quality.latestRun.buildLabel
                            ? ` · ${quality.latestRun.buildLabel}`
                            : ""}
                        </span>
                        {quality.latestRun.completedAt ? (
                          <span className="shrink-0 text-[11px] text-text-3">
                            {formatDay(quality.latestRun.completedAt)}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <p className="text-xs text-text-3">No test run yet</p>
                    )}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
