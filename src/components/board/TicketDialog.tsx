"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import {
  Avatar,
  Badge,
  Button,
  DatePicker,
  Input,
  Modal,
  Select,
  Spinner,
  Textarea,
  useToast,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  addComment,
  attachPullRequest,
  createTicket,
  deleteTicket,
  removePullRequest,
  updateTicket,
} from "@/lib/actions/tickets";
import { CloseIcon, PullRequestIcon, TrashIcon } from "./icons";
import {
  loadTicketDetail,
  type PrState,
  type TicketComment,
  type TicketPr,
} from "./ticket-detail";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  SEVERITIES,
  SEVERITY_LABEL,
  SIZES,
  SIZE_LABEL,
  TICKET_TYPES,
  TYPE_LABEL,
  memberLabel,
  type BoardColumn,
  type BoardLabel,
  type BoardMember,
  type BoardSprint,
  type BoardTicket,
  type Priority,
  type Severity,
  type TicketSize,
  type TicketType,
} from "./types";

/** GitHub PR URLs are the common case; anything else degrades to host + path. */
function describePr(pr: TicketPr): string {
  const match = pr.url.match(/github\.com\/([^/]+)\/([^/?#]+)\/pull\/(\d+)/);
  if (match) return `${match[1]}/${match[2]}#${match[3]}`;
  if (pr.number) return `#${pr.number}`;
  try {
    const url = new URL(pr.url);
    return `${url.hostname}${url.pathname}`;
  } catch {
    return pr.url;
  }
}

const PR_STATE_VARIANT: Record<PrState, "success" | "accent" | "danger" | "neutral"> = {
  OPEN: "success",
  MERGED: "accent",
  CLOSED: "danger",
  DRAFT: "neutral",
  UNKNOWN: "neutral",
};

const PR_STATE_LABEL: Record<PrState, string> = {
  OPEN: "Open",
  MERGED: "Merged",
  CLOSED: "Closed",
  DRAFT: "Draft",
  UNKNOWN: "Unknown",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-border pt-4">
      <h3 className="mb-2 text-xs font-medium text-text-2">{title}</h3>
      {children}
    </section>
  );
}

export interface TicketDialogProps {
  mode: "create" | "edit";
  /** Present in edit mode; the current board record for this ticket. */
  ticket: BoardTicket | null;
  /** Column a create was launched from. */
  defaultColumnId: string;
  projectId: string;
  columns: readonly BoardColumn[];
  labels: readonly BoardLabel[];
  members: readonly BoardMember[];
  sprints: readonly BoardSprint[];
  canWrite: boolean;
  viewer: { id: string; name: string | null; email: string };
  onClose: () => void;
  onCreated: (ticket: BoardTicket) => void;
  onUpdated: (ticket: BoardTicket) => void;
  onDeleted: (ticketId: string) => void;
}

export function TicketDialog({
  mode,
  ticket,
  defaultColumnId,
  projectId,
  columns,
  labels,
  members,
  sprints,
  canWrite,
  viewer,
  onClose,
  onCreated,
  onUpdated,
  onDeleted,
}: TicketDialogProps) {
  const { toast } = useToast();
  const ticketId = ticket?.id ?? null;

  const [title, setTitle] = useState(ticket?.title ?? "");
  const [description, setDescription] = useState(ticket?.description ?? "");
  const [type, setType] = useState<TicketType>(ticket?.type ?? "TASK");
  const [columnId, setColumnId] = useState(ticket?.columnId ?? defaultColumnId);
  const [assigneeId, setAssigneeId] = useState(ticket?.assignee?.id ?? "");
  const [priority, setPriority] = useState<Priority>(ticket?.priority ?? "MEDIUM");
  const [severity, setSeverity] = useState<Severity | "">(ticket?.severity ?? "");
  const [size, setSize] = useState<TicketSize | "">(ticket?.size ?? "");
  const [sprintId, setSprintId] = useState("");
  const [dueDate, setDueDate] = useState<Date | null>(
    ticket?.dueDate ? new Date(ticket.dueDate) : null,
  );
  const [labelIds, setLabelIds] = useState<string[]>(ticket?.labels.map((l) => l.id) ?? []);

  const [showMore, setShowMore] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);

  const [detailLoading, setDetailLoading] = useState(mode === "edit");
  const [comments, setComments] = useState<TicketComment[]>([]);
  const [prs, setPrs] = useState<TicketPr[]>([]);
  const [commentBody, setCommentBody] = useState("");
  const [prUrl, setPrUrl] = useState("");

  // Description and sprint arrive after the card does; do not clobber typing.
  const descriptionTouched = useRef(false);
  const sprintTouched = useRef(false);

  useEffect(() => {
    if (confirmingDelete) deleteCancelRef.current?.focus();
  }, [confirmingDelete]);

  useEffect(() => {
    if (mode !== "edit" || !ticketId) return;
    let cancelled = false;

    loadTicketDetail(ticketId).then((res) => {
      if (cancelled) return;
      setDetailLoading(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setComments(res.data.comments);
      setPrs(res.data.pullRequests);
      if (!sprintTouched.current) setSprintId(res.data.sprintId ?? "");
      if (!descriptionTouched.current) setDescription(res.data.description ?? "");
    });

    return () => {
      cancelled = true;
    };
  }, [mode, ticketId]);

  const refreshPrs = useCallback(async () => {
    if (!ticketId) return;
    const res = await loadTicketDetail(ticketId);
    if (res.ok) setPrs(res.data.pullRequests);
  }, [ticketId]);

  const columnOptions = columns.map((c) => ({ value: c.id, label: c.name }));
  const selectedColumn = columns.find((c) => c.id === columnId) ?? columns[0];

  function toggleLabel(labelId: string) {
    setLabelIds((prev) =>
      prev.includes(labelId) ? prev.filter((id) => id !== labelId) : [...prev, labelId],
    );
  }

  /** The board record implied by the current form values. */
  function projectedTicket(base: BoardTicket): BoardTicket {
    const assignee = members.find((m) => m.user.id === assigneeId)?.user ?? null;
    const isDone = selectedColumn?.category === "DONE";
    return {
      ...base,
      title: title.trim(),
      description,
      type,
      columnId,
      priority,
      severity: type === "BUG" && severity ? severity : null,
      size: size || null,
      dueDate,
      assignee,
      labels: labels.filter((l) => labelIds.includes(l.id)),
      closedAt: isDone ? (base.closedAt ?? new Date()) : null,
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "edit" && detailLoading) {
      setError("Wait for the saved ticket details to finish loading.");
      return;
    }
    const trimmed = title.trim();
    if (!trimmed) {
      setError("Title is required");
      return;
    }

    setSaving(true);
    setError(null);

    const shared = {
      title: trimmed,
      type,
      columnId,
      priority,
      severity: type === "BUG" && severity ? severity : null,
      size: size || null,
      assigneeId: assigneeId || null,
      sprintId: sprintId || null,
      dueDate,
      labelIds,
    };

    if (mode === "create") {
      const res = await createTicket({
        projectId,
        ...shared,
        // Empty stays undefined so a blank quick-create does not store "".
        description: description.trim() || undefined,
      });
      setSaving(false);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      onCreated(
        projectedTicket({
          id: res.data.id,
          key: res.data.key,
          title: trimmed,
          type,
          priority,
          severity: null,
          size: null,
          columnId,
          order: 0,
          dueDate: null,
          closedAt: null,
          lastActivityAt: new Date(),
          assignee: null,
          labels: [],
          _count: { comments: 0, subtasks: 0, pullRequests: 0 },
        }),
      );
      onClose();
      return;
    }

    if (!ticket) return;
    const res = await updateTicket({ ticketId: ticket.id, ...shared, description });
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      toast("Could not save this ticket", { variant: "error", description: res.error });
      return;
    }
    onUpdated(projectedTicket(ticket));
    onClose();
  }

  async function handleDelete() {
    if (!ticket) return;
    setSaving(true);
    const res = await deleteTicket(ticket.id);
    setSaving(false);
    if (!res.ok) {
      toast("Could not delete this ticket", { variant: "error", description: res.error });
      return;
    }
    onDeleted(ticket.id);
    onClose();
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    const body = commentBody.trim();
    if (!body || !ticket) return;

    const tempId = `tmp-${Date.now()}`;
    const optimistic: TicketComment = {
      id: tempId,
      body,
      createdAt: new Date(),
      author: { id: viewer.id, name: viewer.name, email: viewer.email },
    };
    setCommentBody("");
    setComments((prev) => [...prev, optimistic]);
    onUpdated({
      ...ticket,
      _count: { ...ticket._count, comments: ticket._count.comments + 1 },
    });

    const res = await addComment(ticket.id, body);
    if (!res.ok) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setCommentBody(body);
      onUpdated(ticket);
      toast("Comment not posted", { variant: "error", description: res.error });
      return;
    }
    setComments((prev) =>
      prev.map((c) => (c.id === tempId ? { ...c, id: res.data.id, createdAt: res.data.createdAt } : c)),
    );
  }

  async function handleAttachPr(e: React.FormEvent) {
    e.preventDefault();
    const url = prUrl.trim();
    if (!url || !ticket) return;

    const tempId = `tmp-${Date.now()}`;
    const optimistic: TicketPr = { id: tempId, url, number: null, title: null, state: "UNKNOWN" };
    setPrUrl("");
    setPrs((prev) => [...prev, optimistic]);

    const res = await attachPullRequest({ ticketId: ticket.id, url });
    if (!res.ok) {
      setPrs((prev) => prev.filter((p) => p.id !== tempId));
      setPrUrl(url);
      toast("Could not link that pull request", { variant: "error", description: res.error });
      return;
    }
    // Refetch rather than guess: the row's real id is needed to remove it again.
    await refreshPrs();
    onUpdated({
      ...ticket,
      _count: { ...ticket._count, pullRequests: ticket._count.pullRequests + 1 },
    });
  }

  async function handleRemovePr(pr: TicketPr) {
    if (!ticket) return;
    const snapshot = prs;
    setPrs((prev) => prev.filter((p) => p.id !== pr.id));

    const res = await removePullRequest(pr.id);
    if (!res.ok) {
      setPrs(snapshot);
      toast("Could not unlink that pull request", { variant: "error", description: res.error });
      return;
    }
    onUpdated({
      ...ticket,
      _count: {
        ...ticket._count,
        pullRequests: Math.max(0, ticket._count.pullRequests - 1),
      },
    });
  }

  const readOnly = !canWrite;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      // A stray backdrop click should never throw away a half-written ticket.
      closeOnBackdrop={false}
      title={mode === "create" ? "New ticket" : (ticket?.key ?? "Ticket")}
      description={mode === "edit" ? ticket?.title : undefined}
      footer={
        <>
          {mode === "edit" && canWrite ? (
            confirmingDelete ? (
              <div className="mr-auto flex items-center gap-2">
                <span className="text-xs text-text-2">Delete for everyone?</span>
                <Button size="sm" variant="danger" onClick={handleDelete} loading={saving}>
                  Delete
                </Button>
                <Button
                  ref={deleteCancelRef}
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmingDelete(false)}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="mr-auto text-danger"
                leadingIcon={<TrashIcon />}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </Button>
            )
          ) : null}
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          {canWrite ? (
            <Button
              size="sm"
              variant="primary"
              form="ticket-form"
              type="submit"
              loading={saving}
              disabled={!title.trim() || (mode === "edit" && detailLoading)}
            >
              {mode === "create" ? "Create ticket" : "Save"}
            </Button>
          ) : null}
        </>
      }
    >
      <form id="ticket-form" onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Title"
          required
          value={title}
          disabled={readOnly}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="What needs doing?"
        />

        <Textarea
          label="Description"
          value={description}
          disabled={readOnly}
          minRows={3}
          onChange={(e) => {
            descriptionTouched.current = true;
            setDescription(e.target.value);
          }}
          placeholder="Context, steps to reproduce, acceptance criteria"
          hint={detailLoading ? "Loading the saved description…" : undefined}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Type"
            value={type}
            disabled={readOnly}
            onChange={(e) => setType(e.target.value as TicketType)}
            options={TICKET_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
          />
          <Select
            label="Column"
            value={columnId}
            disabled={readOnly}
            onChange={(e) => setColumnId(e.target.value)}
            options={columnOptions}
            hint="Moving a ticket here works without a mouse."
          />
          <Select
            label="Assignee"
            value={assigneeId}
            disabled={readOnly}
            onChange={(e) => setAssigneeId(e.target.value)}
          >
            <option value="">Unassigned</option>
            {members.map((m) => (
              <option key={m.user.id} value={m.user.id}>
                {memberLabel(m.user)}
              </option>
            ))}
          </Select>
          <Select
            label="Priority"
            value={priority}
            disabled={readOnly}
            onChange={(e) => setPriority(e.target.value as Priority)}
            options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
          />

          {/* Severity only exists for bugs — it answers "how badly is it broken". */}
          {type === "BUG" ? (
            <Select
              label="Severity"
              value={severity}
              disabled={readOnly}
              onChange={(e) => setSeverity(e.target.value as Severity | "")}
            >
              <option value="">Not set</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {SEVERITY_LABEL[s]}
                </option>
              ))}
            </Select>
          ) : null}
        </div>

        {mode === "create" && !showMore ? (
          <button
            type="button"
            onClick={() => setShowMore(true)}
            className="text-xs font-medium text-accent transition-colors hover:text-accent-hover"
          >
            Size, sprint, due date and labels
          </button>
        ) : null}

        {showMore ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                label="Size"
                value={size}
                disabled={readOnly}
                onChange={(e) => setSize(e.target.value as TicketSize | "")}
              >
                <option value="">Not sized</option>
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {SIZE_LABEL[s]}
                  </option>
                ))}
              </Select>
              <Select
                label="Sprint"
                value={sprintId}
                disabled={readOnly || detailLoading}
                onChange={(e) => {
                  sprintTouched.current = true;
                  setSprintId(e.target.value);
                }}
              >
                <option value="">No sprint</option>
                {sprints.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>

            <DatePicker
              label="Due date"
              value={dueDate}
              disabled={readOnly}
              onChange={setDueDate}
              placeholder="No due date"
            />

            {labels.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-text-2">Labels</span>
                <div className="flex flex-wrap gap-1.5">
                  {labels.map((label) => {
                    const on = labelIds.includes(label.id);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        disabled={readOnly}
                        aria-pressed={on}
                        onClick={() => toggleLabel(label.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs transition-colors",
                          "disabled:pointer-events-none disabled:opacity-50",
                          on
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-border bg-surface text-text-2 hover:border-border-strong",
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: label.color }}
                        />
                        {label.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </form>

      {mode === "edit" && ticket ? (
        <div className="mt-5 space-y-5">
          <Section title="Pull requests">
            {detailLoading ? (
              <Spinner size="sm" />
            ) : (
              <div className="space-y-2">
                {prs.length === 0 ? (
                  <p className="text-xs text-text-3">Nothing linked yet.</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {prs.map((pr) => (
                      <li
                        key={pr.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-1 pl-2 pr-1 text-xs"
                      >
                        <PullRequestIcon className="text-text-3" />
                        <a
                          href={pr.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-[11px] text-text-2 hover:text-accent"
                        >
                          {describePr(pr)}
                        </a>
                        {/* UNKNOWN means no GitHub App yet, so a badge would be noise. */}
                        {pr.state !== "UNKNOWN" ? (
                          <Badge variant={PR_STATE_VARIANT[pr.state]} size="sm">
                            {PR_STATE_LABEL[pr.state]}
                          </Badge>
                        ) : null}
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => handleRemovePr(pr)}
                            aria-label={`Unlink ${describePr(pr)}`}
                            className="rounded-full p-1 text-text-3 transition-colors hover:bg-surface-3 hover:text-danger"
                          >
                            <CloseIcon size={11} />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                {canWrite ? (
                  <form onSubmit={handleAttachPr} className="flex items-end gap-2">
                    <Input
                      containerClassName="flex-1"
                      type="url"
                      value={prUrl}
                      onChange={(e) => setPrUrl(e.target.value)}
                      placeholder="https://github.com/org/repo/pull/123"
                      aria-label="Pull request URL"
                    />
                    <Button type="submit" size="sm" disabled={!prUrl.trim()}>
                      Link
                    </Button>
                  </form>
                ) : null}
              </div>
            )}
          </Section>

          <Section title={`Comments${comments.length > 0 ? ` (${comments.length})` : ""}`}>
            {detailLoading ? (
              <Spinner size="sm" />
            ) : (
              <div className="space-y-3">
                {comments.length === 0 ? (
                  <p className="text-xs text-text-3">No comments yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {comments.map((comment) => (
                      <li key={comment.id} className="flex gap-2.5">
                        <Avatar
                          size="sm"
                          name={comment.author?.name}
                          email={comment.author?.email}
                          src={comment.author?.avatarUrl}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs font-medium text-text">
                              {comment.author
                                ? (comment.author.name?.trim() || comment.author.email)
                                : "Removed user"}
                            </span>
                            <time
                              dateTime={new Date(comment.createdAt).toISOString()}
                              className="text-[11px] text-text-3"
                            >
                              {formatDistanceToNow(new Date(comment.createdAt), {
                                addSuffix: true,
                              })}
                            </time>
                          </div>
                          <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-2">
                            {comment.body}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {canWrite ? (
                  <form onSubmit={handleAddComment} className="space-y-2">
                    <Textarea
                      value={commentBody}
                      minRows={2}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="Add a comment"
                      aria-label="Add a comment"
                    />
                    <div className="flex justify-end">
                      <Button type="submit" size="sm" disabled={!commentBody.trim()}>
                        Comment
                      </Button>
                    </div>
                  </form>
                ) : null}
              </div>
            )}
          </Section>
        </div>
      ) : null}
    </Modal>
  );
}

export default TicketDialog;
