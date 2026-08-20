"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Badge, Button, EmptyState, Modal, Textarea, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { abandonTestRun, completeTestRun, fileBugFromFailure, recordResult } from "@/lib/actions/qa";
import {
  RUN_STATUS_LABEL,
  STATUS_FILL,
  STATUS_LABEL,
  SeverityChip,
  StatusChip,
  formatDay,
  runStatusVariant,
  type RunStatusValue,
  type SeverityValue,
  type TestStatusValue,
  type TestStep,
} from "../../shared";

export type RunItem = {
  testCaseId: string;
  title: string;
  preconditions: string | null;
  expectedResult: string | null;
  steps: TestStep[];
  severity: SeverityValue;
  status: TestStatusValue;
  notes: string;
  bug: { id: string; key: string } | null;
};

type Run = {
  id: string;
  name: string;
  buildLabel: string | null;
  status: RunStatusValue;
  startedAt: Date;
  completedAt: Date | null;
  project: { id: string; name: string; key: string; color: string };
};

type Props = {
  run: Run;
  items: RunItem[];
  canManage: boolean;
};

/** The parts of a row a local action can be ahead of the server on. */
type Override = { status?: TestStatusValue; bug?: { id: string; key: string } };

/** The four verdicts, in the order a tester reaches for them. */
const ACTIONS: {
  status: TestStatusValue;
  shortcut: string;
  label: string;
  tone: string;
}[] = [
  { status: "PASS", shortcut: "P", label: "Pass", tone: "border-success/50 bg-success-soft text-success" },
  { status: "FAIL", shortcut: "F", label: "Fail", tone: "border-danger/50 bg-danger-soft text-danger" },
  { status: "BLOCKED", shortcut: "B", label: "Blocked", tone: "border-warning/50 bg-warning-soft text-warning" },
  { status: "SKIPPED", shortcut: "S", label: "Skip", tone: "border-border bg-surface-2 text-text-2" },
];

export function RunExecution({ run, items: initialItems, canManage }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [, startTransition] = useTransition();

  const [activeIndex, setActiveIndex] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  // More than one case can be saving while keyboard execution moves ahead.
  // Track every in-flight case so an earlier response cannot make the run look
  // fully settled while a later verdict is still being written.
  const [busyCaseCounts, setBusyCaseCounts] = useState<Map<string, number>>(
    () => new Map(),
  );
  /**
   * Optimistic layer over the server rows rather than a copy of them: recording
   * a result revalidates this page, and a mirrored copy would need syncing back
   * on every payload. An override that matches the server is simply redundant,
   * and rolling one back is how a failed write undoes itself.
   */
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  /** Notes are drafts, never overwritten by a revalidation mid-typing. */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [confirmAbandon, setConfirmAbandon] = useState(false);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // A tester can revise a verdict before its first write returns. Keep writes
  // for the same case ordered so the latest on-screen decision is also the
  // final database value; different cases may still save concurrently.
  const writeChains = useRef<Map<string, Promise<void>>>(new Map());
  const writeVersions = useRef<Map<string, number>>(new Map());

  const items = useMemo(
    () =>
      initialItems.map((item) => {
        const override = overrides[item.testCaseId];
        return override ? { ...item, ...override } : item;
      }),
    [initialItems, overrides],
  );

  const locked = run.status !== "IN_PROGRESS" || !canManage;
  const active = items[activeIndex];
  const recorded = items.filter((i) => i.status !== "UNTESTED").length;
  const noteFor = (item: RunItem) => drafts[item.testCaseId] ?? item.notes;
  const markBusy = (caseId: string) =>
    setBusyCaseCounts((current) => {
      const next = new Map(current);
      next.set(caseId, (next.get(caseId) ?? 0) + 1);
      return next;
    });
  const clearBusy = (caseId: string) =>
    setBusyCaseCounts((current) => {
      const next = new Map(current);
      const remaining = (next.get(caseId) ?? 1) - 1;
      if (remaining > 0) next.set(caseId, remaining);
      else next.delete(caseId);
      return next;
    });

  const move = useCallback(
    (delta: number) => {
      setActiveIndex((current) => {
        const next = current + delta;
        if (next < 0 || next >= items.length) return current;
        return next;
      });
    },
    [items.length],
  );

  /** After a verdict, jump to the next case still awaiting one. */
  const advanceFrom = useCallback(
    (from: number) => {
      const nextUntested = items.findIndex(
        (item, i) => i > from && item.status === "UNTESTED",
      );
      if (nextUntested !== -1) {
        setActiveIndex(nextUntested);
        return;
      }
      const anyUntested = items.findIndex(
        (item, i) => i !== from && item.status === "UNTESTED",
      );
      setActiveIndex(anyUntested !== -1 ? anyUntested : Math.min(from + 1, items.length - 1));
    },
    [items],
  );

  const record = useCallback(
    (status: TestStatusValue, index = activeIndex) => {
      const item = items[index];
      if (!item || locked) return;

      const previousStatus = item.status;
      setOverrides((prev) => ({
        ...prev,
        [item.testCaseId]: { ...prev[item.testCaseId], status },
      }));
      setAnnouncement(
        `Case ${index + 1} of ${items.length}, ${item.title}, marked ${STATUS_LABEL[
          status
        ].toLowerCase()}`,
      );
      markBusy(item.testCaseId);

      const caseId = item.testCaseId;
      const version = (writeVersions.current.get(caseId) ?? 0) + 1;
      writeVersions.current.set(caseId, version);
      const previousWrite = writeChains.current.get(caseId) ?? Promise.resolve();
      let currentWrite = Promise.resolve();

      startTransition(() => {
        currentWrite = (async () => {
          try {
            await previousWrite.catch(() => undefined);
            const result = await recordResult({
              testRunId: run.id,
              testCaseId: caseId,
              status,
              notes: (drafts[caseId] ?? item.notes) || null,
            });

            // An older failed write must not roll back a newer optimistic
            // verdict that is already queued behind it.
            if (!result.ok && writeVersions.current.get(caseId) === version) {
              setOverrides((prev) => ({
                ...prev,
                [caseId]: { ...prev[caseId], status: previousStatus },
              }));
              setAnnouncement(`Could not record ${item.title}`);
              toast("Could not record the result", {
                variant: "error",
                description: result.error,
              });
            }
          } finally {
            clearBusy(caseId);
            if (writeChains.current.get(caseId) === currentWrite) {
              writeChains.current.delete(caseId);
            }
          }
        })();
        return currentWrite;
      });
      writeChains.current.set(caseId, currentWrite);

      // A failure needs a note and probably a bug, so stay on it. Everything
      // else moves on immediately — that is where the speed comes from.
      if (status !== "FAIL") advanceFrom(index);
    },
    [activeIndex, items, locked, drafts, run.id, toast, advanceFrom],
  );

  // Verdict shortcuts require Alt so a single key can never mutate a run while
  // someone is using another control. Navigation stays available only from
  // non-interactive page content.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const interactive = Boolean(
        target?.closest(
          'a,button,input,textarea,select,summary,[contenteditable="true"],[role="button"],[role="link"]',
        ),
      );

      const key = e.key.toLowerCase();
      if (!interactive && !e.metaKey && !e.ctrlKey && !e.altKey && (key === "j" || e.key === "ArrowDown")) {
        e.preventDefault();
        move(1);
        return;
      }
      if (!interactive && !e.metaKey && !e.ctrlKey && !e.altKey && (key === "k" || e.key === "ArrowUp")) {
        e.preventDefault();
        move(-1);
        return;
      }

      if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || interactive) return;
      const action = ACTIONS.find((a) => a.shortcut.toLowerCase() === key);
      if (action) {
        e.preventDefault();
        record(action.status);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [move, record]);

  // Keep the highlighted row visible when moving by keyboard.
  useEffect(() => {
    rowRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  function saveNote(item: RunItem) {
    if (locked) return;
    markBusy(item.testCaseId);
    startTransition(async () => {
      const result = await recordResult({
        testRunId: run.id,
        testCaseId: item.testCaseId,
        status: item.status,
        notes: noteFor(item) || null,
      });
      clearBusy(item.testCaseId);
      if (!result.ok) {
        toast("Could not save the note", { variant: "error", description: result.error });
        return;
      }
      setAnnouncement(`Note saved for ${item.title}`);
    });
  }

  function fileBug(item: RunItem) {
    if (locked) return;
    markBusy(item.testCaseId);
    startTransition(async () => {
      // The bug description embeds the note, so persist it first.
      const saved = await recordResult({
        testRunId: run.id,
        testCaseId: item.testCaseId,
        status: item.status,
        notes: noteFor(item) || null,
      });
      if (!saved.ok) {
        clearBusy(item.testCaseId);
        toast("Could not save the note", { variant: "error", description: saved.error });
        return;
      }

      const result = await fileBugFromFailure({
        testRunId: run.id,
        testCaseId: item.testCaseId,
      });
      clearBusy(item.testCaseId);

      if (!result.ok) {
        toast("Could not file the bug", { variant: "error", description: result.error });
        return;
      }

      setOverrides((prev) => ({
        ...prev,
        [item.testCaseId]: {
          ...prev[item.testCaseId],
          bug: { id: result.data.ticketId, key: result.data.key },
        },
      }));
      setAnnouncement(`Bug ${result.data.key} linked to ${item.title}`);
      toast(
        result.data.created
          ? `Filed ${result.data.key}`
          : `Already linked to ${result.data.key}`,
        { variant: "success" },
      );
    });
  }

  function complete() {
    startTransition(async () => {
      const result = await completeTestRun(run.id);
      if (!result.ok) {
        toast("Could not complete the run", { variant: "error", description: result.error });
        return;
      }
      toast("Run completed", { variant: "success" });
      router.refresh();
    });
  }

  function abandon() {
    startTransition(async () => {
      const result = await abandonTestRun(run.id);
      if (!result.ok) {
        toast("Could not abandon the run", { variant: "error", description: result.error });
        return;
      }
      setConfirmAbandon(false);
      toast("Run abandoned", { variant: "success" });
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <header className="mb-5">
        <Link
          href={`/qa/${run.project.id}`}
          className="text-xs text-text-3 hover:text-text-2"
        >
          {run.project.name} quality
        </Link>

        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{run.name}</h1>
          {run.buildLabel ? (
            <span className="rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-text-2">
              {run.buildLabel}
            </span>
          ) : null}
          <Badge variant={runStatusVariant(run.status)} size="sm" dot>
            {RUN_STATUS_LABEL[run.status]}
          </Badge>
          <span className="text-[11px] text-text-3">
            started {formatDay(run.startedAt)}
          </span>

          {run.status === "IN_PROGRESS" && canManage ? (
            <div className="ml-auto flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirmAbandon(true)} disabled={busyCaseCounts.size > 0}>
                Abandon
              </Button>
              <Button variant="primary" size="sm" onClick={complete} disabled={busyCaseCounts.size > 0}>
                Complete run
              </Button>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div
            className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2"
            role="img"
            aria-label={`${recorded} of ${items.length} results recorded`}
          >
            <span
              className="block h-full rounded-full bg-accent transition-[width] duration-200"
              style={{
                width: `${items.length === 0 ? 0 : (recorded / items.length) * 100}%`,
              }}
            />
          </div>
          <span className="shrink-0 text-xs tabular-nums text-text-2">
            {recorded} of {items.length} recorded
          </span>
        </div>
      </header>

      {locked ? (
        <p className="mb-4 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-2">
          {run.status === "IN_PROGRESS"
            ? "You have read-only access to this project, so results cannot be recorded here."
            : "This run is closed. Its results are the permanent record of that build."}
        </p>
      ) : null}

      {items.length === 0 || !active ? (
        <EmptyState
          title="This run has no cases"
          description="Start a new run once the project has at least one active test case."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[19rem_1fr] lg:items-start">
          <nav
            aria-label="Cases in this run"
            className="max-h-[70vh] overflow-y-auto rounded-lg border border-border bg-surface lg:sticky lg:top-6"
          >
            <ul className="divide-y divide-border">
              {items.map((item, index) => (
                <li key={item.testCaseId}>
                  <button
                    type="button"
                    ref={(node) => {
                      rowRefs.current[index] = node;
                    }}
                    onClick={() => setActiveIndex(index)}
                    aria-current={index === activeIndex ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors",
                      index === activeIndex
                        ? "bg-accent-soft"
                        : "hover:bg-surface-2",
                    )}
                  >
                    <span
                      className={cn("size-2 shrink-0 rounded-full", STATUS_FILL[item.status])}
                      aria-hidden="true"
                    />
                    <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-text-3">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm">{item.title}</span>
                    {item.bug ? (
                      <span className="shrink-0 font-mono text-[10px] text-danger">
                        {item.bug.key}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section
            aria-label="Active test case"
            className="rounded-lg border border-border bg-surface p-5"
          >
            <div className="flex flex-wrap items-start gap-2">
              <span className="text-[11px] tabular-nums text-text-3">
                Case {activeIndex + 1} of {items.length}
              </span>
              <span className="ml-auto flex items-center gap-2">
                <SeverityChip severity={active.severity} />
                <StatusChip status={active.status} />
              </span>
            </div>

            <h2 className="mt-2 text-base font-medium">{active.title}</h2>

            {active.preconditions ? (
              <div className="mt-4">
                <h3 className="text-[11px] uppercase tracking-wide text-text-3">
                  Preconditions
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-text-2">
                  {active.preconditions}
                </p>
              </div>
            ) : null}

            <div className="mt-4">
              <h3 className="text-[11px] uppercase tracking-wide text-text-3">Steps</h3>
              {active.steps.length === 0 ? (
                <p className="mt-1 text-sm text-text-3">No steps recorded on this case.</p>
              ) : (
                <ol className="mt-2 space-y-2">
                  {active.steps.map((step, i) => (
                    <li key={i} className="flex gap-3 rounded-md bg-surface-2 px-3 py-2">
                      <span className="mt-0.5 w-4 shrink-0 text-right text-xs tabular-nums text-text-3">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm">{step.action}</p>
                        {step.expected ? (
                          <p className="mt-0.5 text-xs text-text-2">
                            <span className="text-text-3">Expected: </span>
                            {step.expected}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {active.expectedResult ? (
              <div className="mt-4">
                <h3 className="text-[11px] uppercase tracking-wide text-text-3">
                  Overall expected result
                </h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-text-2">
                  {active.expectedResult}
                </p>
              </div>
            ) : null}

            <div className="mt-5 border-t border-border pt-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {ACTIONS.map((action) => {
                  const selected = active.status === action.status;
                  return (
                    <button
                      key={action.status}
                      type="button"
                      disabled={locked || busyCaseCounts.size > 0}
                      aria-pressed={selected}
                      onClick={() => record(action.status)}
                      className={cn(
                        "flex h-14 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm font-medium transition-colors",
                        "disabled:pointer-events-none disabled:opacity-50",
                        action.tone,
                        selected ? "ring-2 ring-current" : "hover:brightness-95",
                      )}
                    >
                      <span>{action.label}</span>
                      <kbd className="rounded-sm border border-border bg-surface px-1 font-mono text-[10px] font-normal text-text-2">
                        Alt+{action.shortcut}
                      </kbd>
                    </button>
                  );
                })}
              </div>

              <p className="mt-2.5 text-[11px] text-text-3">
                Shortcuts: Alt+P pass, Alt+F fail, Alt+B blocked, Alt+S skip. J or arrow down
                selects the next case; K or arrow up selects the previous. Shortcuts never run
                while an interactive control has focus.
              </p>
            </div>

            {active.status === "FAIL" || active.status === "BLOCKED" ? (
              <div className="mt-4 rounded-lg border border-danger/40 bg-danger-soft/40 p-3">
                <Textarea
                  label="What happened"
                  minRows={2}
                  value={noteFor(active)}
                  disabled={locked}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [active.testCaseId]: e.target.value }))
                  }
                  placeholder="What you saw instead, and anything needed to reproduce it"
                />

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={locked || busyCaseCounts.size > 0}
                    onClick={() => saveNote(active)}
                  >
                    Save note
                  </Button>

                  {active.bug ? (
                    <Link
                      href={`/t/${active.bug.id}`}
                      className="inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
                    >
                      <BugIcon />
                      Bug {active.bug.key} filed
                    </Link>
                  ) : (
                    <Button
                      size="sm"
                      variant="danger"
                      leadingIcon={<BugIcon />}
                      disabled={locked || busyCaseCounts.size > 0}
                      onClick={() => fileBug(active)}
                    >
                      File bug
                    </Button>
                  )}

                  <span className="text-[11px] text-text-3">
                    The bug inherits this case&apos;s severity and its steps.
                  </span>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      )}
      {confirmAbandon ? (
        <Modal
          open
          onClose={() => setConfirmAbandon(false)}
          title="Abandon this run?"
          description="Recorded results remain in the audit trail, but this run will not affect build quality."
          footer={
            <>
              <Button onClick={() => setConfirmAbandon(false)}>Keep testing</Button>
              <Button variant="danger" onClick={abandon}>Abandon run</Button>
            </>
          }
        >
          <p className="text-sm text-text-2">Use this for a run started against the wrong build or case set.</p>
        </Modal>
      ) : null}
    </div>
  );
}

function BugIcon() {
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
      strokeLinejoin="round"
    >
      <path d="M9 7.5a3 3 0 0 1 6 0" />
      <path d="M7.5 10.5a4.5 4.5 0 0 1 9 0v3a4.5 4.5 0 0 1-9 0Z" />
      <path d="M7.5 12H4.5M19.5 12h-3M7.9 8.6 5.6 6.9M18.4 6.9l-2.3 1.7M7.9 15.4l-2.3 1.7M18.4 17.1l-2.3-1.7" />
    </svg>
  );
}
