"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { submitContext } from "@/lib/actions/context";
import type { ContextAnalysis } from "@/lib/ai";
import { Badge, Button, Select, Textarea, useToast } from "@/components/ui";

export function ContextSubmitForm({
  projects,
}: {
  projects: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [content, setContent] = useState("");
  const [analysis, setAnalysis] = useState<ContextAnalysis | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!projectId || content.trim().length < 20) return;

    startTransition(async () => {
      const result = await submitContext({ projectId, content });
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }

      setContent("");
      setAnalysis(result.data.analysis);

      if (result.data.unchanged) {
        toast("Submitted, but nothing changed since last time", { variant: "info" });
      } else {
        toast("Context submitted", { variant: "success" });
      }
      router.refresh();
    });
  }

  return (
    <div className="rounded-lg border border-border bg-surface p-4">
      <div className="mb-3 max-w-xs">
        <Select
          label="Project"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
        />
      </div>

      <Textarea
        label="CLAUDE.md contents"
        hint="Paste the whole file. It is compared against your last submission."
        value={content}
        onChange={(e) => setContent(e.target.value)}
        minRows={8}
        maxRows={20}
        placeholder="# Project context…"
        className="font-mono text-xs"
      />

      <div className="mt-3 flex justify-end">
        <Button
          onClick={submit}
          loading={pending}
          disabled={!projectId || content.trim().length < 20}
        >
          Submit
        </Button>
      </div>

      {analysis ? (
        <div className="mt-4 border-t border-border pt-4">
          <div className="mb-3 flex items-center gap-2">
            <span className="text-sm font-medium">Analysis</span>
            <Badge
              variant={
                analysis.healthScore >= 70
                  ? "success"
                  : analysis.healthScore >= 40
                    ? "warning"
                    : "danger"
              }
              size="sm"
            >
              Health {analysis.healthScore}
            </Badge>
          </div>

          <p className="text-sm text-text-2">{analysis.summary}</p>

          {analysis.changeSummary ? (
            <div className="mt-3">
              <p className="text-[11px] uppercase tracking-wide text-text-3">
                What changed
              </p>
              <p className="mt-1 text-sm text-text-2">{analysis.changeSummary}</p>
            </div>
          ) : null}

          {analysis.driftFlags.length > 0 ? (
            <div className="mt-3">
              <p className="text-[11px] uppercase tracking-wide text-warning">
                Drift from the tickets
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-text-2">
                {analysis.driftFlags.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {analysis.risks.length > 0 ? (
            <div className="mt-3">
              <p className="text-[11px] uppercase tracking-wide text-danger">Risks</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-text-2">
                {analysis.risks.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
