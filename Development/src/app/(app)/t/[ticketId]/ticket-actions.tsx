"use client";

import { useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import { addComment, attachPullRequest, removePullRequest, updateTicket } from "@/lib/actions/tickets";
import { Avatar, Badge, Button, Input, Select, Textarea, useToast } from "@/components/ui";

type Comment = {
  id: string;
  body: string;
  createdAt: string;
  authorName: string | null;
  authorEmail: string | null;
};

type Pr = {
  id: string;
  url: string;
  number: number | null;
  title: string | null;
  state: string;
};

type TicketColumn = {
  id: string;
  name: string;
  category: string;
};

export function TicketStatusControl({
  ticketId,
  currentColumnId,
  columns,
  canWrite,
}: {
  ticketId: string;
  currentColumnId: string;
  columns: TicketColumn[];
  canWrite: boolean;
}) {
  const { toast } = useToast();
  const [columnId, setColumnId] = useState(currentColumnId);
  const [pending, startTransition] = useTransition();

  function changeStatus(nextColumnId: string) {
    const previous = columnId;
    setColumnId(nextColumnId);
    startTransition(async () => {
      const result = await updateTicket({ ticketId, columnId: nextColumnId });
      if (!result.ok) {
        setColumnId(previous);
        toast(result.error, { variant: "error" });
        return;
      }
      toast("Status updated", { variant: "success" });
    });
  }

  return (
    <Select
      label="Status"
      value={columnId}
      disabled={!canWrite || pending}
      onChange={(event) => changeStatus(event.target.value)}
      options={columns.map((column) => ({ value: column.id, label: column.name }))}
      hint={canWrite ? "Move this ticket without returning to the board." : "Read-only access"}
      containerClassName="max-w-xs"
    />
  );
}

/** Parse "owner/repo#123" out of a GitHub PR URL for a compact chip label. */
function prLabel(pr: Pr) {
  if (pr.title) return pr.title;
  const match = pr.url.match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  return match ? `${match[2]}#${match[3]}` : pr.url.replace(/^https?:\/\//, "");
}

export function TicketActions({
  ticketId,
  comments: initialComments,
  pullRequests: initialPrs,
}: {
  ticketId: string;
  comments: Comment[];
  pullRequests: Pr[];
}) {
  const { toast } = useToast();
  const [comments, setComments] = useState(initialComments);
  const [prs, setPrs] = useState(initialPrs);
  const [body, setBody] = useState("");
  const [prUrl, setPrUrl] = useState("");
  const [pending, startTransition] = useTransition();

  function submitComment() {
    const text = body.trim();
    if (!text) return;

    // Optimistic: show it immediately, roll back if the server rejects it.
    const tempId = `temp-${Date.now()}`;
    setComments((c) => [
      ...c,
      {
        id: tempId,
        body: text,
        createdAt: new Date().toISOString(),
        authorName: "You",
        authorEmail: null,
      },
    ]);
    setBody("");

    startTransition(async () => {
      const result = await addComment(ticketId, text);
      if (!result.ok) {
        setComments((c) => c.filter((x) => x.id !== tempId));
        setBody(text);
        toast(result.error, { variant: "error" });
        return;
      }
      setComments((c) =>
        c.map((x) => (x.id === tempId ? { ...x, id: result.data.id } : x)),
      );
    });
  }

  function submitPr() {
    const url = prUrl.trim();
    if (!url) return;

    startTransition(async () => {
      const result = await attachPullRequest({ ticketId, url });
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      // The row the server actually stored, id and all — a placeholder id here
      // would make the chip impossible to unlink until the next page load, and
      // re-linking the same URL would stack a second chip on top of the first.
      const pr = result.data;
      setPrs((p) => [...p.filter((x) => x.id !== pr.id), pr]);
      setPrUrl("");
    });
  }

  function detachPr(id: string) {
    startTransition(async () => {
      const result = await removePullRequest(id);
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setPrs((current) => current.filter((pr) => pr.id !== id));
    });
  }

  return (
    <>
      <section className="mb-6">
        <h2 className="mb-2 text-sm font-medium text-text-2">Pull requests</h2>
        {prs.length > 0 ? (
          <ul className="mb-2 space-y-1.5">
            {prs.map((pr) => (
              <li
                key={pr.id}
                className="flex items-center gap-2 rounded border border-border bg-surface px-3 py-2"
              >
                <a
                  href={pr.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate text-sm hover:text-accent"
                >
                  {prLabel(pr)}
                </a>
                {pr.state !== "UNKNOWN" ? (
                  <Badge
                    variant={pr.state === "MERGED" ? "accent" : pr.state === "CLOSED" ? "danger" : "success"}
                    size="sm"
                  >
                    {pr.state}
                  </Badge>
                ) : null}
                <button
                  type="button"
                  onClick={() => detachPr(pr.id)}
                  disabled={pending}
                  aria-label="Remove pull request"
                  className="text-text-3 hover:text-danger"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex gap-2">
          <Input
            value={prUrl}
            onChange={(e) => setPrUrl(e.target.value)}
            placeholder="https://github.com/org/repo/pull/123"
            className="flex-1"
            aria-label="Pull request URL"
          />
          <Button variant="secondary" onClick={submitPr} disabled={pending || !prUrl.trim()}>
            Link
          </Button>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-medium text-text-2">
          Comments{comments.length > 0 ? ` (${comments.length})` : ""}
        </h2>
        <ul className="mb-3 space-y-3">
          {comments.map((c) => (
            <li key={c.id} className="flex gap-2.5">
              <Avatar
                name={c.authorName}
                email={c.authorEmail}
                size="xs"
                className="mt-0.5 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-text-3">
                  <span className="text-text-2">{c.authorName ?? c.authorEmail ?? "Someone"}</span>
                  {" · "}
                  {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm">{c.body}</p>
              </div>
            </li>
          ))}
        </ul>

        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Add a comment"
          minRows={2}
          aria-label="Add a comment"
          onKeyDown={(e) => {
            // Cmd/Ctrl+Enter submits, matching the capture box.
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              submitComment();
            }
          }}
        />
        <div className="mt-2 flex justify-end">
          <Button onClick={submitComment} loading={pending} disabled={!body.trim()}>
            Comment
          </Button>
        </div>
      </section>
    </>
  );
}
