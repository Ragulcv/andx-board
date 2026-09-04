"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cn } from "@/lib/cn";
import {
  Badge,
  Button,
  Dropdown,
  EmptyState,
  Input,
  Modal,
  Select,
  Textarea,
  useToast,
  type DropdownItem,
} from "@/components/ui";
import {
  createProject,
  deleteProject,
  setProjectArchived,
  updateProject,
} from "@/lib/actions/projects";

export type ProjectRow = {
  id: string;
  name: string;
  key: string;
  color: string;
  description: string | null;
  prdUrl: string | null;
  parentId: string | null;
  depth: number;
  archived: boolean;
  total: number;
  open: number;
  overdue: number;
  members: number;
  /** LEAD on this project, or an org admin. Decides which actions are offered. */
  canManage: boolean;
};

type Props = {
  rows: ProjectRow[];
  isOrgAdmin: boolean;
  maxDepth: number;
};

/**
 * Project colours are DATA, not design tokens — they are stored per row and
 * validated as `#RRGGBB` by the action, so this is the one place a literal hex
 * belongs. The set stays small and muted so a tree of them still reads calm.
 */
const SWATCHES = [
  { value: "#5B5BD6", label: "Indigo" },
  { value: "#0891B2", label: "Cyan" },
  { value: "#12805C", label: "Green" },
  { value: "#A35A00", label: "Amber" },
  { value: "#CC2E3D", label: "Red" },
  { value: "#7C3AED", label: "Violet" },
  { value: "#BE185D", label: "Pink" },
  { value: "#5C5C68", label: "Slate" },
] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;

type Rollup = { total: number; open: number; overdue: number };

type Line = {
  row: ProjectRow;
  /** Depth within the rendered tree, which is not the stored depth when an
   *  ancestor is invisible to this viewer and the child surfaces as a root. */
  level: number;
  rollup: Rollup;
};

/** Flatten rows into render order, parents first, carrying subtree roll-ups. */
function toLines(rows: ProjectRow[]): Line[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const childrenOf = new Map<string, ProjectRow[]>();
  const roots: ProjectRow[] = [];

  for (const row of rows) {
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    if (!parent) {
      roots.push(row);
      continue;
    }
    const list = childrenOf.get(parent.id) ?? [];
    list.push(row);
    childrenOf.set(parent.id, list);
  }

  const lines: Line[] = [];

  function walk(row: ProjectRow, level: number): Rollup {
    const line: Line = {
      row,
      level,
      rollup: { total: row.total, open: row.open, overdue: row.overdue },
    };
    lines.push(line);
    for (const child of childrenOf.get(row.id) ?? []) {
      const sub = walk(child, level + 1);
      line.rollup.total += sub.total;
      line.rollup.open += sub.open;
      line.rollup.overdue += sub.overdue;
    }
    return line.rollup;
  }

  for (const root of roots) walk(root, 0);
  return lines;
}

/** The project and everything under it — what the server archives as one unit. */
function subtreeIds(rows: ProjectRow[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  // Rows arrive shallowest-first, so one pass is enough to reach every level.
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (row.parentId && ids.has(row.parentId) && !ids.has(row.id)) {
        ids.add(row.id);
        grew = true;
      }
    }
  }
  return ids;
}

export function ProjectsScreen({ rows: serverRows, isOrgAdmin, maxDepth }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  // Optimistic copy of the server rows. Re-seeded during render whenever a
  // refresh delivers a new list, so the server stays the source of truth.
  const [rows, setRows] = useState(serverRows);
  const [seed, setSeed] = useState(serverRows);
  if (seed !== serverRows) {
    setSeed(serverRows);
    setRows(serverRows);
  }

  const [form, setForm] = useState<
    { kind: "create"; parentId: string } | { kind: "edit"; row: ProjectRow } | null
  >(null);
  const [confirmingDelete, setConfirmingDelete] = useState<ProjectRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const active = rows.filter((r) => !r.archived);
  const archived = rows.filter((r) => r.archived);
  const activeLines = toLines(active);
  const archivedLines = toLines(archived);

  // A parent must be manageable and still have room beneath it: the action
  // refuses anything that would push a project past MAX_DEPTH.
  const parentOptions = active.filter((r) => r.canManage && r.depth < maxDepth);
  const canCreate = isOrgAdmin || parentOptions.length > 0;

  function onArchive(row: ProjectRow, archive: boolean) {
    const previous = rows;
    const affected = subtreeIds(rows, row.id);
    setRows(rows.map((r) => (affected.has(r.id) ? { ...r, archived: archive } : r)));

    startTransition(async () => {
      const result = await setProjectArchived(row.id, archive);
      if (!result.ok) {
        setRows(previous);
        toast(result.error, { variant: "error" });
        return;
      }
      toast(archive ? "Project archived" : "Project restored", { variant: "success" });
      router.refresh();
    });
  }

  function onDelete(row: ProjectRow) {
    setDeleteError(null);

    startTransition(async () => {
      const result = await deleteProject(row.id);
      if (!result.ok) {
        // The action refuses a project that still has children; that reason is
        // the whole point of the message, so it stays on screen rather than
        // disappearing with the toast.
        setDeleteError(result.error);
        toast(result.error, { variant: "error" });
        return;
      }
      setRows((current) => current.filter((project) => project.id !== row.id));
      setConfirmingDelete(null);
      toast("Project deleted", { variant: "success" });
      router.refresh();
    });
  }

  function itemsFor(row: ProjectRow): DropdownItem[] {
    const items: DropdownItem[] = [
      { label: "Open board", onSelect: () => router.push(`/p/${row.id}`) },
      { label: "Members", onSelect: () => router.push(`/projects/${row.id}/members`) },
    ];
    if (!row.canManage) return items;

    items.push({ label: "Edit", onSelect: () => setForm({ kind: "edit", row }) });
    if (!row.archived && row.depth < maxDepth) {
      items.push({
        label: "Add sub-project",
        onSelect: () => setForm({ kind: "create", parentId: row.id }),
      });
    }
    items.push({
      label: row.archived ? "Unarchive" : "Archive",
      onSelect: () => onArchive(row, !row.archived),
    });
    if (isOrgAdmin) {
      items.push({
        label: "Delete",
        danger: true,
        onSelect: () => {
          setDeleteError(null);
          setConfirmingDelete(row);
        },
      });
    }
    return items;
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Projects</h1>
          <p className="mt-1 text-sm text-text-2">
            {active.length} active{archived.length > 0 ? `, ${archived.length} archived` : ""}.
            Sub-projects nest up to {maxDepth} levels deep.
          </p>
        </div>
        {canCreate ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setForm({ kind: "create", parentId: "" })}
          >
            New project
          </Button>
        ) : null}
      </header>

      <section aria-labelledby="active-projects">
        <h2 id="active-projects" className="mb-3 text-sm font-medium text-text-2">
          Active
        </h2>
        {activeLines.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border">
            <EmptyState
              title="No projects yet"
              description={
                canCreate
                  ? "Create one to get a board, six delivery columns and a ticket key."
                  : "You have not been added to any project yet."
              }
              size="sm"
              action={
                canCreate
                  ? {
                      label: "New project",
                      onClick: () => setForm({ kind: "create", parentId: "" }),
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {activeLines.map((line, index) => (
              <ProjectLine
                key={line.row.id}
                line={line}
                items={itemsFor(line.row)}
                menuSide={index === activeLines.length - 1 ? "top" : "bottom"}
              />
            ))}
          </ul>
        )}
      </section>

      {archived.length > 0 ? (
        <section aria-labelledby="archived-projects" className="mt-10">
          <button
            type="button"
            id="archived-projects"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((v) => !v)}
            className="flex items-center gap-1.5 text-sm font-medium text-text-2 hover:text-text"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn("transition-transform", showArchived && "rotate-90")}
              aria-hidden="true"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
            Archived
            <span className="text-text-3 tabular-nums">{archived.length}</span>
          </button>

          {showArchived ? (
            <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-surface">
              {archivedLines.map((line, index) => (
                <ProjectLine
                  key={line.row.id}
                  line={line}
                  items={itemsFor(line.row)}
                  menuSide={index === archivedLines.length - 1 ? "top" : "bottom"}
                />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {form ? (
        <ProjectFormModal
          mode={form}
          parents={parentOptions}
          allowTopLevel={isOrgAdmin}
          onClose={() => setForm(null)}
          onDone={() => {
            setForm(null);
            router.refresh();
          }}
        />
      ) : null}

      <Modal
        open={confirmingDelete !== null}
        onClose={() => setConfirmingDelete(null)}
        title="Delete project"
        description="Its tickets, columns and test cases go with it. This cannot be undone."
        size="sm"
        closeOnBackdrop={false}
        footer={
          <>
            <Button onClick={() => setConfirmingDelete(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() => confirmingDelete && onDelete(confirmingDelete)}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-text-2">
          Delete <span className="font-medium text-text">{confirmingDelete?.name}</span>?
        </p>
        {deleteError ? (
          <p role="alert" className="mt-3 rounded-md bg-danger-soft px-2.5 py-2 text-xs text-danger">
            {deleteError}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}

function ProjectLine({
  line,
  items,
  menuSide,
}: {
  line: Line;
  items: DropdownItem[];
  menuSide: "bottom" | "top";
}) {
  const { row, rollup, level } = line;

  return (
    <li>
      <div
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2.5 pr-2"
        style={{ paddingLeft: `${12 + level * 20}px` }}
      >
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: row.color }}
          aria-hidden="true"
        />
        <Link
          href={`/p/${row.id}`}
          className={cn(
            "min-w-0 flex-1 truncate text-sm font-medium sm:flex-none",
            row.archived ? "text-text-2" : "text-text hover:text-accent",
          )}
        >
          {row.name}
        </Link>
        <span className="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-text-2">
          {row.key}
        </span>
        {row.archived ? (
          <Badge variant="neutral" size="sm">
            Archived
          </Badge>
        ) : null}

        <span className="ml-5 flex w-[calc(100%-1.25rem)] min-w-0 items-center gap-2 sm:ml-auto sm:w-auto sm:shrink-0 sm:gap-2.5">
          {rollup.overdue > 0 ? (
            <Badge variant="danger" size="sm">
              {rollup.overdue} overdue
            </Badge>
          ) : null}
          <span className="truncate text-xs text-text-3 tabular-nums">
            {rollup.open} open · {rollup.total} total
          </span>
          <Link
            href={`/projects/${row.id}/members`}
            className="ml-auto hidden text-xs text-text-3 tabular-nums hover:text-text-2 min-[430px]:inline"
          >
            {row.members} {row.members === 1 ? "member" : "members"}
          </Link>
          <Dropdown label={`Actions for ${row.name}`} items={items} side={menuSide} />
        </span>
      </div>
    </li>
  );
}

function ProjectFormModal({
  mode,
  parents,
  allowTopLevel,
  onClose,
  onDone,
}: {
  mode: { kind: "create"; parentId: string } | { kind: "edit"; row: ProjectRow };
  parents: ProjectRow[];
  allowTopLevel: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const editing = mode.kind === "edit" ? mode.row : null;
  const [name, setName] = useState(editing?.name ?? "");
  const [parentId, setParentId] = useState(
    mode.kind === "create" ? mode.parentId : (editing?.parentId ?? ""),
  );
  const [color, setColor] = useState(editing?.color ?? SWATCHES[0].value);
  const [description, setDescription] = useState(editing?.description ?? "");
  const [prdUrl, setPrdUrl] = useState(editing?.prdUrl ?? "");
  const [error, setError] = useState<string | null>(null);

  const parentOptions = [
    ...(allowTopLevel
      ? [{ value: "", label: "No parent — top level" }]
      : [{ value: "", label: "Select a parent project", disabled: true }]),
    ...parents
      .filter((p) => p.id !== editing?.id)
      .map((p) => ({
        value: p.id,
        label: `${"— ".repeat(p.depth)}${p.name} (${p.key})`,
      })),
  ];

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name is required");
      return;
    }
    if (!HEX.test(color)) {
      setError("Pick a colour");
      return;
    }
    if (mode.kind === "create" && !parentId && !allowTopLevel) {
      setError("Pick a parent project");
      return;
    }

    startTransition(async () => {
      if (mode.kind === "create") {
        const result = await createProject({
          name: trimmed,
          parentId: parentId || null,
          color,
          description: description.trim() || undefined,
        });
        if (!result.ok) {
          setError(result.error);
          toast(result.error, { variant: "error" });
          return;
        }
        toast("Project created", {
          variant: "success",
          description: `Ticket key ${result.data.key}`,
        });
        onDone();
        return;
      }

      const result = await updateProject({
        projectId: mode.row.id,
        name: trimmed,
        color,
        description: description.trim() || null,
        prdUrl: prdUrl.trim(),
      });
      if (!result.ok) {
        setError(result.error);
        toast(result.error, { variant: "error" });
        return;
      }
      toast("Project updated", { variant: "success" });
      onDone();
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={mode.kind === "create" ? "New project" : `Edit ${mode.row.name}`}
      description={
        mode.kind === "create"
          ? "It starts with six delivery columns and a ticket key derived from the name."
          : undefined
      }
      size="md"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="project-form" variant="primary" loading={pending}>
            {mode.kind === "create" ? "Create project" : "Save changes"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          autoComplete="off"
          required
        />

        {mode.kind === "create" ? (
          <Select
            label="Parent project"
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
            options={parentOptions}
            hint={
              allowTopLevel
                ? "Leave empty for a top-level project."
                : "Members can only create sub-projects of a project they lead."
            }
          />
        ) : null}

        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-text-2">Colour</legend>
          <div className="flex flex-wrap gap-2">
            {SWATCHES.map((swatch) => (
              <button
                key={swatch.value}
                type="button"
                aria-label={swatch.label}
                aria-pressed={color === swatch.value}
                onClick={() => setColor(swatch.value)}
                className={cn(
                  "size-11 rounded-full border transition-transform sm:size-7",
                  color === swatch.value
                    ? "border-text scale-110"
                    : "border-border hover:border-border-strong",
                )}
                style={{ backgroundColor: swatch.value }}
              />
            ))}
          </div>
        </fieldset>

        <Textarea
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          minRows={2}
          hint="Optional. What this project covers."
        />

        {mode.kind === "edit" ? (
          <Input
            label="PRD URL"
            type="url"
            value={prdUrl}
            onChange={(e) => setPrdUrl(e.target.value)}
            placeholder="https://"
            autoComplete="off"
            hint="Optional. Linked from the board header."
          />
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
