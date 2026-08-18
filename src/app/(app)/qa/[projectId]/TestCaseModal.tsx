"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Modal, Select, Textarea, controlClass, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { archiveTestCase, createTestCase, updateTestCase } from "@/lib/actions/qa";
import {
  SEVERITIES,
  SEVERITY_LABEL,
  SeverityChip,
  type SeverityValue,
  type TestStep,
} from "../shared";
import type { CaseRow } from "./QaWorkspace";

const EMPTY_STEP: TestStep = { action: "", expected: "" };

type Props = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** Null means "create". */
  testCase: CaseRow | null;
};

export function TestCaseModal({ open, onClose, projectId, testCase }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  // The form is seeded once per mount. The parent remounts this modal on every
  // open (see its `key`), which is what makes switching between "new" and an
  // existing case reset cleanly without syncing props into state.
  const [title, setTitle] = useState(testCase?.title ?? "");
  const [preconditions, setPreconditions] = useState(testCase?.preconditions ?? "");
  const [expectedResult, setExpectedResult] = useState(testCase?.expectedResult ?? "");
  const [severity, setSeverity] = useState<SeverityValue>(testCase?.severity ?? "MAJOR");
  const [steps, setSteps] = useState<TestStep[]>(
    testCase && testCase.steps.length > 0
      ? testCase.steps.map((s) => ({ ...s }))
      : [{ ...EMPTY_STEP }],
  );
  const [error, setError] = useState<string | null>(null);

  function patchStep(index: number, patch: Partial<TestStep>) {
    setSteps((list) => list.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  function addStep() {
    setSteps((list) => [...list, { ...EMPTY_STEP }]);
  }

  function removeStep(index: number) {
    // Always leave one row: an empty editor with no rows reads as broken.
    setSteps((list) => (list.length <= 1 ? [{ ...EMPTY_STEP }] : list.filter((_, i) => i !== index)));
  }

  function moveStep(index: number, delta: number) {
    setSteps((list) => {
      const target = index + delta;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function submit() {
    const cleanSteps = steps
      .map((s) => ({ action: s.action.trim(), expected: s.expected.trim() }))
      .filter((s) => s.action.length > 0);

    if (!title.trim()) {
      setError("Give the case a title");
      return;
    }
    if (cleanSteps.length === 0) {
      setError("Add at least one step with an action");
      return;
    }
    setError(null);

    startTransition(async () => {
      const result = testCase
        ? await updateTestCase({
            testCaseId: testCase.id,
            title,
            preconditions: preconditions.trim() || null,
            expectedResult: expectedResult.trim() || null,
            severity,
            steps: cleanSteps,
          })
        : await createTestCase({
            projectId,
            title,
            preconditions: preconditions.trim() || undefined,
            expectedResult: expectedResult.trim() || undefined,
            severity,
            steps: cleanSteps,
          });

      if (!result.ok) {
        setError(result.error);
        toast("Could not save the test case", { variant: "error", description: result.error });
        return;
      }

      toast(testCase ? "Test case updated" : "Test case created", { variant: "success" });
      router.refresh();
      onClose();
    });
  }

  function archive() {
    if (!testCase) return;
    startTransition(async () => {
      const result = await archiveTestCase(testCase.id);
      if (!result.ok) {
        toast("Could not archive", { variant: "error", description: result.error });
        return;
      }
      toast("Test case archived", {
        variant: "success",
        description: "Past runs keep their results.",
      });
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
      title={testCase ? "Edit test case" : "New test case"}
      description="Written once, run against every build."
      footer={
        <>
          {testCase ? (
            <Button variant="danger" size="sm" onClick={archive} disabled={pending}>
              Archive
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button variant="ghost" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={submit} loading={pending}>
            {testCase ? "Save changes" : "Create case"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Title"
          required
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Wallet connect succeeds on a fresh browser profile"
        />

        <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
          <Select
            label="Severity"
            hint="How badly it breaks when this case fails — this is what weights the score."
            value={severity}
            onChange={(e) => setSeverity(e.target.value as SeverityValue)}
            options={SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
          />
          <div className="pb-6">
            <SeverityChip severity={severity} />
          </div>
        </div>

        <Textarea
          label="Preconditions"
          minRows={2}
          value={preconditions}
          onChange={(e) => setPreconditions(e.target.value)}
          placeholder="Signed in as a project lead, at least one open sprint"
        />

        <fieldset className="rounded-lg border border-border p-3">
          <legend className="px-1 text-xs font-medium text-text-2">Steps</legend>

          <ol className="space-y-2">
            {steps.map((step, index) => (
              <li key={index} className="flex items-start gap-2">
                <span className="mt-2 w-4 shrink-0 text-right text-xs tabular-nums text-text-3">
                  {index + 1}
                </span>

                <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                  <input
                    className={cn(controlClass(false), "h-9")}
                    aria-label={`Step ${index + 1} action`}
                    placeholder="Action"
                    maxLength={500}
                    value={step.action}
                    onChange={(e) => patchStep(index, { action: e.target.value })}
                  />
                  <input
                    className={cn(controlClass(false), "h-9")}
                    aria-label={`Step ${index + 1} expected result`}
                    placeholder="Expected"
                    maxLength={500}
                    value={step.expected}
                    onChange={(e) => patchStep(index, { expected: e.target.value })}
                  />
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <IconButton
                    label={`Move step ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => moveStep(index, -1)}
                  >
                    <ArrowIcon direction="up" />
                  </IconButton>
                  <IconButton
                    label={`Move step ${index + 1} down`}
                    disabled={index === steps.length - 1}
                    onClick={() => moveStep(index, 1)}
                  >
                    <ArrowIcon direction="down" />
                  </IconButton>
                  <IconButton
                    label={`Remove step ${index + 1}`}
                    onClick={() => removeStep(index)}
                  >
                    <TrashIcon />
                  </IconButton>
                </div>
              </li>
            ))}
          </ol>

          <Button size="sm" variant="secondary" className="mt-3" onClick={addStep}>
            Add step
          </Button>
        </fieldset>

        <Textarea
          label="Overall expected result"
          minRows={2}
          value={expectedResult}
          onChange={(e) => setExpectedResult(e.target.value)}
          placeholder="The wallet address shows in the header and the session survives a refresh"
        />

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="rounded-md p-1.5 text-text-3 transition-colors hover:bg-surface-2 hover:text-text disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function ArrowIcon({ direction }: { direction: "up" | "down" }) {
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
      className={direction === "down" ? "rotate-180" : undefined}
    >
      <path d="M12 19V5M6 11l6-6 6 6" />
    </svg>
  );
}

function TrashIcon() {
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
      <path d="M4.5 6.5h15M9.5 6.5V5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.5M6.5 6.5l.8 12a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4l.8-12" />
    </svg>
  );
}
