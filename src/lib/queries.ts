/**
 * Read layer. Every function here takes a Viewer and scopes to what they may
 * see — callers must not build their own project queries.
 */
import { db } from "@/lib/db";
import {
  type Viewer,
  isOrgAdmin,
  projectScope,
  requireProjectAccess,
} from "@/lib/access";
import { buildTree } from "@/lib/projects";
import { ColumnCategory, Severity, TestStatus } from "@/generated/prisma";

/** Projects the viewer may see, assembled into a tree with progress roll-ups. */
export async function getProjectTree(viewer: Viewer) {
  const where = await projectScope(viewer);

  const projects = await db.project.findMany({
    where: { ...where, archived: false },
    orderBy: [{ depth: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      key: true,
      color: true,
      parentId: true,
      depth: true,
      path: true,
      archived: true,
      _count: { select: { tickets: true } },
    },
  });

  const ids = projects.map((p) => p.id);

  // Open vs done counts in one grouped query rather than N per project.
  const grouped = await db.ticket.groupBy({
    by: ["projectId"],
    where: { projectId: { in: ids }, closedAt: null },
    _count: { _all: true },
  });
  const openByProject = new Map(grouped.map((g) => [g.projectId, g._count._all]));

  const overdue = await db.ticket.groupBy({
    by: ["projectId"],
    where: { projectId: { in: ids }, closedAt: null, dueDate: { lt: new Date() } },
    _count: { _all: true },
  });
  const overdueByProject = new Map(overdue.map((g) => [g.projectId, g._count._all]));

  const rows = projects.map((p) => ({
    id: p.id,
    name: p.name,
    key: p.key,
    color: p.color,
    parentId: p.parentId,
    depth: p.depth,
    path: p.path,
    archived: p.archived,
    total: p._count.tickets,
    open: openByProject.get(p.id) ?? 0,
    overdue: overdueByProject.get(p.id) ?? 0,
  }));

  const tree = buildTree(rows);

  // Roll child totals up into parents so a collapsed node still shows real
  // numbers for everything beneath it.
  type Node = (typeof tree)[number] & {
    rollup: { total: number; open: number; overdue: number };
  };
  function roll(node: Node): { total: number; open: number; overdue: number } {
    const acc = { total: node.total, open: node.open, overdue: node.overdue };
    for (const child of node.children as unknown as Node[]) {
      const sub = roll(child);
      acc.total += sub.total;
      acc.open += sub.open;
      acc.overdue += sub.overdue;
    }
    node.rollup = acc;
    return acc;
  }
  for (const root of tree as unknown as Node[]) roll(root);

  return tree as unknown as Node[];
}

/** Flat list of visible projects, for pickers and filters. */
export async function getVisibleProjects(viewer: Viewer) {
  const where = await projectScope(viewer);
  return db.project.findMany({
    where: { ...where, archived: false },
    orderBy: [{ depth: "asc" }, { name: "asc" }],
    select: { id: true, name: true, key: true, color: true, depth: true, parentId: true },
  });
}

export type BoardTicket = Awaited<ReturnType<typeof getBoard>>["tickets"][number];

/** Everything the board view needs for one project, in a handful of queries. */
export async function getBoard(projectId: string, viewer: Viewer) {
  const { access } = await requireProjectAccess(projectId, viewer);

  const [project, columns, tickets, labels, members, sprints] = await Promise.all([
    db.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        id: true,
        name: true,
        key: true,
        color: true,
        description: true,
        prdUrl: true,
        parentId: true,
        depth: true,
      },
    }),
    db.column.findMany({
      where: { projectId },
      orderBy: { order: "asc" },
      select: { id: true, name: true, category: true, order: true },
    }),
    db.ticket.findMany({
      where: { projectId },
      orderBy: [{ order: "asc" }, { createdAt: "desc" }],
      // Boards are bounded by design; beyond this the list view is the right tool.
      take: 500,
      select: {
        id: true,
        key: true,
        title: true,
        type: true,
        priority: true,
        severity: true,
        size: true,
        columnId: true,
        order: true,
        dueDate: true,
        closedAt: true,
        lastActivityAt: true,
        assignee: { select: { id: true, name: true, email: true, avatarUrl: true } },
        labels: { select: { id: true, name: true, color: true } },
        _count: { select: { comments: true, subtasks: true, pullRequests: true } },
      },
    }),
    db.label.findMany({
      where: { projectId },
      orderBy: { name: "asc" },
      select: { id: true, name: true, color: true },
    }),
    db.projectMember.findMany({
      where: { projectId },
      select: {
        role: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
    db.sprint.findMany({
      where: { projectId, status: { not: "COMPLETED" } },
      orderBy: { startDate: "desc" },
      select: { id: true, name: true, status: true, startDate: true, endDate: true },
    }),
  ]);

  return { project, columns, tickets, labels, members, sprints, access };
}

/** A single ticket with everything the detail view shows. */
export async function getTicket(ticketId: string, viewer: Viewer) {
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, project: { orgId: viewer.orgId } },
    include: {
      project: { select: { id: true, name: true, key: true, color: true } },
      assignee: { select: { id: true, name: true, email: true, avatarUrl: true } },
      reporter: { select: { id: true, name: true, email: true, avatarUrl: true } },
      labels: { select: { id: true, name: true, color: true } },
      sprint: { select: { id: true, name: true } },
      pullRequests: true,
      comments: {
        orderBy: { createdAt: "asc" },
        // Bounded like every other list. A thread past this length is a meeting,
        // and the detail view would be unusable long before it.
        take: 200,
        include: { author: { select: { id: true, name: true, email: true, avatarUrl: true } } },
      },
      subtasks: {
        take: 100,
        select: { id: true, key: true, title: true, closedAt: true },
      },
    },
  });
  if (!ticket) return null;

  // Confirms read access and throws if the viewer is not entitled to it.
  await requireProjectAccess(ticket.projectId, viewer);
  return ticket;
}

/** Tickets assigned to the viewer across every project they can see. */
export async function getMyWork(viewer: Viewer) {
  const where = await projectScope(viewer);
  return db.ticket.findMany({
    where: { assigneeId: viewer.id, closedAt: null, project: where },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { priority: "asc" }],
    take: 200,
    select: {
      id: true,
      key: true,
      title: true,
      type: true,
      priority: true,
      dueDate: true,
      project: { select: { id: true, name: true, color: true } },
      column: { select: { name: true, category: true } },
    },
  });
}

/**
 * Build-quality score for a project: the headline QA number.
 *
 * Two halves, each 0-100, averaged:
 *   - Test health: pass rate from the latest completed run, weighted so a failing
 *     BLOCKER costs far more than a failing TRIVIAL.
 *   - Bug load: penalty for open bugs, weighted the same way.
 *
 * Weighting by severity is the whole point — an unweighted pass rate treats a
 * crash and a typo identically.
 */
const SEVERITY_WEIGHT: Record<Severity, number> = {
  BLOCKER: 16,
  CRITICAL: 8,
  MAJOR: 4,
  MINOR: 2,
  TRIVIAL: 1,
};

export async function getBuildQuality(projectId: string, viewer: Viewer) {
  await requireProjectAccess(projectId, viewer);

  const latestRun = await db.testRun.findFirst({
    where: { projectId },
    // Ordered by when the run STARTED, not when it completed. Postgres sorts
    // NULLs first on DESC, so ordering by completedAt let any unfinished run
    // outrank every finished one and pin the score indefinitely — the board
    // would stop reflecting new results the moment someone abandoned a run.
    orderBy: [{ startedAt: "desc" }],
    select: {
      id: true,
      name: true,
      buildLabel: true,
      status: true,
      startedAt: true,
      completedAt: true,
      results: {
        select: { status: true, testCase: { select: { severity: true } } },
      },
    },
  });

  let testScore: number | null = null;
  const tally = { pass: 0, fail: 0, blocked: 0, skipped: 0, untested: 0 };

  if (latestRun && latestRun.results.length > 0) {
    let earned = 0;
    let possible = 0;
    for (const r of latestRun.results) {
      const w = SEVERITY_WEIGHT[r.testCase.severity];
      switch (r.status) {
        case TestStatus.PASS:
          tally.pass++;
          earned += w;
          possible += w;
          break;
        case TestStatus.FAIL:
          tally.fail++;
          possible += w;
          break;
        case TestStatus.BLOCKED:
          tally.blocked++;
          possible += w;
          break;
        case TestStatus.SKIPPED:
          tally.skipped++;
          break;
        case TestStatus.UNTESTED:
          tally.untested++;
          break;
      }
    }
    testScore = possible > 0 ? Math.round((earned / possible) * 100) : null;
  }

  // Counted per severity rather than listed: the score only needs how many of
  // each, and a project with thousands of open bugs must not pull every row into
  // memory to be told its score is zero.
  const bugsBySeverity = await db.ticket.groupBy({
    by: ["severity"],
    where: { projectId, type: "BUG", closedAt: null },
    _count: { _all: true },
  });

  // Each weighted bug point costs 2 score points, floored at zero. A single open
  // blocker (weight 16) therefore costs 32 — deliberately punishing.
  const bugWeight = bugsBySeverity.reduce(
    (sum, row) =>
      sum +
      (row.severity ? SEVERITY_WEIGHT[row.severity] : SEVERITY_WEIGHT.MINOR) *
        row._count._all,
    0,
  );
  const bugScore = Math.max(0, 100 - bugWeight * 2);

  const openBugCount = bugsBySeverity.reduce((sum, row) => sum + row._count._all, 0);
  const blockers =
    bugsBySeverity.find((row) => row.severity === Severity.BLOCKER)?._count._all ?? 0;

  const score =
    testScore === null ? bugScore : Math.round((testScore + bugScore) / 2);

  return {
    score,
    testScore,
    bugScore,
    tally,
    openBugCount,
    blockers,
    latestRun: latestRun
      ? {
          id: latestRun.id,
          name: latestRun.name,
          buildLabel: latestRun.buildLabel,
          status: latestRun.status,
          completedAt: latestRun.completedAt,
        }
      : null,
  };
}

/** Counts for the header stat row on a project. */
export async function getProjectStats(projectId: string, viewer: Viewer) {
  await requireProjectAccess(projectId, viewer);

  const [byCategory, overdue, total] = await Promise.all([
    db.ticket.groupBy({
      by: ["columnId"],
      where: { projectId },
      _count: { _all: true },
    }),
    db.ticket.count({
      where: { projectId, closedAt: null, dueDate: { lt: new Date() } },
    }),
    db.ticket.count({ where: { projectId } }),
  ]);

  const columns = await db.column.findMany({
    where: { projectId },
    select: { id: true, category: true },
  });
  const categoryById = new Map(columns.map((c) => [c.id, c.category]));

  let done = 0;
  let inProgress = 0;
  for (const row of byCategory) {
    const category = categoryById.get(row.columnId);
    if (category === ColumnCategory.DONE) done += row._count._all;
    if (category === ColumnCategory.IN_PROGRESS) inProgress += row._count._all;
  }

  return {
    total,
    done,
    inProgress,
    overdue,
    percentDone: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

/** Recent activity feed, scoped to visible projects. */
export async function getActivityFeed(viewer: Viewer, limit = 30) {
  const ids = isOrgAdmin(viewer.orgRole)
    ? null
    : (await projectScope(viewer)).id;

  return db.activity.findMany({
    where: {
      orgId: viewer.orgId,
      ...(ids ? { projectId: ids as { in: string[] } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      verb: true,
      meta: true,
      createdAt: true,
      actor: { select: { id: true, name: true, email: true, avatarUrl: true } },
      project: { select: { id: true, name: true, color: true } },
      ticket: { select: { id: true, key: true, title: true } },
    },
  });
}
