"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { completeOnboarding, saveOnboardingStep } from "@/lib/actions/onboarding";

// Type-only, so the server-side module it lives in is erased from this bundle.
import type { Track } from "@/lib/onboarding";
export type { Track };

export type TourProject = { id: string; name: string };

export type TourAnswers = Record<string, string | string[]>;

type Question = {
  key: string;
  prompt: string;
  /** Multi lets someone pick several projects; single is one tap and moves on. */
  mode: "single" | "multi";
  options: { value: string; label: string }[];
  /** Shown instead of the options when there is nothing to pick from yet. */
  emptyNote?: string;
};

type Step = {
  id: string;
  title: string;
  line: string;
  visual?: ReactNode;
  question?: Question;
};

// ---------------------------------------------------------------------------
// Visuals — deliberately hand-drawn mocks, not the real components. They stay
// legible at this size and never break when the real UI changes.
// ---------------------------------------------------------------------------

function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="rounded-xl border border-border bg-surface p-3 shadow-sm"
    >
      {children}
    </div>
  );
}

function Line({ w }: { w: string }) {
  return <div className={cn("h-1.5 rounded-full bg-surface-3", w)} />;
}

function MiniBoard() {
  const columns = [
    { name: "To do", cards: 2, active: -1 },
    { name: "Doing", cards: 2, active: 0 },
    { name: "Done", cards: 1, active: -1 },
  ];
  return (
    <Frame>
      <div className="grid grid-cols-3 gap-2">
        {columns.map((col) => (
          <div key={col.name} className="rounded-lg bg-surface-2 p-2">
            <p className="mb-2 text-[9px] uppercase tracking-wider text-text-3">
              {col.name}
            </p>
            <div className="space-y-1.5">
              {Array.from({ length: col.cards }).map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    "space-y-1 rounded-md border bg-surface p-1.5",
                    i === col.active
                      ? "border-accent shadow-sm"
                      : "border-border",
                  )}
                >
                  <Line w="w-4/5" />
                  <Line w="w-1/2" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function MiniCapture() {
  return (
    <Frame>
      <div className="flex items-start gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
          <svg viewBox="0 0 24 24" fill="none" width="14" height="14">
            <path
              d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3ZM5 11a7 7 0 0 0 14 0M12 18v3"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-text-2">
            &ldquo;login redirect breaks on mobile safari&rdquo;
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {["Bug", "AXP", "High"].map((chip) => (
              <span
                key={chip}
                className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[9px] text-text-3"
              >
                {chip}
              </span>
            ))}
            <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9px] text-accent">
              Draft ready
            </span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function MiniPr() {
  return (
    <Frame>
      <div className="flex items-center gap-2.5">
        <svg viewBox="0 0 24 24" fill="none" width="16" height="16" className="text-text-3">
          <path
            d="M6 9v9m0-9a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 9v2a3 3 0 0 1-3 3H9m9-5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] text-text">
            <span className="font-mono text-text-3">#128</span> rate limit on
            capture
          </p>
          <div className="mt-1"><Line w="w-2/3" /></div>
        </div>
        <span className="shrink-0 rounded-full bg-success-soft px-1.5 py-0.5 text-[9px] text-success">
          Checks pass
        </span>
      </div>
    </Frame>
  );
}

function MiniContext() {
  return (
    <Frame>
      <div className="space-y-1.5">
        {[
          { label: "CLAUDE.md", when: "today", diff: "+14 / -3", live: true },
          { label: "CLAUDE.md", when: "3 days ago", diff: "+6 / -1", live: false },
        ].map((row) => (
          <div
            key={row.when}
            className={cn(
              "flex items-center gap-2 rounded-md border px-2 py-1.5",
              row.live ? "border-accent bg-accent-soft" : "border-border bg-surface-2",
            )}
          >
            <svg viewBox="0 0 24 24" fill="none" width="14" height="14" className="text-text-3">
              <path
                d="M14 3v5h5M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="flex-1 text-[10px] text-text-2">{row.label}</span>
            <span className="font-mono text-[9px] text-text-3">{row.diff}</span>
            <span className="text-[9px] text-text-3">{row.when}</span>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function MiniTestCase() {
  return (
    <Frame>
      <p className="text-[11px] font-medium text-text">Checkout with a saved card</p>
      <ol className="mt-2 space-y-1.5">
        {["Open cart", "Pick saved card", "Confirm"].map((stepText, i) => (
          <li key={stepText} className="flex items-center gap-2">
            <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-surface-2 text-[9px] text-text-3">
              {i + 1}
            </span>
            <span className="text-[10px] text-text-2">{stepText}</span>
            <span className="flex-1"><Line w="w-full" /></span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function MiniRun() {
  const rows = [
    { name: "Sign in", state: "Pass", tone: "bg-success-soft text-success" },
    { name: "Checkout", state: "Fail", tone: "bg-danger-soft text-danger" },
    { name: "Refund", state: "Blocked", tone: "bg-warning-soft text-warning" },
  ];
  return (
    <Frame>
      <div className="space-y-1.5">
        {rows.map((row) => (
          <div
            key={row.name}
            className="flex items-center gap-2 rounded-md bg-surface-2 px-2 py-1.5"
          >
            <span className="flex-1 text-[10px] text-text-2">{row.name}</span>
            <span className={cn("rounded-full px-1.5 py-0.5 text-[9px]", row.tone)}>
              {row.state}
            </span>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function MiniFailToBug() {
  return (
    <Frame>
      <div className="flex items-center gap-2">
        <div className="flex-1 rounded-md bg-surface-2 px-2 py-1.5">
          <p className="text-[10px] text-text-2">Checkout</p>
          <span className="mt-1 inline-block rounded-full bg-danger-soft px-1.5 py-0.5 text-[9px] text-danger">
            Fail
          </span>
        </div>
        <svg viewBox="0 0 24 24" fill="none" width="18" height="18" className="shrink-0 text-text-3">
          <path
            d="M4 12h16m0 0-5-5m5 5-5 5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="flex-1 rounded-md border border-border bg-surface px-2 py-1.5">
          <p className="font-mono text-[9px] text-text-3">AXP-58</p>
          <p className="truncate text-[10px] text-text">Saved card declined</p>
        </div>
      </div>
    </Frame>
  );
}

function MiniScore() {
  return (
    <Frame>
      <div className="flex items-end gap-3">
        <p className="text-2xl font-semibold tabular-nums text-text">78</p>
        <div className="min-w-0 flex-1 pb-1">
          <div className="flex h-2 overflow-hidden rounded-full bg-surface-2">
            <span className="w-[78%] bg-accent" />
          </div>
          <div className="mt-1.5 flex justify-between text-[9px] text-text-3">
            <span>Tests 84</span>
            <span>Bugs 72</span>
            <span>1 blocker</span>
          </div>
        </div>
      </div>
    </Frame>
  );
}

function MiniTree() {
  const rows = [
    { name: "AndX Global", depth: 0, count: "42" },
    { name: "DeFi Sensei", depth: 1, count: "18" },
    { name: "Tap Trading", depth: 2, count: "7" },
    { name: "Board", depth: 1, count: "24" },
  ];
  return (
    <Frame>
      <div className="space-y-1">
        {rows.map((row) => (
          <div
            key={row.name}
            className="flex items-center gap-2 rounded-md px-1 py-1"
            style={{ paddingLeft: `${row.depth * 14 + 4}px` }}
          >
            <span className="size-1.5 shrink-0 rounded-full bg-accent" />
            <span className="flex-1 truncate text-[10px] text-text-2">{row.name}</span>
            <span className="font-mono text-[9px] text-text-3">{row.count}</span>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function MiniRollup() {
  const rows = [
    { name: "AndX Global", pct: 62, strong: true },
    { name: "DeFi Sensei", pct: 44, strong: false },
    { name: "Board", pct: 81, strong: false },
  ];
  return (
    <Frame>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.name} className="flex items-center gap-2">
            <span
              className={cn(
                "w-20 shrink-0 truncate text-[10px]",
                row.strong ? "text-text" : "text-text-3",
              )}
            >
              {row.name}
            </span>
            <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
              <span
                className={cn("block", row.strong ? "bg-accent" : "bg-border-strong")}
                style={{ width: `${row.pct}%` }}
              />
            </span>
            <span className="w-7 shrink-0 text-right font-mono text-[9px] text-text-3">
              {row.pct}%
            </span>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function MiniInvite() {
  return (
    <Frame>
      <div className="rounded-md border border-border bg-surface-2 px-2 py-1.5 text-[10px] text-text-3">
        name@andx.global
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[9px] text-accent">
          Member
        </span>
        <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[9px] text-text-3">
          Board / Developer
        </span>
        <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[9px] text-text-3">
          Tap Trading / QA
        </span>
      </div>
    </Frame>
  );
}

function MiniSplit() {
  return (
    <Frame>
      <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
        <span className="w-[90%] bg-accent" />
        <span className="w-[10%] bg-text" />
      </div>
      <div className="mt-2 flex justify-between text-[10px]">
        <span className="text-accent">90 &middot; the machine writes</span>
        <span className="text-text">10 &middot; you decide</span>
      </div>
    </Frame>
  );
}

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function buildSteps(track: Track, projects: TourProject[]): Step[] {
  const projectOptions = projects.map((p) => ({ value: p.id, label: p.name }));

  if (track === "qa") {
    return [
      {
        id: "qa-cases",
        title: "Test cases, not tickets",
        line: "Written once. Run against every build.",
        visual: <MiniTestCase />,
      },
      {
        id: "qa-products",
        title: "What are you testing?",
        line: "Pick the products you cover.",
        question: {
          key: "products",
          prompt: "Products you test",
          mode: "multi",
          options: projectOptions,
          emptyNote: "No projects yet. An admin will add you to one.",
        },
      },
      {
        id: "qa-run",
        title: "Run a build",
        line: "Pass, fail, blocked. One tap per case.",
        visual: <MiniRun />,
      },
      {
        id: "qa-bug",
        title: "A failure becomes a bug",
        line: "File it from the failed row. The steps come with it.",
        visual: <MiniFailToBug />,
      },
      {
        id: "qa-triage",
        title: "When a case fails",
        line: "Your default. Change it any time.",
        question: {
          key: "onFailure",
          prompt: "When a case fails",
          mode: "single",
          options: [
            { value: "file", label: "File the bug straight away" },
            { value: "recheck", label: "Re-check, then file" },
          ],
        },
      },
      {
        id: "qa-score",
        title: "Build quality",
        line: "Severity-weighted. One blocker outweighs ten typos.",
        visual: <MiniScore />,
      },
    ];
  }

  if (track === "admin") {
    return [
      {
        id: "admin-tree",
        title: "The tree",
        line: "Org, product, module. Three levels, deliberately.",
        visual: <MiniTree />,
      },
      {
        id: "admin-visibility",
        title: "What matters to you?",
        line: "We put it first on your overview.",
        question: {
          key: "visibility",
          prompt: "Most want visibility on",
          mode: "single",
          options: [
            { value: "pace", label: "Delivery pace" },
            { value: "risk", label: "Blockers and overdue" },
            { value: "quality", label: "Build quality" },
            { value: "context", label: "Context discipline" },
          ],
        },
      },
      {
        id: "admin-rollups",
        title: "Roll-ups",
        line: "A parent carries every number underneath it.",
        visual: <MiniRollup />,
      },
      {
        id: "admin-invite",
        title: "Invite people",
        line: "Email, org role, projects. That is the whole form.",
        visual: <MiniInvite />,
      },
      {
        id: "admin-digest",
        title: "Daily or weekly?",
        line: "How often the digest lands.",
        question: {
          key: "digest",
          prompt: "Digest cadence",
          mode: "single",
          options: [
            { value: "daily", label: "Daily" },
            { value: "weekly", label: "Weekly" },
            { value: "off", label: "Off" },
          ],
        },
      },
    ];
  }

  return [
    {
      id: "dev-board",
      title: "Your board",
      line: "Three columns. Drag a card. That is the whole thing.",
      visual: <MiniBoard />,
    },
    {
      id: "dev-projects",
      title: "This week",
      line: "Which projects are you on?",
      question: {
        key: "projects",
        prompt: "Working on this week",
        mode: "multi",
        options: projectOptions,
        emptyNote: "No projects yet. An admin will add you to one.",
      },
    },
    {
      id: "dev-capture",
      title: "Log it in one line",
      line: "Speak or type. We draft the ticket, you confirm it.",
      visual: <MiniCapture />,
    },
    {
      id: "dev-capture-mode",
      title: "Voice or typing?",
      line: "Whichever you will actually use.",
      question: {
        key: "captureMode",
        prompt: "Preferred way to log work",
        mode: "single",
        options: [
          { value: "voice", label: "Voice" },
          { value: "typing", label: "Typing" },
        ],
      },
    },
    {
      id: "dev-pr",
      title: "Link the PR",
      line: "Paste the URL on the ticket. State follows it.",
      visual: <MiniPr />,
    },
    {
      id: "dev-context",
      title: "CLAUDE.md, every 3 days",
      line: "Submit it. We diff the versions and flag drift.",
      visual: <MiniContext />,
    },
  ];
}

// ---------------------------------------------------------------------------
// Tour
// ---------------------------------------------------------------------------

function Choice({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm transition-colors",
        selected
          ? "border-accent bg-accent-soft text-accent"
          : "border-border bg-surface text-text-2 hover:border-border-strong hover:text-text",
      )}
    >
      {children}
    </button>
  );
}

function QuestionBlock({
  question,
  selected,
  onToggle,
}: {
  question: Question;
  selected: string[];
  onToggle: (question: Question, value: string) => void;
}) {
  const labelId = `q-${question.key}`;
  return (
    <div className="mt-5">
      <p className="sr-only" id={labelId}>
        {question.prompt}
      </p>
      {question.options.length === 0 ? (
        <p className="text-sm text-text-3">{question.emptyNote}</p>
      ) : (
        <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-2">
          {question.options.map((option) => (
            <Choice
              key={option.value}
              selected={selected.includes(option.value)}
              onSelect={() => onToggle(question, option.value)}
            >
              {option.label}
            </Choice>
          ))}
        </div>
      )}
    </div>
  );
}

export function Tour({
  track,
  projects,
  initialAnswers,
}: {
  track: Track;
  projects: TourProject[];
  initialAnswers: TourAnswers;
}) {
  const router = useRouter();
  const steps = useMemo(() => buildSteps(track, projects), [track, projects]);
  const total = steps.length + 1; // the closing screen is not in the array

  const [index, setIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [answers, setAnswers] = useState<TourAnswers>(initialAnswers);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  // Move focus to the new screen's heading so a keyboard or screen-reader user
  // lands on the content instead of staying on the button they just pressed.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [index]);

  const step = index < steps.length ? steps[index] : null;
  const isFinal = step === null;

  const goTo = useCallback(
    (next: number) => {
      setIndex(next);
      setFurthest((f) => Math.max(f, next));
    },
    [],
  );

  const finish = useCallback(() => {
    setError(null);
    startTransition(async () => {
      const result = await completeOnboarding();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.replace("/");
      router.refresh();
    });
  }, [router]);

  const advance = useCallback(() => {
    if (!step) return;
    setError(null);
    startTransition(async () => {
      const result = await saveOnboardingStep({
        stepId: step.id,
        answers,
      });
      // A failed save is worth showing, but it must not trap someone in the
      // tour — the answers are a nicety, finishing is not.
      if (!result.ok) setError(result.error);
      goTo(index + 1);
    });
  }, [answers, goTo, index, step]);

  const back = useCallback(() => {
    setError(null);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  function selectedFor(key: string): string[] {
    const value = answers[key];
    if (Array.isArray(value)) return value;
    return value ? [value] : [];
  }

  function toggle(question: Question, value: string) {
    setAnswers((prev) => {
      if (question.mode === "single") return { ...prev, [question.key]: value };
      const current = prev[question.key];
      const list = Array.isArray(current) ? current : current ? [current] : [];
      return {
        ...prev,
        [question.key]: list.includes(value)
          ? list.filter((v) => v !== value)
          : [...list, value],
      };
    });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (pending) return;
    if (event.key === "ArrowRight" && !isFinal) {
      event.preventDefault();
      advance();
    } else if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      back();
    }
  }

  return (
    <div
      onKeyDown={onKeyDown}
      className="w-full max-w-xl rounded-2xl border border-border bg-surface p-6 shadow-lg sm:p-8"
    >
      <div className="mb-6 flex items-center justify-between gap-4">
        <ol className="flex items-center gap-1.5" aria-label="Tour progress">
          {Array.from({ length: total }).map((_, i) => {
            const reachable = i <= furthest;
            return (
              <li key={i}>
                <button
                  type="button"
                  disabled={!reachable || pending}
                  onClick={() => reachable && setIndex(i)}
                  aria-label={`Step ${i + 1} of ${total}`}
                  aria-current={i === index ? "step" : undefined}
                  className={cn(
                    "block h-1.5 rounded-full transition-all",
                    i === index ? "w-6 bg-accent" : "w-1.5",
                    i !== index && reachable ? "bg-border-strong" : "",
                    i !== index && !reachable ? "bg-border" : "",
                  )}
                />
              </li>
            );
          })}
        </ol>

        <button
          type="button"
          onClick={finish}
          disabled={pending}
          className="text-xs text-text-3 underline-offset-4 hover:text-text-2 hover:underline disabled:opacity-50"
        >
          Skip
        </button>
      </div>

      {isFinal ? (
        <section aria-labelledby="closing-title">
          <MiniSplit />
          <h2
            id="closing-title"
            ref={headingRef}
            tabIndex={-1}
            className="mt-5 text-lg font-semibold outline-none"
          >
            90 percent machine, 10 percent you
          </h2>
          <div className="mt-2 space-y-3 text-sm leading-relaxed text-text-2">
            <p>
              AndX is built roughly ninety percent by AI and ten percent by human
              judgment. That ten percent is not what is left over. It is taste,
              direction and verification: choosing what deserves to exist, saying
              where it goes, and checking that what came back is actually true.
            </p>
            <p>
              So your job here is not typing. It is reading the diff, asking the
              harder question, and refusing the answer that merely sounds right.
            </p>
            <p className="text-text">
              Generating a thousand lines before lunch is nobody&rsquo;s
              achievement any more. Knowing which ten to keep still is.
            </p>
          </div>
        </section>
      ) : (
        <section aria-labelledby={`step-${step.id}`}>
          {step.visual}
          <h2
            id={`step-${step.id}`}
            ref={headingRef}
            tabIndex={-1}
            className={cn(
              "text-lg font-semibold outline-none",
              step.visual ? "mt-5" : "",
            )}
          >
            {step.title}
          </h2>
          <p className="mt-1 text-sm text-text-2">{step.line}</p>

          {step.question ? (
            <QuestionBlock
              question={step.question}
              selected={selectedFor(step.question.key)}
              onToggle={toggle}
            />
          ) : null}
        </section>
      )}

      {error ? (
        <p role="alert" className="mt-4 text-xs text-danger">
          {error}
        </p>
      ) : null}

      <div className="mt-8 flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={back}
          disabled={index === 0 || pending}
        >
          Back
        </Button>

        <p className="text-xs text-text-3 tabular-nums">
          {index + 1} of {total}
        </p>

        {isFinal ? (
          <Button variant="primary" onClick={finish} loading={pending}>
            Get started
          </Button>
        ) : (
          <Button variant="primary" onClick={() => advance()} loading={pending}>
            Next
          </Button>
        )}
      </div>
    </div>
  );
}
