import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccessError, canWrite, getViewer } from "@/lib/access";
import { getBoard, getProjectStats } from "@/lib/queries";
import { Board } from "@/components/board/Board";
import { EmptyState } from "@/components/ui";

export const metadata: Metadata = { title: "Board — AndX Board" };

function Stat({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div className="flex flex-col">
      <span
        className={`text-lg font-semibold tabular-nums ${tone === "danger" ? "text-danger" : "text-text"}`}
      >
        {value}
      </span>
      <span className="text-[11px] uppercase tracking-wide text-text-3">{label}</span>
    </div>
  );
}

export default async function ProjectBoardPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  const viewer = await getViewer();
  if (!viewer) redirect(`/login?callbackUrl=${encodeURIComponent(`/p/${projectId}`)}`);

  let board: Awaited<ReturnType<typeof getBoard>>;
  let stats: Awaited<ReturnType<typeof getProjectStats>>;
  try {
    [board, stats] = await Promise.all([
      getBoard(projectId, viewer),
      getProjectStats(projectId, viewer),
    ]);
  } catch (err) {
    // A project the viewer may not see is indistinguishable from one that does
    // not exist — the access layer already collapses both, and so does this.
    if (err instanceof AccessError) {
      return (
        <div className="mx-auto w-full max-w-2xl px-4 py-20">
          <EmptyState
            title="Project not found"
            description="It may have been deleted, or you may not have been added to it."
          />
        </div>
      );
    }
    throw err;
  }

  const { project, columns, tickets, labels, members, sprints, access } = board;

  return (
    <div className="flex w-full flex-1 flex-col gap-5 px-4 py-6 sm:px-6">
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span
            aria-hidden="true"
            className="h-3 w-3 shrink-0 rounded-full"
            style={{ backgroundColor: project.color }}
          />
          <h1 className="text-lg font-semibold text-text">{project.name}</h1>
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-text-2">
            {project.key}
          </span>
          <span className="text-xs text-text-3">
            {stats.total} {stats.total === 1 ? "ticket" : "tickets"}
          </span>

          {project.prdUrl ? (
            <a
              href={project.prdUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ml-auto inline-flex items-center gap-1.5 text-xs font-medium text-accent transition-colors hover:text-accent-hover"
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6.5 3.5h7l5 5v12a1.5 1.5 0 0 1-1.5 1.5h-10.5A1.5 1.5 0 0 1 5 20.5v-15.5A1.5 1.5 0 0 1 6.5 3.5Z" />
                <path d="M13.5 3.5v5h5M8.5 13h7M8.5 17h4.5" />
              </svg>
              PRD
            </a>
          ) : null}
        </div>

        {project.description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-text-2">{project.description}</p>
        ) : null}

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface px-4 py-3 min-[440px]:grid-cols-4 sm:flex sm:flex-wrap sm:items-center sm:gap-x-8">
          <Stat label="Done" value={`${stats.percentDone}%`} />
          <Stat label="In progress" value={String(stats.inProgress)} />
          <Stat label="Completed" value={`${stats.done} / ${stats.total}`} />
          <Stat
            label="Overdue"
            value={String(stats.overdue)}
            tone={stats.overdue > 0 ? "danger" : undefined}
          />
        </div>
      </header>

      <Board
        projectId={project.id}
        columns={columns}
        tickets={tickets}
        labels={labels}
        members={members}
        sprints={sprints}
        canWrite={canWrite(access)}
        viewer={{ id: viewer.id, name: viewer.name, email: viewer.email }}
      />
    </div>
  );
}
