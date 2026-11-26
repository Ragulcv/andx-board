/**
 * Project tree helpers.
 *
 * Projects nest (AndX Global > DeFi Sensei > Tap Trading). Rather than walking
 * parent pointers on every read, each project stores a materialized `path` of
 * ancestor ids ("/rootId/childId/"), so "everything under X" is one indexed
 * prefix match. The cost is that `path` must be maintained on create and move.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma";

/** Deeper than this and the tree view stops being readable. */
export const MAX_DEPTH = 3;

export function buildPath(parentPath: string | null, id: string) {
  return parentPath && parentPath !== "/" ? `${parentPath}${id}/` : `/${id}/`;
}

/** Prisma filter matching a project and all its descendants. */
export function subtreeFilter(path: string): Prisma.ProjectWhereInput {
  return { path: { startsWith: path } };
}

export type ProjectNode = {
  id: string;
  name: string;
  key: string;
  color: string;
  parentId: string | null;
  depth: number;
  archived: boolean;
  children: ProjectNode[];
};

/** Assemble a flat project list into a tree, preserving input order per level. */
export function buildTree<
  T extends { id: string; parentId: string | null; depth: number },
>(rows: T[]): (T & { children: (T & { children: unknown[] })[] })[] {
  type Node = T & { children: Node[] };
  const byId = new Map<string, Node>();
  const roots: Node[] = [];

  for (const row of rows) byId.set(row.id, { ...row, children: [] } as Node);

  for (const row of rows) {
    const node = byId.get(row.id)!;
    const parent = row.parentId ? byId.get(row.parentId) : undefined;
    // A project whose parent is filtered out (no access) surfaces as a root, so
    // members of a child project still see it without seeing the parent.
    if (parent) parent.children.push(node);
    else roots.push(node);
  }

  return roots as (T & { children: (T & { children: unknown[] })[] })[];
}

/**
 * Mint the next ticket key for a project ("AXP-42"). Uses an atomic increment so
 * two concurrent creates cannot collide on the same number.
 */
export async function nextTicketKey(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<string> {
  const project = await tx.project.update({
    where: { id: projectId },
    data: { ticketSeq: { increment: 1 } },
    select: { key: true, ticketSeq: true },
  });
  return `${project.key}-${project.ticketSeq}`;
}

/** Derive a project key like "TAP" from a name, uniquified within the org. */
export async function deriveProjectKey(orgId: string, name: string) {
  const base =
    name
      .replace(/[^a-zA-Z0-9\s]/g, "")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .toUpperCase()
      .slice(0, 4) || "PRJ";

  let candidate = base;
  let n = 1;
  while (await db.project.findFirst({ where: { orgId, key: candidate }, select: { id: true } })) {
    candidate = `${base}${++n}`;
  }
  return candidate;
}

/** The delivery workflow every new project starts with. */
export const DEFAULT_COLUMNS = [
  { name: "To do", category: "TODO" as const, order: 0 },
  { name: "In progress", category: "IN_PROGRESS" as const, order: 1 },
  { name: "In Dev", category: "IN_PROGRESS" as const, order: 2 },
  { name: "Ready for QA", category: "IN_REVIEW" as const, order: 3 },
  { name: "In QA", category: "IN_REVIEW" as const, order: 4 },
  { name: "Ready for UAT", category: "IN_REVIEW" as const, order: 5 },
  { name: "Done", category: "DONE" as const, order: 6 },
];
