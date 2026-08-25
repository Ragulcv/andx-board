/**
 * Shared QA vocabulary — severity, test status and the score treatment.
 *
 * Hook-free on purpose so both the server pages and the client screens can use
 * the same components without two copies drifting apart.
 *
 * The enum values are re-declared here as string unions rather than imported
 * from the Prisma client: these render inside client components, and the
 * generated client is far too heavy to pull into the browser bundle for five
 * string constants.
 */

import { cn } from "@/lib/cn";

export const SEVERITIES = ["BLOCKER", "CRITICAL", "MAJOR", "MINOR", "TRIVIAL"] as const;
export type SeverityValue = (typeof SEVERITIES)[number];

export const TEST_STATUSES = ["PASS", "FAIL", "BLOCKED", "SKIPPED", "UNTESTED"] as const;
export type TestStatusValue = (typeof TEST_STATUSES)[number];

export type RunStatusValue = "IN_PROGRESS" | "COMPLETED" | "ABANDONED";

export type TestStep = { action: string; expected: string };

/** Steps are JSON in the database, so never assume the shape on the way out. */
export function parseSteps(value: unknown): TestStep[] {
  if (!Array.isArray(value)) return [];
  const out: TestStep[] = [];
  for (const raw of value) {
    if (typeof raw !== "object" || raw === null) continue;
    const step = raw as { action?: unknown; expected?: unknown };
    out.push({
      action: typeof step.action === "string" ? step.action : "",
      expected: typeof step.expected === "string" ? step.expected : "",
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Severity — deliberately NOT a pill.
//
// Priority already owns the pill-shaped Badge everywhere else in the app.
// Severity is the QA dimension, so it gets its own shape: square corners, an
// outline, uppercase micro-type and a level meter. You can tell the two apart
// across a room, which is the whole point of keeping the fields separate.
// ---------------------------------------------------------------------------

const SEVERITY_LEVEL: Record<SeverityValue, number> = {
  BLOCKER: 3,
  CRITICAL: 3,
  MAJOR: 2,
  MINOR: 1,
  TRIVIAL: 1,
};

const SEVERITY_TONE: Record<SeverityValue, string> = {
  BLOCKER: "border-danger bg-danger-soft text-danger",
  CRITICAL: "border-danger/40 bg-danger-soft text-danger",
  MAJOR: "border-warning/40 bg-warning-soft text-warning",
  MINOR: "border-info/40 bg-info-soft text-info",
  TRIVIAL: "border-border bg-surface-2 text-text-3",
};

export const SEVERITY_LABEL: Record<SeverityValue, string> = {
  BLOCKER: "Blocker",
  CRITICAL: "Critical",
  MAJOR: "Major",
  MINOR: "Minor",
  TRIVIAL: "Trivial",
};

function SeverityMeter({ level }: { level: number }) {
  return (
    <svg
      viewBox="0 0 12 12"
      width="11"
      height="11"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      className="shrink-0"
    >
      <path d="M2 9.5V7.5" opacity={level >= 1 ? 1 : 0.3} />
      <path d="M6 9.5V5.5" opacity={level >= 2 ? 1 : 0.3} />
      <path d="M10 9.5V3" opacity={level >= 3 ? 1 : 0.3} />
    </svg>
  );
}

export function SeverityChip({
  severity,
  className,
}: {
  severity: SeverityValue;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5",
        "text-[10px] font-semibold uppercase tracking-[0.08em] whitespace-nowrap",
        SEVERITY_TONE[severity],
        className,
      )}
    >
      <SeverityMeter level={SEVERITY_LEVEL[severity]} />
      {SEVERITY_LABEL[severity]}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Test status
// ---------------------------------------------------------------------------

export const STATUS_LABEL: Record<TestStatusValue, string> = {
  PASS: "Pass",
  FAIL: "Fail",
  BLOCKED: "Blocked",
  SKIPPED: "Skipped",
  UNTESTED: "Untested",
};

/** Text/background pair per status, used by chips, dots and the tally bar. */
export const STATUS_TEXT: Record<TestStatusValue, string> = {
  PASS: "text-success",
  FAIL: "text-danger",
  BLOCKED: "text-warning",
  SKIPPED: "text-text-2",
  UNTESTED: "text-text-3",
};

export const STATUS_FILL: Record<TestStatusValue, string> = {
  PASS: "bg-success",
  FAIL: "bg-danger",
  BLOCKED: "bg-warning",
  SKIPPED: "bg-border-strong",
  UNTESTED: "bg-surface-3",
};

const STATUS_SOFT: Record<TestStatusValue, string> = {
  PASS: "bg-success-soft text-success",
  FAIL: "bg-danger-soft text-danger",
  BLOCKED: "bg-warning-soft text-warning",
  SKIPPED: "bg-surface-2 text-text-2",
  UNTESTED: "bg-surface-2 text-text-3",
};

export function StatusChip({
  status,
  className,
}: {
  status: TestStatusValue;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium",
        STATUS_SOFT[status],
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", STATUS_FILL[status])} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Build quality score
// ---------------------------------------------------------------------------

export type ScoreTone = "success" | "warning" | "danger";

/** Above 80 healthy, 50-80 watch it, below 50 do not ship. */
export function scoreTone(score: number): ScoreTone {
  if (score > 80) return "success";
  if (score >= 50) return "warning";
  return "danger";
}

const TONE_TEXT: Record<ScoreTone, string> = {
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

const TONE_SOFT: Record<ScoreTone, string> = {
  success: "bg-success-soft",
  warning: "bg-warning-soft",
  danger: "bg-danger-soft",
};

export const SCORE_VERDICT: Record<ScoreTone, string> = {
  success: "Healthy",
  warning: "Needs attention",
  danger: "Do not ship",
};

export function ScoreHero({
  score,
  size = "md",
  className,
}: {
  score: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const tone = scoreTone(score);
  return (
    <div
      className={cn(
        "inline-flex flex-col items-center justify-center rounded-lg",
        TONE_SOFT[tone],
        size === "lg" ? "size-28" : size === "md" ? "size-20" : "size-14",
        className,
      )}
    >
      <span
        className={cn(
          "font-semibold tabular-nums leading-none",
          TONE_TEXT[tone],
          size === "lg" ? "text-5xl" : size === "md" ? "text-3xl" : "text-xl",
        )}
      >
        {score}
      </span>
      <span className={cn("mt-1 text-[10px] uppercase tracking-wide", TONE_TEXT[tone])}>
        {size === "sm" ? "score" : "out of 100"}
      </span>
    </div>
  );
}

export function ScoreVerdict({ score, className }: { score: number; className?: string }) {
  const tone = scoreTone(score);
  return <span className={cn("font-medium", TONE_TEXT[tone], className)}>{SCORE_VERDICT[tone]}</span>;
}

/** The exact arithmetic behind the score, kept beside the shared score UI. */
export function ScoreFormula({ className }: { className?: string }) {
  return (
    <div className={cn("rounded-lg border border-border bg-surface-2/60 p-3", className)}>
      <dl className="grid gap-3 text-xs sm:grid-cols-3">
        <div>
          <dt className="font-medium text-text">1. Test health</dt>
          <dd className="mt-1 leading-5 text-text-2">
            Passed severity points ÷ executed severity points × 100.
            Skipped and untested cases are excluded.
          </dd>
        </div>
        <div>
          <dt className="font-medium text-text">2. Bug load</dt>
          <dd className="mt-1 leading-5 text-text-2">
            100 − (2 × open-bug severity points), with a minimum of 0.
            Bugs without a severity count as Minor.
          </dd>
        </div>
        <div>
          <dt className="font-medium text-text">3. Final score</dt>
          <dd className="mt-1 leading-5 text-text-2">
            Average of test health and bug load. Until a run completes, bug load is used alone.
          </dd>
        </div>
      </dl>
      <p className="mt-3 border-t border-border pt-2.5 text-[11px] leading-5 text-text-3">
        Severity points: Blocker 16 · Critical 8 · Major 4 · Minor 2 · Trivial 1.
        Scores above 80 are healthy; 50–80 needs attention; below 50 means do not ship.
      </p>
    </div>
  );
}

export type Tally = {
  pass: number;
  fail: number;
  blocked: number;
  skipped: number;
  untested: number;
};

const TALLY_ORDER: { key: keyof Tally; status: TestStatusValue }[] = [
  { key: "pass", status: "PASS" },
  { key: "fail", status: "FAIL" },
  { key: "blocked", status: "BLOCKED" },
  { key: "skipped", status: "SKIPPED" },
  { key: "untested", status: "UNTESTED" },
];

/** Stacked bar of a run's results, with a legend that carries the raw counts. */
export function TallyBar({
  tally,
  showLegend = true,
  className,
}: {
  tally: Tally;
  showLegend?: boolean;
  className?: string;
}) {
  const total = TALLY_ORDER.reduce((sum, t) => sum + tally[t.key], 0);

  return (
    <div className={className}>
      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-2"
        role="img"
        aria-label={
          total === 0
            ? "No results recorded"
            : TALLY_ORDER.filter((t) => tally[t.key] > 0)
                .map((t) => `${tally[t.key]} ${STATUS_LABEL[t.status].toLowerCase()}`)
                .join(", ")
        }
      >
        {total > 0
          ? TALLY_ORDER.filter((t) => tally[t.key] > 0).map((t) => (
              <span
                key={t.key}
                className={STATUS_FILL[t.status]}
                style={{ width: `${(tally[t.key] / total) * 100}%` }}
              />
            ))
          : null}
      </div>

      {showLegend ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
          {TALLY_ORDER.map((t) => (
            <li key={t.key} className="flex items-center gap-1.5 text-xs text-text-2">
              <span
                className={cn("size-2 rounded-full", STATUS_FILL[t.status])}
                aria-hidden="true"
              />
              {STATUS_LABEL[t.status]}
              <span className="font-medium tabular-nums text-text">{tally[t.key]}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Run status
// ---------------------------------------------------------------------------

export const RUN_STATUS_LABEL: Record<RunStatusValue, string> = {
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  ABANDONED: "Abandoned",
};

export function runStatusVariant(status: RunStatusValue): "info" | "success" | "neutral" {
  if (status === "IN_PROGRESS") return "info";
  if (status === "COMPLETED") return "success";
  return "neutral";
}

/** Short, unambiguous date for run lists and cards. */
export function formatDay(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
