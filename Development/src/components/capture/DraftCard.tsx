"use client";

/**
 * The confirmation step. The whole capture bet rests on this screen being fast
 * to read and trivial to correct — the draft is a proposal, and every field it
 * guessed stays editable.
 *
 * A hint the server could not resolve is shown as a chip rather than dropped,
 * so the user sees that "the payments app" was heard and simply did not match
 * any project they can file into.
 */

import { useMemo, useState } from "react";
import { Badge, Button, DatePicker, Input, Select, Textarea, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import { Priority, Severity, TicketType } from "@/generated/prisma";
import {
  confirmCapture,
  rejectCapture,
  type CaptureDraft,
  type CaptureProject,
  type CaptureSuggestion,
} from "@/lib/actions/capture";

const TYPE_OPTIONS = [
  { value: TicketType.TASK, label: "Task" },
  { value: TicketType.BUG, label: "Bug" },
  { value: TicketType.CHORE, label: "Chore" },
];

const PRIORITY_OPTIONS = [
  { value: Priority.URGENT, label: "Urgent" },
  { value: Priority.HIGH, label: "High" },
  { value: Priority.MEDIUM, label: "Medium" },
  { value: Priority.LOW, label: "Low" },
];

const SEVERITY_OPTIONS = [
  { value: Severity.BLOCKER, label: "Blocker" },
  { value: Severity.CRITICAL, label: "Critical" },
  { value: Severity.MAJOR, label: "Major" },
  { value: Severity.MINOR, label: "Minor" },
  { value: Severity.TRIVIAL, label: "Trivial" },
];

/** Below this the parser is guessing, and the user should be told so. */
const LOW_CONFIDENCE = 0.5;

export interface DraftCardProps {
  messageId: string;
  draft: CaptureDraft;
  suggestion: CaptureSuggestion;
  projects: CaptureProject[];
  onCreated: (ticket: { id: string; key: string }) => void;
  onDiscard: () => void;
  className?: string;
}

export function DraftCard({
  messageId,
  draft,
  suggestion,
  projects,
  onCreated,
  onDiscard,
  className,
}: DraftCardProps) {
  const { toast } = useToast();

  const [title, setTitle] = useState(draft.title);
  const [description, setDescription] = useState(draft.description ?? "");
  const [type, setType] = useState<TicketType>(draft.type);
  const [priority, setPriority] = useState<Priority>(draft.priority);
  const [severity, setSeverity] = useState<Severity>(draft.severity ?? Severity.MAJOR);
  const [projectId, setProjectId] = useState(suggestion.projectId ?? "");
  const [assigneeId, setAssigneeId] = useState(suggestion.assigneeId ?? "");
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [busy, setBusy] = useState<"create" | "discard" | null>(null);

  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? null,
    [projects, projectId],
  );

  const unresolvedProject = Boolean(draft.projectHint) && !suggestion.projectId;
  const unresolvedAssignee = Boolean(draft.assigneeHint) && !suggestion.assigneeId;
  const lowConfidence = draft.confidence < LOW_CONFIDENCE;

  function changeProject(next: string) {
    setProjectId(next);
    // An assignee is only valid inside one project, so a project change clears it
    // rather than silently carrying a person who is not on the new team.
    const members = projects.find((p) => p.id === next)?.members ?? [];
    if (!members.some((m) => m.id === assigneeId)) setAssigneeId("");
  }

  async function create() {
    if (!title.trim()) {
      toast("Give it a title", { variant: "error" });
      return;
    }
    if (!projectId) {
      toast("Choose a project", { variant: "error" });
      return;
    }

    setBusy("create");
    const result = await confirmCapture({
      messageId,
      overrides: {
        title: title.trim(),
        description: description.trim() ? description.trim() : null,
        type,
        priority,
        severity: type === TicketType.BUG ? severity : null,
        projectId,
        assigneeId: assigneeId || null,
        dueDate: dueDate ?? null,
      },
    });
    setBusy(null);

    if (!result.ok) {
      toast(result.error, { variant: "error" });
      return;
    }
    onCreated(result.data);
  }

  async function discard() {
    setBusy("discard");
    // Best effort: the draft is already gone from the user's point of view even
    // if marking it rejected fails.
    await rejectCapture(messageId);
    setBusy(null);
    onDiscard();
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 shadow-sm",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-text-2">Check this before it is filed</span>
        {unresolvedProject ? (
          <Badge variant="warning" title="No project matched that name">
            {`Project: ${draft.projectHint}`}
          </Badge>
        ) : null}
        {unresolvedAssignee ? (
          <Badge variant="warning" title="No one matched that name">
            {`Owner: ${draft.assigneeHint}`}
          </Badge>
        ) : null}
        {draft.dueDateHint && !dueDate ? (
          <Badge variant="neutral" title="Mentioned in the note">
            {draft.dueDateHint}
          </Badge>
        ) : null}
      </div>

      {lowConfidence ? (
        <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">
          <InfoIcon />
          <span>Please check this one. The note was short or covered more than one thing.</span>
        </p>
      ) : null}

      <Input
        label="Title"
        value={title}
        required
        maxLength={200}
        onChange={(event) => setTitle(event.target.value)}
      />

      <Textarea
        label="Description"
        value={description}
        minRows={2}
        maxRows={10}
        placeholder="Anything else worth knowing"
        onChange={(event) => setDescription(event.target.value)}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Type"
          value={type}
          options={TYPE_OPTIONS}
          onChange={(event) => setType(event.target.value as TicketType)}
        />
        <Select
          label="Priority"
          hint="How soon we fix it"
          value={priority}
          options={PRIORITY_OPTIONS}
          onChange={(event) => setPriority(event.target.value as Priority)}
        />

        {type === TicketType.BUG ? (
          <Select
            label="Severity"
            hint="How badly it breaks"
            value={severity}
            options={SEVERITY_OPTIONS}
            onChange={(event) => setSeverity(event.target.value as Severity)}
          />
        ) : null}

        <Select
          label="Project"
          required
          value={projectId}
          placeholder="Choose a project"
          options={projects.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` }))}
          onChange={(event) => changeProject(event.target.value)}
        />

        <Select
          label="Assignee"
          value={assigneeId}
          disabled={!project}
          hint={project ? undefined : "Pick a project first"}
          options={[
            { value: "", label: "Unassigned" },
            ...(project?.members ?? []).map((m) => ({
              value: m.id,
              label: m.name ?? m.email,
            })),
          ]}
          onChange={(event) => setAssigneeId(event.target.value)}
        />

        <DatePicker label="Due date" value={dueDate} onChange={setDueDate} />
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => void discard()}>
          Discard
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={busy === "create"}
          disabled={busy !== null}
          onClick={() => void create()}
        >
          Create ticket
        </Button>
      </div>
    </div>
  );
}

function InfoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      aria-hidden="true"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="mt-0.5 shrink-0"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5" />
      <path d="M12 8h.01" />
    </svg>
  );
}

export default DraftCard;
