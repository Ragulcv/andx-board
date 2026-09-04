"use client";

/**
 * The full-page capture screen. Two doors into the same pipeline: one note at a
 * time, or a wall of meeting notes broken into action items. Both end in a
 * human confirming before anything is filed.
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Select,
  TabPanel,
  Tabs,
  Textarea,
  useToast,
} from "@/components/ui";
import { CaptureBox } from "@/components/capture/CaptureBox";
import { cn } from "@/lib/cn";
import type { IngestStatus } from "@/generated/prisma";
import {
  confirmMeetingActions,
  submitMeetingNotes,
  suggestMeetingAssignments,
  type CaptureHistoryItem,
  type CaptureProject,
} from "@/lib/actions/capture";

const STATUS_VARIANT: Record<IngestStatus, "neutral" | "info" | "success" | "warning" | "danger"> = {
  PENDING: "neutral",
  PARSED: "info",
  CONFIRMING: "info",
  CONFIRMED: "success",
  REJECTED: "neutral",
  FAILED: "danger",
};

const STATUS_LABEL: Record<IngestStatus, string> = {
  PENDING: "Pending",
  PARSED: "Draft",
  CONFIRMING: "Filing…",
  CONFIRMED: "Filed",
  REJECTED: "Discarded",
  FAILED: "Failed",
};

type ActionRow = {
  rowId: string;
  checked: boolean;
  title: string;
  description: string | null;
  projectId: string;
  assigneeId: string;
  ownerHint: string | null;
  dueDateHint: string | null;
};

export interface CaptureScreenProps {
  projects: CaptureProject[];
  history: CaptureHistoryItem[];
}

export function CaptureScreen({ projects, history }: CaptureScreenProps) {
  const router = useRouter();
  const [tab, setTab] = useState("one");
  const idPrefix = useId();

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <header className="mb-6">
        <h1 className="text-lg font-semibold tracking-tight text-text">Capture</h1>
        <p className="mt-1 text-sm leading-relaxed text-text-2">
          Write it however it comes out. You confirm the draft before it becomes a ticket.
        </p>
      </header>

      <Tabs
        idPrefix={idPrefix}
        value={tab}
        onChange={setTab}
        label="Capture mode"
        tabs={[
          { value: "one", label: "One thing" },
          { value: "meeting", label: "From a meeting" },
        ]}
        className="mb-5"
      />

      <TabPanel idPrefix={idPrefix} value="one" active={tab === "one"}>
        <CaptureBox projects={projects} autoFocus onFiled={() => router.refresh()} />
      </TabPanel>

      <TabPanel idPrefix={idPrefix} value="meeting" active={tab === "meeting"}>
        <MeetingNotes projects={projects} onFiled={() => router.refresh()} />
      </TabPanel>

      <History items={history} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Meeting notes
// ---------------------------------------------------------------------------

function MeetingNotes({
  projects,
  onFiled,
}: {
  projects: CaptureProject[];
  onFiled: () => void;
}) {
  const { toast } = useToast();
  const [notes, setNotes] = useState("");
  const [scopeId, setScopeId] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [filing, setFiling] = useState(false);
  const [messageId, setMessageId] = useState<string | null>(null);
  const [rows, setRows] = useState<ActionRow[] | null>(null);
  const [noLlm, setNoLlm] = useState(false);

  async function extract() {
    const value = notes.trim();
    if (!value) return;

    setExtracting(true);
    const result = await submitMeetingNotes({
      notes: value,
      projectId: scopeId || null,
    });

    if (!result.ok) {
      setExtracting(false);
      toast(result.error, { variant: "error" });
      return;
    }

    // Suggestions are a second round trip so the extraction itself stays fast to
    // return; an empty list needs neither.
    const suggestions = result.data.actions.length
      ? await suggestMeetingAssignments(result.data.messageId)
      : null;
    setExtracting(false);

    setMessageId(result.data.messageId);
    setNoLlm(!result.data.llmConfigured);
    setRows(
      result.data.actions.map((action, index) => {
        const suggested = suggestions?.ok ? suggestions.data[index] : undefined;
        return {
          rowId: `${result.data.messageId}-${index}`,
          checked: true,
          title: action.title,
          description: action.description,
          projectId: suggested?.projectId ?? scopeId,
          assigneeId: suggested?.assigneeId ?? "",
          ownerHint: action.ownerHint,
          dueDateHint: action.dueDateHint,
        };
      }),
    );
  }

  function patch(rowId: string, changes: Partial<ActionRow>) {
    setRows((prev) =>
      prev?.map((row) => (row.rowId === rowId ? { ...row, ...changes } : row)) ?? prev,
    );
  }

  function changeRowProject(rowId: string, projectId: string) {
    const members = projects.find((p) => p.id === projectId)?.members ?? [];
    setRows((prev) =>
      prev?.map((row) =>
        row.rowId === rowId
          ? {
              ...row,
              projectId,
              assigneeId: members.some((m) => m.id === row.assigneeId) ? row.assigneeId : "",
            }
          : row,
      ) ?? prev,
    );
  }

  async function file() {
    if (!messageId || !rows) return;
    const selected = rows.filter((row) => row.checked && row.title.trim() && row.projectId);
    if (selected.length === 0) {
      toast("Check at least one action with a project", { variant: "error" });
      return;
    }

    setFiling(true);
    const result = await confirmMeetingActions({
      messageId,
      actions: selected.map((row) => ({
        title: row.title.trim(),
        description: row.description,
        projectId: row.projectId,
        assigneeId: row.assigneeId || null,
      })),
    });
    setFiling(false);

    if (!result.ok) {
      toast(result.error, { variant: "error" });
      return;
    }

    const { created, failed } = result.data;
    toast(
      created.length === 1
        ? `${created[0].key} created`
        : `${created.length} tickets created`,
      {
        variant: created.length > 0 ? "success" : "error",
        description: failed.length > 0 ? `${failed.length} could not be filed` : undefined,
      },
    );

    setRows(null);
    setMessageId(null);
    setNotes("");
    onFiled();
  }

  const checkedCount = rows?.filter((r) => r.checked && r.projectId).length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-border bg-surface p-4 shadow-sm">
        <Textarea
          label="Meeting notes"
          value={notes}
          minRows={6}
          maxRows={20}
          placeholder="Paste the notes. Decisions and commitments become action items; discussion is ignored."
          onChange={(event) => setNotes(event.target.value)}
        />

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <Select
            label="Scope to a project"
            hint="Optional. Narrows what the extractor matches against."
            value={scopeId}
            containerClassName="w-full sm:w-64"
            options={[
              { value: "", label: "Any project" },
              ...projects.map((p) => ({ value: p.id, label: `${p.key} · ${p.name}` })),
            ]}
            onChange={(event) => setScopeId(event.target.value)}
          />
          <Button
            variant="primary"
            className="w-full sm:w-auto"
            loading={extracting}
            disabled={!notes.trim()}
            onClick={() => void extract()}
          >
            Find action items
          </Button>
        </div>
      </div>

      {rows !== null && rows.length === 0 ? (
        <EmptyState
          size="sm"
          title="No action items found"
          description={
            noLlm
              ? "Meeting extraction needs an LLM key. Until one is configured, file these one at a time from the other tab."
              : "Nothing in those notes read as a commitment that needs follow-up work."
          }
        />
      ) : null}

      {rows !== null && rows.length > 0 ? (
        <div className="rounded-xl border border-border bg-surface shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <p className="text-xs font-medium text-text-2">
              {`${rows.length} action ${rows.length === 1 ? "item" : "items"} found`}
            </p>
            <Button
              variant="primary"
              size="sm"
              loading={filing}
              disabled={checkedCount === 0}
              onClick={() => void file()}
            >
              {`File ${checkedCount} ${checkedCount === 1 ? "ticket" : "tickets"}`}
            </Button>
          </div>

          <ul className="divide-y divide-border">
            {rows.map((row) => {
              const members = projects.find((p) => p.id === row.projectId)?.members ?? [];
              return (
                <li key={row.rowId} className="flex gap-3 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={row.checked}
                    aria-label={`Include: ${row.title}`}
                    onChange={(event) => patch(row.rowId, { checked: event.target.checked })}
                    className="mt-2.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                  />

                  <div className={cn("min-w-0 flex-1 space-y-2", !row.checked && "opacity-50")}>
                    <Input
                      value={row.title}
                      maxLength={200}
                      aria-label="Action title"
                      onChange={(event) => patch(row.rowId, { title: event.target.value })}
                    />

                    <div className="grid gap-2 sm:grid-cols-2">
                      <Select
                        value={row.projectId}
                        aria-label="Project"
                        placeholder="Choose a project"
                        options={projects.map((p) => ({
                          value: p.id,
                          label: `${p.key} · ${p.name}`,
                        }))}
                        onChange={(event) => changeRowProject(row.rowId, event.target.value)}
                      />
                      <Select
                        value={row.assigneeId}
                        aria-label="Owner"
                        disabled={!row.projectId}
                        options={[
                          { value: "", label: "Unassigned" },
                          ...members.map((m) => ({ value: m.id, label: m.name ?? m.email })),
                        ]}
                        onChange={(event) => patch(row.rowId, { assigneeId: event.target.value })}
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {row.ownerHint && !row.assigneeId ? (
                        <Badge variant="warning">{`Owner: ${row.ownerHint}`}</Badge>
                      ) : null}
                      {row.dueDateHint ? (
                        <Badge variant="neutral">{row.dueDateHint}</Badge>
                      ) : null}
                      {!row.projectId ? (
                        <Badge variant="warning">Needs a project</Badge>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

function History({ items }: { items: CaptureHistoryItem[] }) {
  if (items.length === 0) return null;

  return (
    <section className="mt-10">
      <h2 className="mb-3 text-xs font-medium tracking-wide text-text-3 uppercase">Recent</h2>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-3 px-4 py-3">
            <Badge variant={STATUS_VARIANT[item.status]} className="mt-0.5 shrink-0">
              {STATUS_LABEL[item.status]}
            </Badge>

            <p className="min-w-0 flex-1 truncate text-sm text-text-2" title={item.preview}>
              {item.preview || "(no text)"}
            </p>

            {item.ticket ? (
              <Link
                href={`/t/${item.ticket.id}`}
                className="shrink-0 font-mono text-xs text-accent hover:underline"
              >
                {item.ticket.key}
              </Link>
            ) : (
              <span className="shrink-0 text-xs text-text-3">
                {item.source === "MOM" ? "Meeting" : item.source === "WHATSAPP" ? "WhatsApp" : "Web"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default CaptureScreen;
