"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, Button, EmptyState, TabPanel, Tabs } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  RUN_STATUS_LABEL,
  ScoreFormula,
  ScoreHero,
  ScoreVerdict,
  SeverityChip,
  StatusChip,
  TallyBar,
  formatDay,
  runStatusVariant,
  scoreTone,
  type RunStatusValue,
  type SeverityValue,
  type Tally,
  type TestStatusValue,
  type TestStep,
} from "../shared";
import { TestCaseModal } from "./TestCaseModal";
import { NewRunModal } from "./NewRunModal";

export type CaseRow = {
  id: string;
  title: string;
  preconditions: string | null;
  expectedResult: string | null;
  steps: TestStep[];
  severity: SeverityValue;
  lastResult: {
    status: TestStatusValue;
    executedAt: Date | null;
    runId: string;
    runName: string;
  } | null;
};

export type RunRow = {
  id: string;
  name: string;
  buildLabel: string | null;
  status: RunStatusValue;
  startedAt: Date;
  completedAt: Date | null;
  tally: Tally;
  total: number;
};

type Quality = {
  score: number;
  testScore: number | null;
  bugScore: number;
  tally: Tally;
  openBugCount: number;
  blockers: number;
  latestRun: {
    id: string;
    name: string;
    buildLabel: string | null;
    status: RunStatusValue;
    completedAt: Date | null;
  } | null;
};

type Props = {
  project: { id: string; name: string; key: string; color: string };
  quality: Quality;
  cases: CaseRow[];
  runs: RunRow[];
  blockers: { id: string; key: string; title: string }[];
  sprints: { id: string; name: string }[];
  canManage: boolean;
};

const TAB_PREFIX = "qa";

export function QaWorkspace({
  project,
  quality,
  cases,
  runs,
  blockers,
  sprints,
  canManage,
}: Props) {
  const [tab, setTab] = useState("overview");
  const [editing, setEditing] = useState<CaseRow | null>(null);
  const [caseModalOpen, setCaseModalOpen] = useState(false);
  const [runModalOpen, setRunModalOpen] = useState(false);
  /**
   * Bumped on every open so the modal remounts and seeds its form from the row
   * it was given, instead of syncing props into state on each render.
   */
  const [openCount, setOpenCount] = useState(0);

  function openNewCase() {
    setEditing(null);
    setOpenCount((n) => n + 1);
    setCaseModalOpen(true);
  }

  function openEditCase(row: CaseRow) {
    setEditing(row);
    setOpenCount((n) => n + 1);
    setCaseModalOpen(true);
  }

  function openNewRun() {
    setOpenCount((n) => n + 1);
    setRunModalOpen(true);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-6">
        <Link href="/qa" className="text-xs text-text-3 hover:text-text-2">
          Quality
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: project.color }}
            aria-hidden="true"
          />
          <h1 className="text-xl font-semibold">{project.name}</h1>
          <span className="font-mono text-xs text-text-3">{project.key}</span>
          <Link
            href={`/p/${project.id}`}
            className="min-h-11 w-full pt-3 text-xs font-medium text-accent hover:underline sm:ml-auto sm:min-h-0 sm:w-auto sm:pt-0"
          >
            Open board
          </Link>
        </div>
      </header>

      <Tabs
        idPrefix={TAB_PREFIX}
        label="QA sections"
        value={tab}
        onChange={setTab}
        className="mb-6"
        tabs={[
          { value: "overview", label: "Overview" },
          { value: "cases", label: "Test cases", count: cases.length },
          { value: "runs", label: "Runs", count: runs.length },
        ]}
      />

      <TabPanel idPrefix={TAB_PREFIX} value="overview" active={tab === "overview"}>
        <OverviewPanel quality={quality} blockers={blockers} projectId={project.id} />
      </TabPanel>

      <TabPanel idPrefix={TAB_PREFIX} value="cases" active={tab === "cases"}>
        <CasesPanel
          cases={cases}
          canManage={canManage}
          onNew={openNewCase}
          onEdit={openEditCase}
        />
      </TabPanel>

      <TabPanel idPrefix={TAB_PREFIX} value="runs" active={tab === "runs"}>
        <RunsPanel
          runs={runs}
          canManage={canManage}
          caseCount={cases.length}
          onNew={openNewRun}
        />
      </TabPanel>

      <TestCaseModal
        key={`case-${openCount}`}
        open={caseModalOpen}
        onClose={() => setCaseModalOpen(false)}
        projectId={project.id}
        testCase={editing}
      />

      <NewRunModal
        key={`run-${openCount}`}
        open={runModalOpen}
        onClose={() => setRunModalOpen(false)}
        projectId={project.id}
        cases={cases}
        sprints={sprints}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

function OverviewPanel({
  quality,
  blockers,
  projectId,
}: {
  quality: Quality;
  blockers: { id: string; key: string; title: string }[];
  projectId: string;
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center gap-5">
          <ScoreHero score={quality.score} size="lg" className="shrink-0" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-medium">
              Build quality — <ScoreVerdict score={quality.score} />
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-text-2">
              Severity-weighted, not a raw pass rate. A failing blocker costs sixteen times what
              a failing trivial case does, and the same weighting decides how much each open bug
              drags the number down.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <HalfScore
            label="Test health"
            score={quality.testScore}
            caption={
              quality.latestRun
                ? `From the latest run: ${quality.latestRun.name}`
                : "No run recorded yet"
            }
          />
          <HalfScore
            label="Bug load"
            score={quality.bugScore}
            caption={
              quality.openBugCount === 0
                ? "No open bugs"
                : `${quality.openBugCount} open ${
                    quality.openBugCount === 1 ? "bug" : "bugs"
                  }, ${quality.blockers} blocking`
            }
          />
        </div>
        <ScoreFormula className="mt-4" />
      </section>

      <section
        aria-labelledby="tally-heading"
        className="rounded-lg border border-border bg-surface p-5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="tally-heading" className="text-sm font-medium">
            Latest run results
          </h2>
          {quality.latestRun ? (
            <Link
              href={`/qa/run/${quality.latestRun.id}`}
              className="text-xs text-accent hover:underline"
            >
              Open {quality.latestRun.name}
            </Link>
          ) : null}
        </div>

        <TallyBar tally={quality.tally} className="mt-4" />
      </section>

      <section
        aria-labelledby="blockers-heading"
        className="rounded-lg border border-border bg-surface p-5"
      >
        <h2 id="blockers-heading" className="text-sm font-medium">
          Open blockers
        </h2>
        <p className="mt-1 text-xs text-text-2">
          Bugs at blocker severity. These alone can hold the score under 50.
        </p>

        {blockers.length === 0 ? (
          <p className="mt-4 text-sm text-text-3">Nothing blocking. Ship it.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border overflow-hidden rounded-lg border border-border">
            {blockers.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/t/${b.id}`}
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-surface-2"
                >
                  <SeverityChip severity="BLOCKER" />
                  <span className="shrink-0 font-mono text-[11px] text-text-3">{b.key}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{b.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <Link
          href={`/p/${projectId}`}
          className="mt-3 inline-block text-xs text-accent hover:underline"
        >
          See all bugs on the board
        </Link>
      </section>
    </div>
  );
}

function HalfScore({
  label,
  score,
  caption,
}: {
  label: string;
  score: number | null;
  caption: string;
}) {
  const tone = score === null ? null : scoreTone(score);
  return (
    <div className="rounded-lg border border-border bg-surface-2 p-4">
      <p className="text-[11px] uppercase tracking-wide text-text-3">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tabular-nums",
          tone === "success" && "text-success",
          tone === "warning" && "text-warning",
          tone === "danger" && "text-danger",
          tone === null && "text-text-3",
        )}
      >
        {score === null ? "—" : score}
      </p>
      <p className="mt-1 text-xs text-text-2">{caption}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Test cases
// ---------------------------------------------------------------------------

function CasesPanel({
  cases,
  canManage,
  onNew,
  onEdit,
}: {
  cases: CaseRow[];
  canManage: boolean;
  onNew: () => void;
  onEdit: (row: CaseRow) => void;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-text-2">
          {cases.length} active {cases.length === 1 ? "case" : "cases"}
        </p>
        {canManage ? (
          <Button size="sm" variant="primary" onClick={onNew} leadingIcon={<PlusIcon />}>
            New test case
          </Button>
        ) : null}
      </div>

      {cases.length === 0 ? (
        <EmptyState
          title="No test cases yet"
          description="A test case is written once and run against every build. Start with the flows that would embarrass you if they broke."
          action={canManage ? { label: "New test case", onClick: onNew } : undefined}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface">
          <table className="w-full min-w-[42rem] text-sm">
            <caption className="sr-only">Test cases in this project</caption>
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-text-3">
                <th scope="col" className="px-3 py-2 font-medium">
                  Test case
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Severity
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Steps
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Last result
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {cases.map((c) => (
                <tr key={c.id} className="hover:bg-surface-2">
                  <td className="px-3 py-2.5">
                    <span className="line-clamp-2">{c.title}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <SeverityChip severity={c.severity} />
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-text-2">{c.steps.length}</td>
                  <td className="px-3 py-2.5">
                    {c.lastResult ? (
                      <span className="flex items-center gap-2">
                        <StatusChip status={c.lastResult.status} />
                        <span className="text-[11px] text-text-3">
                          {formatDay(c.lastResult.executedAt)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs text-text-3">Never run</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {canManage ? (
                      <Button size="sm" variant="ghost" onClick={() => onEdit(c)}>
                        Edit
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Runs
// ---------------------------------------------------------------------------

function RunsPanel({
  runs,
  canManage,
  caseCount,
  onNew,
}: {
  runs: RunRow[];
  canManage: boolean;
  caseCount: number;
  onNew: () => void;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-text-2">
          {runs.length} {runs.length === 1 ? "run" : "runs"}
        </p>
        {canManage ? (
          <Button
            size="sm"
            variant="primary"
            onClick={onNew}
            disabled={caseCount === 0}
            leadingIcon={<PlusIcon />}
          >
            New run
          </Button>
        ) : null}
      </div>

      {runs.length === 0 ? (
        <EmptyState
          title="No runs yet"
          description={
            caseCount === 0
              ? "Write a test case first — a run executes the cases you already have."
              : "A run executes your test cases against one build and records what happened."
          }
          action={canManage && caseCount > 0 ? { label: "New run", onClick: onNew } : undefined}
        />
      ) : (
        <ul className="space-y-2">
          {runs.map((run) => {
            const executed = run.tally.pass + run.tally.fail + run.tally.blocked;
            const passRate = executed > 0 ? Math.round((run.tally.pass / executed) * 100) : null;
            return (
              <li key={run.id}>
                <Link
                  href={`/qa/run/${run.id}`}
                  className="block rounded-lg border border-border bg-surface p-4 transition-colors hover:border-border-strong"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {run.name}
                    </span>
                    {run.buildLabel ? (
                      <span className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-text-2">
                        {run.buildLabel}
                      </span>
                    ) : null}
                    <Badge variant={runStatusVariant(run.status)} size="sm" dot>
                      {RUN_STATUS_LABEL[run.status]}
                    </Badge>
                    <span className="shrink-0 text-[11px] text-text-3">
                      {formatDay(run.completedAt ?? run.startedAt)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center gap-3">
                    <TallyBar tally={run.tally} showLegend={false} className="min-w-0 flex-1" />
                    <span className="shrink-0 text-xs tabular-nums text-text-2">
                      {passRate === null ? "Not started" : `${passRate}% pass`}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-text-3">
                      {executed + run.tally.skipped} / {run.total} recorded
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="15"
      height="15"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}
