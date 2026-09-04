"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { useMemo, useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
  type BadgeVariant,
  type DropdownItem,
} from "@/components/ui";
import { cancelSprint, completeSprint, createSprint, startSprint } from "@/lib/actions/sprints";

type ProjectSummary = {
  id: string;
  name: string;
  key: string;
  color: string;
};

type SprintRow = {
  id: string;
  name: string;
  goal: string | null;
  review: string | null;
  status: "PLANNED" | "ACTIVE" | "COMPLETED" | "CANCELLED";
  startDate: string;
  endDate: string;
  project: ProjectSummary;
  total: number;
  done: number;
  overdue: number;
  unassigned: number;
  blocked: number;
  percentDone: number;
  daysLeft: number;
  canManage: boolean;
};

type AttentionReason = "OVERDUE" | "DUE_SOON" | "STALE" | "BLOCKED" | "UNASSIGNED";

type AttentionRow = {
  id: string;
  key: string;
  title: string;
  priority: "URGENT" | "HIGH" | "MEDIUM" | "LOW";
  severity: "BLOCKER" | "CRITICAL" | "MAJOR" | "MINOR" | "TRIVIAL" | null;
  dueDate: string | null;
  lastActivityAt: string;
  assigneeId: string | null;
  project: ProjectSummary;
  column: { name: string; category: string };
  sprint: { id: string; name: string; status: string } | null;
  assignee: {
    id: string;
    name: string | null;
    email: string;
    avatarUrl: string | null;
  } | null;
  staleDays: number;
  reasons: AttentionReason[];
  urgency: number;
};

type PulseData = {
  generatedAt: string;
  stats: {
    activeSprints: number;
    overdue: number;
    stale: number;
    needsAttention: number;
  };
  sprints: SprintRow[];
  attention: AttentionRow[];
  manageableProjects: Array<
    ProjectSummary & { depth: number; canManage: true }
  >;
};

const REASON: Record<AttentionReason, { label: string; variant: BadgeVariant }> = {
  BLOCKED: { label: "Blocked", variant: "danger" },
  OVERDUE: { label: "Overdue", variant: "danger" },
  UNASSIGNED: { label: "Unassigned", variant: "warning" },
  STALE: { label: "Stale", variant: "warning" },
  DUE_SOON: { label: "Due soon", variant: "info" },
};

type Filter = "ALL" | AttentionReason;

export function PulseScreen({ data }: { data: PulseData }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [filter, setFilter] = useState<Filter>("ALL");
  const [creating, setCreating] = useState(false);
  const [reviewing, setReviewing] = useState<SprintRow | null>(null);
  const [cancelling, setCancelling] = useState<SprintRow | null>(null);

  const active = data.sprints.filter((sprint) => sprint.status === "ACTIVE");
  const planned = data.sprints.filter((sprint) => sprint.status === "PLANNED");
  const completed = data.sprints.filter((sprint) => sprint.status === "COMPLETED");
  const visibleAttention = useMemo(
    () =>
      filter === "ALL"
        ? data.attention
        : data.attention.filter((ticket) => ticket.reasons.includes(filter)),
    [data.attention, filter],
  );

  function onStart(sprint: SprintRow) {
    startTransition(async () => {
      const result = await startSprint(sprint.id);
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      toast(`${sprint.name} started`, { variant: "success" });
      router.refresh();
    });
  }

  function onCancel(sprint: SprintRow) {
    startTransition(async () => {
      const result = await cancelSprint(sprint.id);
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setCancelling(null);
      toast(`${sprint.name} cancelled`, { variant: "success" });
      router.refresh();
    });
  }

  function sprintItems(sprint: SprintRow): DropdownItem[] {
    const items: DropdownItem[] = [
      { label: "Open project board", onSelect: () => router.push(`/p/${sprint.project.id}`) },
    ];
    if (!sprint.canManage) return items;
    if (sprint.status === "PLANNED") {
      items.push({ label: "Start sprint", onSelect: () => onStart(sprint), disabled: pending });
      items.push({ label: "Cancel sprint", onSelect: () => setCancelling(sprint), danger: true });
    } else if (sprint.status === "ACTIVE") {
      items.push({ label: "Complete and review", onSelect: () => setReviewing(sprint) });
      items.push({ label: "Cancel sprint", onSelect: () => setCancelling(sprint), danger: true });
    }
    return items;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold">Delivery pulse</h1>
            <span className="relative flex size-2" aria-hidden="true">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-40" />
              <span className="relative inline-flex size-2 rounded-full bg-success" />
            </span>
          </div>
          <p className="mt-1 text-sm text-text-2">
            Active delivery, slipping work and decisions that need an owner.
          </p>
        </div>
        {data.manageableProjects.length > 0 ? (
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            Plan sprint
          </Button>
        ) : null}
      </header>

      <section aria-label="Delivery summary" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <PulseStat label="Active sprints" value={data.stats.activeSprints} tone="accent" />
        <PulseStat
          label="Needs attention"
          value={data.stats.needsAttention}
          tone={data.stats.needsAttention > 0 ? "warning" : "neutral"}
        />
        <PulseStat
          label="Overdue"
          value={data.stats.overdue}
          tone={data.stats.overdue > 0 ? "danger" : "neutral"}
        />
        <PulseStat
          label="Stale 7+ days"
          value={data.stats.stale}
          tone={data.stats.stale > 0 ? "warning" : "neutral"}
        />
      </section>

      <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.75fr)]">
        <section aria-labelledby="active-sprints">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="active-sprints" className="text-sm font-medium text-text-2">
              Active sprints
            </h2>
            <span className="text-[11px] text-text-3 tabular-nums">{active.length} running</span>
          </div>
          {active.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface">
              <EmptyState
                title="No sprint is active"
                description={
                  planned.length > 0
                    ? "Start a planned sprint when the team is ready."
                    : "Plan a sprint to give current work a goal and finish line."
                }
                size="sm"
              />
            </div>
          ) : (
            <ul className="space-y-3">
              {active.map((sprint) => (
                <SprintCard key={sprint.id} sprint={sprint} items={sprintItems(sprint)} />
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-8">
          <section aria-labelledby="planned-sprints">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="planned-sprints" className="text-sm font-medium text-text-2">
                Up next
              </h2>
              <span className="text-[11px] text-text-3 tabular-nums">{planned.length} planned</span>
            </div>
            {planned.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
                <p className="text-sm font-medium">No planned sprints</p>
                <p className="mt-1 text-xs text-text-3">The next delivery window will appear here.</p>
              </div>
            ) : (
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {planned.map((sprint, index) => (
                  <li
                    key={sprint.id}
                    className={cn("p-3.5", index > 0 && "border-t border-border")}
                  >
                    <div className="flex items-start gap-3">
                      <ProjectMark project={sprint.project} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/p/${sprint.project.id}`}
                            className="truncate text-sm font-medium hover:text-accent hover:underline"
                            aria-label={`Open ${sprint.name} board`}
                          >
                            {sprint.name}
                          </Link>
                          <Badge variant="neutral">Planned</Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-text-3">
                          {sprint.project.name} · {dateRange(sprint.startDate, sprint.endDate)}
                        </p>
                        {sprint.goal ? (
                          <p className="mt-2 line-clamp-2 text-xs leading-5 text-text-2">
                            {sprint.goal}
                          </p>
                        ) : null}
                        <p className="mt-2 text-[11px] text-text-3 tabular-nums">
                          {sprint.total} {sprint.total === 1 ? "ticket" : "tickets"}
                        </p>
                      </div>
                      <Dropdown label={`Actions for ${sprint.name}`} items={sprintItems(sprint)} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {completed.length > 0 ? (
            <section aria-labelledby="recent-reviews">
              <div className="mb-3 flex items-center justify-between">
                <h2 id="recent-reviews" className="text-sm font-medium text-text-2">
                  Recent reviews
                </h2>
                <span className="text-[11px] text-text-3 tabular-nums">Last {completed.length}</span>
              </div>
              <ul className="overflow-hidden rounded-xl border border-border bg-surface">
                {completed.map((sprint, index) => (
                  <li key={sprint.id} className={cn("p-3.5", index > 0 && "border-t border-border")}>
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-1 size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: sprint.project.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/p/${sprint.project.id}`}
                          className="block truncate text-xs font-medium hover:text-accent hover:underline"
                          aria-label={`Open ${sprint.name} board`}
                        >
                          {sprint.name}
                        </Link>
                        <p className="mt-0.5 truncate text-[11px] text-text-3">
                          {sprint.project.name} · {sprint.done}/{sprint.total} completed
                        </p>
                        {sprint.review ? (
                          <p className="mt-2 line-clamp-3 text-xs leading-5 text-text-2">
                            {sprint.review}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>

      <section aria-labelledby="attention" className="mt-10">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="attention" className="text-sm font-medium text-text-2">
              Needs attention
            </h2>
            <p className="mt-0.5 text-xs text-text-3">
              Blocked, overdue, stale, due soon or moving without an owner.
            </p>
          </div>
          <div className="flex max-w-full gap-1 overflow-x-auto rounded-lg bg-surface-2 p-1" aria-label="Filter attention list">
            {(
              [
                ["ALL", "All"],
                ["BLOCKED", "Blocked"],
                ["OVERDUE", "Overdue"],
                ["STALE", "Stale"],
                ["UNASSIGNED", "Unassigned"],
                ["DUE_SOON", "Due soon"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={cn(
                  "shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors",
                  filter === value
                    ? "bg-surface text-text shadow-sm"
                    : "text-text-3 hover:text-text-2",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {visibleAttention.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-surface">
            <EmptyState
              title={filter === "ALL" ? "Everything is moving" : "Nothing in this filter"}
              description={
                filter === "ALL"
                  ? "No blocked, slipping, stale or unowned active work."
                  : "Try another attention filter."
              }
              size="sm"
            />
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {visibleAttention.map((ticket) => (
              <AttentionItem key={ticket.id} ticket={ticket} />
            ))}
          </ul>
        )}
      </section>

      {creating ? (
        <CreateSprintModal
          projects={data.manageableProjects}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            router.refresh();
          }}
        />
      ) : null}
      {reviewing ? (
        <CompleteSprintModal
          sprint={reviewing}
          onClose={() => setReviewing(null)}
          onDone={() => {
            setReviewing(null);
            router.refresh();
          }}
        />
      ) : null}
      {cancelling ? (
        <Modal
          open
          onClose={() => setCancelling(null)}
          title={`Cancel ${cancelling.name}?`}
          description="The sprint will leave active planning. Its tickets stay on their boards and can be moved to another sprint."
          closeOnBackdrop={false}
          footer={
            <>
              <Button onClick={() => setCancelling(null)}>Keep sprint</Button>
              <Button variant="danger" loading={pending} onClick={() => onCancel(cancelling)}>
                Cancel sprint
              </Button>
            </>
          }
        >
          <p className="text-sm text-text-2">This keeps the sprint record but it cannot be restarted.</p>
        </Modal>
      ) : null}
    </div>
  );
}

function PulseStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "accent" | "warning" | "danger" | "neutral";
}) {
  const bar = {
    accent: "bg-accent",
    warning: "bg-warning",
    danger: "bg-danger",
    neutral: "bg-border-strong",
  }[tone];
  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-surface p-4">
      <span className={cn("absolute inset-x-0 top-0 h-0.5", bar)} aria-hidden="true" />
      <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-text-3">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function ProjectMark({ project }: { project: ProjectSummary }) {
  return (
    <span
      className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2 font-mono text-[10px] font-semibold text-text-2"
      style={{ borderLeft: `3px solid ${project.color}` }}
      aria-label={project.name}
      title={project.name}
    >
      {project.key.slice(0, 3)}
    </span>
  );
}

function SprintCard({ sprint, items }: { sprint: SprintRow; items: DropdownItem[] }) {
  const late = sprint.daysLeft < 0;
  return (
    <li className="overflow-hidden rounded-xl border border-border bg-surface">
      <div className="p-4">
        <div className="flex items-start gap-3">
          <ProjectMark project={sprint.project} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate text-sm font-semibold">
                <Link
                  href={`/p/${sprint.project.id}`}
                  className="hover:text-accent hover:underline"
                  aria-label={`Open ${sprint.name} board`}
                >
                  {sprint.name}
                </Link>
              </h3>
              <Badge variant="success" dot>Active</Badge>
              {late ? <Badge variant="danger">Past end date</Badge> : null}
            </div>
            <p className="mt-0.5 text-xs text-text-3">
              <Link href={`/p/${sprint.project.id}`} className="hover:text-text-2 hover:underline">
                {sprint.project.name}
              </Link>{" "}
              · {dateRange(sprint.startDate, sprint.endDate)}
            </p>
            {sprint.goal ? (
              <p className="mt-2 line-clamp-2 text-sm leading-5 text-text-2">{sprint.goal}</p>
            ) : null}
          </div>
          <Dropdown label={`Actions for ${sprint.name}`} items={items} />
        </div>

        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="text-text-3">{sprint.done} of {sprint.total} complete</span>
            <span className="font-medium tabular-nums">{sprint.percentDone}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-500"
              style={{ width: `${sprint.percentDone}%` }}
            />
          </div>
        </div>
      </div>
      <dl className="grid grid-cols-2 border-t border-border bg-surface-2/60 sm:grid-cols-4">
        <SprintMetric label={late ? "Days late" : "Days left"} value={Math.abs(sprint.daysLeft)} danger={late} />
        <SprintMetric label="Blocked" value={sprint.blocked} danger={sprint.blocked > 0} />
        <SprintMetric label="Overdue" value={sprint.overdue} danger={sprint.overdue > 0} />
        <SprintMetric label="Unassigned" value={sprint.unassigned} danger={false} />
      </dl>
    </li>
  );
}

function SprintMetric({ label, value, danger }: { label: string; value: number; danger: boolean }) {
  return (
    <div className="border-r border-border px-3 py-2.5 last:border-r-0">
      <dt className="truncate text-[10px] text-text-3">{label}</dt>
      <dd className={cn("mt-0.5 text-sm font-semibold tabular-nums", danger && "text-danger")}>{value}</dd>
    </div>
  );
}

function AttentionItem({ ticket }: { ticket: AttentionRow }) {
  return (
    <li>
      <Link
        href={`/t/${ticket.id}`}
        className="grid gap-2 px-3.5 py-3 transition-colors hover:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span
            className="mt-1.5 size-2 shrink-0 rounded-full"
            style={{ backgroundColor: ticket.project.color }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 font-mono text-[11px] text-text-3">{ticket.key}</span>
              <span className="truncate text-sm font-medium">{ticket.title}</span>
            </div>
            <p className="mt-1 truncate text-[11px] text-text-3">
              {ticket.project.name} · {ticket.column.name}
              {ticket.sprint ? ` · ${ticket.sprint.name}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          {ticket.reasons.map((reason) => (
            <Badge key={reason} variant={REASON[reason].variant}>
              {reason === "STALE" ? `${ticket.staleDays}d stale` : REASON[reason].label}
            </Badge>
          ))}
          {ticket.dueDate ? (
            <span className="ml-1 text-[11px] text-text-3 tabular-nums">
              {format(new Date(ticket.dueDate), "d MMM")}
            </span>
          ) : null}
          {ticket.assignee ? (
            <Avatar
              name={ticket.assignee.name}
              email={ticket.assignee.email}
              src={ticket.assignee.avatarUrl}
              size="xs"
              className="ml-1"
            />
          ) : null}
        </div>
      </Link>
    </li>
  );
}

function CreateSprintModal({
  projects,
  onClose,
  onDone,
}: {
  projects: PulseData["manageableProjects"];
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const today = new Date();
  const twoWeeks = new Date(today.getTime() + 13 * 24 * 60 * 60 * 1_000);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [startDate, setStartDate] = useState(toDateInput(today));
  const [endDate, setEndDate] = useState(toDateInput(twoWeeks));
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createSprint({ projectId, name, goal: goal || null, startDate, endDate });
      if (!result.ok) {
        setError(result.error);
        toast(result.error, { variant: "error" });
        return;
      }
      toast("Sprint planned", { variant: "success", description: result.data.name });
      onDone();
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Plan a sprint"
      description="Define the delivery window first. Add tickets from the project board."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="create-sprint" variant="primary" loading={pending}>Plan sprint</Button>
        </>
      }
    >
      <form id="create-sprint" onSubmit={onSubmit} className="space-y-4">
        <Select
          label="Project"
          value={projectId}
          onChange={(event) => setProjectId(event.target.value)}
          options={projects.map((project) => ({
            value: project.id,
            label: `${"— ".repeat(project.depth)}${project.name} (${project.key})`,
          }))}
          required
        />
        <Input label="Sprint name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} required autoFocus />
        <Textarea label="Goal" value={goal} onChange={(event) => setGoal(event.target.value)} maxLength={500} minRows={2} hint="One outcome the team can use to make trade-offs." />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Starts" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} required />
          <Input label="Ends" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} required />
        </div>
        {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      </form>
    </Modal>
  );
}

function CompleteSprintModal({
  sprint,
  onClose,
  onDone,
}: {
  sprint: SprintRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [review, setReview] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await completeSprint({ sprintId: sprint.id, review });
      if (!result.ok) {
        setError(result.error);
        toast(result.error, { variant: "error" });
        return;
      }
      toast(`${sprint.name} completed`, { variant: "success" });
      onDone();
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Complete ${sprint.name}`}
      description={`${sprint.done} of ${sprint.total} tickets are done. The review becomes the permanent sprint record.`}
      closeOnBackdrop={false}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="complete-sprint" variant="primary" loading={pending}>Complete sprint</Button>
        </>
      }
    >
      <form id="complete-sprint" onSubmit={onSubmit}>
        <Textarea
          label="Sprint review"
          value={review}
          onChange={(event) => setReview(event.target.value)}
          minRows={5}
          maxLength={4_000}
          placeholder="What shipped, what slipped, and what changes next sprint?"
          required
          autoFocus
        />
        {error ? <p role="alert" className="mt-3 text-xs text-danger">{error}</p> : null}
      </form>
    </Modal>
  );
}

function dateRange(start: string, end: string) {
  const a = new Date(start);
  const b = new Date(end);
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${format(a, "d")}–${format(b, "d MMM")}`;
  }
  return `${format(a, "d MMM")}–${format(b, "d MMM")}`;
}

function toDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
