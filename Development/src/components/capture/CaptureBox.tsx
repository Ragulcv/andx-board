"use client";

/** A focused text-first capture box that always returns a reviewable draft. */
import { useRef, useState } from "react";
import { Button, Textarea, useToast } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  submitCapture,
  type CaptureProject,
  type CaptureSubmission,
} from "@/lib/actions/capture";
import { DraftCard } from "./DraftCard";

export interface CaptureBoxProps {
  projects: CaptureProject[];
  /** Called after a ticket is filed, so a modal can close or a list can refresh. */
  onFiled?: (ticket: { id: string; key: string }) => void;
  autoFocus?: boolean;
  placeholder?: string;
  className?: string;
}

export function CaptureBox({
  projects,
  onFiled,
  autoFocus = false,
  placeholder = "Describe a task, bug, or follow-up",
  className,
}: CaptureBoxProps) {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submission, setSubmission] = useState<CaptureSubmission | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  async function handleSubmit() {
    const value = text.trim();
    if (!value || submitting) return;

    setSubmitting(true);
    const result = await submitCapture({ text: value, source: "WEB" });
    setSubmitting(false);

    if (!result.ok) {
      toast(result.error, { variant: "error" });
      return;
    }
    setSubmission(result.data);
  }

  function handleCreated(ticket: { id: string; key: string }) {
    setSubmission(null);
    setText("");
    toast(`${ticket.key} created`, { variant: "success" });
    onFiled?.(ticket);
  }

  if (submission) {
    return (
      <DraftCard
        className={className}
        messageId={submission.messageId}
        draft={submission.draft}
        suggestion={submission.suggestion}
        projects={projects}
        onCreated={handleCreated}
        onDiscard={() => setSubmission(null)}
      />
    );
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="rounded-xl border border-border bg-surface p-3 shadow-sm">
        <Textarea
          ref={textareaRef}
          value={text}
          autoFocus={autoFocus}
          minRows={3}
          maxRows={14}
          placeholder={placeholder}
          aria-label="What needs doing"
          disabled={submitting}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              void handleSubmit();
            }
          }}
          className="border-0 bg-transparent px-0 shadow-none hover:border-0 focus:outline-none"
          containerClassName="gap-0"
        />

        <div className="mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-2">
          <p className="mr-auto text-xs text-text-2">Ctrl/Cmd + Enter to continue</p>
          <Button
            variant="primary"
            size="sm"
            loading={submitting}
            disabled={!text.trim()}
            onClick={() => void handleSubmit()}
          >
            {submitting ? "Reading" : "Continue"}
          </Button>
        </div>
      </div>

      {projects.length === 0 ? (
        <p className="text-xs text-text-3">
          You are not on any project yet, so there is nowhere to file this. Ask an admin to add you.
        </p>
      ) : null}
    </div>
  );
}

export default CaptureBox;
