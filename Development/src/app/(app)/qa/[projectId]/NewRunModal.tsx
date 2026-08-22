"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Modal, Select, useToast } from "@/components/ui";
import { createTestRun } from "@/lib/actions/qa";
import { SeverityChip } from "../shared";
import type { CaseRow } from "./QaWorkspace";

type Props = {
  open: boolean;
  onClose: () => void;
  projectId: string;
  cases: CaseRow[];
  sprints: { id: string; name: string }[];
};

export function NewRunModal({ open, onClose, projectId, cases, sprints }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [name, setName] = useState("");
  const [buildLabel, setBuildLabel] = useState("");
  const [sprintId, setSprintId] = useState("");
  // Default to running everything: excluding a case should be the deliberate
  // act. Seeded once per mount — the parent remounts this on each open.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(cases.map((c) => c.id)));
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function submit() {
    if (!name.trim()) {
      setError("Name the run");
      return;
    }
    if (selected.size === 0) {
      setError("Pick at least one test case");
      return;
    }
    setError(null);

    startTransition(async () => {
      const result = await createTestRun({
        projectId,
        name,
        buildLabel: buildLabel.trim() || undefined,
        sprintId: sprintId || null,
        testCaseIds: [...selected],
      });

      if (!result.ok) {
        setError(result.error);
        toast("Could not start the run", { variant: "error", description: result.error });
        return;
      }

      onClose();
      router.refresh();
      // Straight into the execution screen — starting a run and not running it
      // is never what anyone meant.
      router.push(`/qa/run/${result.data.id}`);
    });
  }

  const allSelected = selected.size === cases.length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      closeOnBackdrop={false}
      title="New test run"
      description="Executes the cases you pick against one build."
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" onClick={submit} loading={pending}>
            Start run
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Run name"
          required
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          placeholder="Regression before release"
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Build label"
            hint="Which build this run judges."
            value={buildLabel}
            maxLength={80}
            onChange={(e) => setBuildLabel(e.target.value)}
            placeholder="2026.08.3"
          />
          <Select
            label="Sprint"
            value={sprintId}
            onChange={(e) => setSprintId(e.target.value)}
            options={[
              { value: "", label: "No sprint" },
              ...sprints.map((s) => ({ value: s.id, label: s.name })),
            ]}
          />
        </div>

        <fieldset className="rounded-lg border border-border">
          <legend className="sr-only">Test cases to include</legend>

          <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
            <span className="text-xs text-text-2">
              {selected.size} of {cases.length} cases included
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setSelected(allSelected ? new Set() : new Set(cases.map((c) => c.id)))
              }
            >
              {allSelected ? "Clear all" : "Select all"}
            </Button>
          </div>

          <ul className="max-h-64 divide-y divide-border overflow-y-auto">
            {cases.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={() => toggle(c.id)}
                    className="size-4 shrink-0 accent-accent"
                  />
                  <span className="min-w-0 flex-1 truncate text-sm">{c.title}</span>
                  <SeverityChip severity={c.severity} />
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
