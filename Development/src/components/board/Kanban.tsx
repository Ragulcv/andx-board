"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/cn";
import { LockIcon, PlusIcon } from "./icons";
import { TicketCard } from "./TicketCard";
import type { BoardColumn, BoardTicket, TicketMove } from "./types";

/**
 * Orders are integers (the schema and the move action both insist on it), so a
 * true fractional index is out. Spacing new rows a thousand apart gives us the
 * same benefit: an insert almost always finds a free integer between its two
 * neighbours, and only that one card needs writing. Renumbering is the rare
 * fallback for when a gap has been used up.
 */
const ORDER_STEP = 1000;

/**
 * dnd-kit derives its `aria-describedby` id from a module-level counter when the
 * context has no id of its own. The counter lives for the life of the Node
 * process but resets on every page load in the browser, so the server and the
 * client disagree on the number and React reports a hydration mismatch on every
 * single board render. A fixed id sidesteps the counter entirely.
 */
const DND_CONTEXT_ID = "board-kanban";

/**
 * Columns stretch to the full height of the board, which makes their corners a
 * poor proxy for where the pointer is: `closestCorners` alone hands a drop in a
 * column's empty lower half to whichever card happens to sit nearest in the
 * column beside it. What the pointer is actually over is the honest answer;
 * corners only decide once the pointer has left every droppable.
 */
const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

type Grouped = Map<string, BoardTicket[]>;

function groupByColumn(tickets: readonly BoardTicket[], columns: readonly BoardColumn[]): Grouped {
  const grouped: Grouped = new Map(columns.map((c) => [c.id, []]));
  for (const ticket of tickets) {
    const list = grouped.get(ticket.columnId);
    // A ticket in an unknown column would otherwise vanish without a trace.
    if (list) list.push(ticket);
  }
  for (const list of grouped.values()) list.sort((a, b) => a.order - b.order);
  return grouped;
}

/**
 * Pick an order for the card now sitting at `index`, preferring a value between
 * its neighbours. Returns null when the neighbours are adjacent integers and the
 * column has to be renumbered.
 */
function orderBetween(list: readonly BoardTicket[], index: number): number | null {
  const before = index > 0 ? list[index - 1].order : null;
  const after = index < list.length - 1 ? list[index + 1].order : null;

  if (before === null && after === null) return 0;
  if (before === null) return after! - ORDER_STEP;
  if (after === null) return before + ORDER_STEP;
  if (after - before >= 2) return Math.floor((before + after) / 2);
  return null;
}

/**
 * Turn a reordered column into the smallest set of writes that expresses it.
 * Mutates nothing: returns the ticket records to apply plus the moves to send.
 */
function reindexColumn(
  list: readonly BoardTicket[],
  columnId: string,
  movedIndex: number,
): { tickets: BoardTicket[]; moves: TicketMove[] } {
  const preferred = orderBetween(list, movedIndex);

  if (preferred !== null) {
    const tickets = list.map((t, i) =>
      i === movedIndex ? { ...t, columnId, order: preferred } : t,
    );
    const moved = tickets[movedIndex];
    return {
      tickets,
      moves: [{ ticketId: moved.id, columnId, order: preferred }],
    };
  }

  // No room left between neighbours: respace the whole column and send only the
  // rows whose stored position actually changed.
  const tickets: BoardTicket[] = [];
  const moves: TicketMove[] = [];
  list.forEach((t, i) => {
    const order = i * ORDER_STEP;
    tickets.push({ ...t, columnId, order });
    if (t.order !== order || t.columnId !== columnId) {
      moves.push({ ticketId: t.id, columnId, order });
    }
  });
  return { tickets, moves };
}

function SortableCard({
  ticket,
  onOpen,
}: {
  ticket: BoardTicket;
  onOpen: (ticket: BoardTicket) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ticket.id,
  });

  return (
    // One control, not two. Pointer drags the card; Enter and Space open it,
    // which is why no KeyboardSensor is registered — it would claim those keys,
    // and the dialog's column select already gives keyboards a way to move work.
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-label={`${ticket.key || "Ticket"}: ${ticket.title}`}
      onClick={() => onOpen(ticket)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onOpen(ticket);
      }}
      className={cn(
        "cursor-grab rounded-lg border border-border bg-surface p-2.5 shadow-sm transition-colors",
        "hover:border-border-strong active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
    >
      <TicketCard ticket={ticket} pending={ticket.id.startsWith("tmp-")} />
    </div>
  );
}

function StaticCard({
  ticket,
  onOpen,
}: {
  ticket: BoardTicket;
  onOpen: (ticket: BoardTicket) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(ticket)}
      aria-label={`Open ${ticket.key || "ticket"}: ${ticket.title}`}
      className="block w-full rounded-lg border border-border bg-surface p-2.5 text-left shadow-sm transition-colors hover:border-border-strong"
    >
      <TicketCard ticket={ticket} pending={ticket.id.startsWith("tmp-")} />
    </button>
  );
}

function QuickAdd({ columnId, onAdd }: { columnId: string; onAdd: (columnId: string, title: string) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-text-3 transition-colors hover:bg-surface hover:text-text-2"
      >
        <PlusIcon size={13} />
        Add
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const value = title.trim();
        if (!value) return;
        setTitle("");
        onAdd(columnId, value);
        // Stay open: adding one card usually means adding three.
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          if (!title.trim()) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setTitle("");
            setOpen(false);
          }
        }}
        placeholder="Ticket title, then Enter"
        aria-label="New ticket title"
        className="w-full rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-text outline-none placeholder:text-text-3 focus:border-accent"
      />
    </form>
  );
}

function ColumnShell({
  column,
  count,
  droppableId,
  droppableDisabled,
  children,
}: {
  column: BoardColumn;
  count: number;
  droppableId: string;
  droppableDisabled: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: droppableId, disabled: droppableDisabled });

  return (
    <section className="flex w-[calc(100vw-2rem)] max-w-[20rem] shrink-0 snap-start flex-col sm:w-[17.5rem]" aria-label={column.name}>
      <div className="mb-2 flex items-center gap-2 px-1">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-text-2">{column.name}</h3>
        <span className="rounded-full bg-surface-2 px-1.5 text-[11px] font-medium tabular-nums text-text-3">
          {count}
        </span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-24 flex-1 flex-col gap-2 rounded-xl border p-2 transition-colors",
          isOver ? "border-accent bg-accent-soft" : "border-border bg-surface-2",
        )}
      >
        {children}
      </div>
    </section>
  );
}

export interface KanbanProps {
  columns: readonly BoardColumn[];
  tickets: readonly BoardTicket[];
  canWrite: boolean;
  /** Filters break neighbour maths, so dragging is switched off while any is on. */
  filtered: boolean;
  onOpen: (ticket: BoardTicket) => void;
  onReorder: (tickets: BoardTicket[], moves: TicketMove[]) => void;
  onQuickAdd: (columnId: string, title: string) => void;
  /** Full unfiltered list; reorder results must be expressed against it. */
  allTickets: readonly BoardTicket[];
}

export function Kanban({
  columns,
  tickets,
  canWrite,
  filtered,
  onOpen,
  onReorder,
  onQuickAdd,
  allTickets,
}: KanbanProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const grouped = useMemo(() => groupByColumn(tickets, columns), [tickets, columns]);

  // A short distance threshold keeps a plain click from being read as a drag.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const dragging = canWrite && !filtered;

  function findColumnOf(id: string): string | null {
    if (grouped.has(id)) return id;
    for (const [columnId, list] of grouped) {
      if (list.some((t) => t.id === id)) return columnId;
    }
    return null;
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;

    const activeTicketId = String(active.id);
    const overId = String(over.id);
    const from = findColumnOf(activeTicketId);
    const to = findColumnOf(overId);
    if (!from || !to) return;

    const source = [...(grouped.get(from) ?? [])];
    const fromIndex = source.findIndex((t) => t.id === activeTicketId);
    if (fromIndex < 0) return;

    let target: BoardTicket[];
    let insertAt: number;

    if (from === to) {
      // Indices are read off the untouched column, which is the same list
      // dnd-kit's live preview reorders. Pulling the card out first and then
      // looking up the card it was dropped on shifts every index below it by
      // one, so a downward drag used to land the card one slot short of where
      // the drop indicator promised — and a one-place move did nothing at all.
      const overIndex =
        overId === to ? source.length - 1 : source.findIndex((t) => t.id === overId);
      if (overIndex < 0 || overIndex === fromIndex) return;
      target = arrayMove(source, fromIndex, overIndex);
      insertAt = overIndex;
    } else {
      const [moved] = source.splice(fromIndex, 1);
      target = [...(grouped.get(to) ?? [])];
      const overIndex = overId === to ? -1 : target.findIndex((t) => t.id === overId);
      insertAt = overIndex < 0 ? target.length : overIndex;
      target.splice(insertAt, 0, moved);
    }

    const { tickets: nextTarget, moves } = reindexColumn(target, to, insertAt);
    if (moves.length === 0) return;

    // Leaving a column never renumbers it: the survivors keep their orders and
    // the gaps they leave behind are harmless.
    const byId = new Map(nextTarget.map((t) => [t.id, t]));
    const next = allTickets.map((t) => byId.get(t.id) ?? t);

    onReorder(next, moves);
  }

  const activeTicket = activeId
    ? (tickets.find((t) => t.id === activeId) ?? null)
    : null;

  const columnsMarkup = columns.map((column) => {
    const list = grouped.get(column.id) ?? [];
    return (
      <ColumnShell
        key={column.id}
        column={column}
        count={list.length}
        droppableId={column.id}
        droppableDisabled={!dragging}
      >
        {dragging ? (
          <SortableContext items={list.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            {list.map((ticket) => (
              <SortableCard key={ticket.id} ticket={ticket} onOpen={onOpen} />
            ))}
          </SortableContext>
        ) : (
          list.map((ticket) => <StaticCard key={ticket.id} ticket={ticket} onOpen={onOpen} />)
        )}

        {list.length === 0 ? (
          <p className="px-1 py-2 text-xs text-text-3">Nothing here</p>
        ) : null}

        {/* Quick-add is off under a filter too: a new card would land outside
            the current filter and read as a failed create. */}
        {canWrite && !filtered ? <QuickAdd columnId={column.id} onAdd={onQuickAdd} /> : null}
      </ColumnShell>
    );
  });

  if (!dragging) {
    return (
      <div>
        {canWrite && filtered ? (
          <p className="mb-2 inline-flex items-center gap-1.5 text-xs text-text-3">
            <LockIcon />
            Dragging and quick-add are off while a filter is on — a filtered column cannot tell
            you what a card&apos;s real neighbours are. Clear the filter, or use the ticket
            dialog to change a column.
          </p>
        ) : null}
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4 sm:snap-none">{columnsMarkup}</div>
      </div>
    );
  }

  return (
    <DndContext
      id={DND_CONTEXT_ID}
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={(e: DragStartEvent) => setActiveId(String(e.active.id))}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={handleDragEnd}
    >
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4 sm:snap-none">{columnsMarkup}</div>
      <DragOverlay dropAnimation={null}>
        {activeTicket ? (
          <div className="w-[16.5rem] rotate-1 rounded-lg border border-accent bg-surface p-2.5 shadow-lg">
            <TicketCard ticket={activeTicket} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

export default Kanban;
