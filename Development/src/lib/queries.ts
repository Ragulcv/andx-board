/**
 * Read layer. Every function here takes a Viewer and scopes to what they may
 * see — callers must not build their own project queries.
 */
import { db } from "@/lib/db";
import {
  type Viewer,
  canWrite,
  isOrgAdmin,
  projectScope,
  requireProjectAccess,
} from "@/lib/access";
import { buildTree } from "@/lib/projects";
import { isPastDueDate, startOfLocalDay } from "@/lib/dates";
import {
  ColumnCategory,
  ProjectRole,
  Severity,
  TestRunStatus,
  TestStatus,
} from "@/generated/prisma";

const DAY_MS = 24 * 60 * 60 * 1_000;
export const STALE_AFTER_DAYS = 7;
export const DUE_SOON_DAYS = 3;

/** Projects the viewer may see, assembled into a tree with progress roll-ups. */
export async function getProjectTree(viewer: Viewer) {
  const where = await projectScope(viewer);

  const projectWhere = { ...where, archived: false };
  const [projects, grouped, overdue] = await Promise.all([
    db.project.findMany({
      where: projectWhere,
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
    }),
    // Scope through Project so these aggregates no longer have to wait for the
    // project list to return just to receive its ids.
    db.ticket.groupBy({
      by: ["projectId"],
      where: { project: projectWhere, closedAt: null },
      _count: { _all: true },
    }),
    db.ticket.groupBy({
      by: ["projectId"],
      where: {
        project: projectWhere,
        closedAt: null,
        dueDate: { lt: startOfLocalDay() },
      },
      _count: { _all: true },
    }),
  ]);
  const openByProject = new Map(grouped.map((g) => [g.projectId, g._count._all]));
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

/**
 * The organisation operating map: leadership plus the project hierarchy and
 * the people assigned at each node. Members see leadership and teammates from
 * projects they can already access; admins see the whole organisation.
 */
export async function getOrganizationMap(viewer: Viewer) {
  const where = await projectScope(viewer);
  const projects = await db.project.findMany({
    where: { ...where, archived: false },
    orderBy: [{ depth: "asc" }, { name: "asc" }],
    take: 500,
    select: {
      id: true,
      name: true,
      key: true,
      color: true,
      description: true,
      parentId: true,
      depth: true,
      members: {
        orderBy: [{ role: "asc" }, { addedAt: "asc" }],
        select: {
          id: true,
          role: true,
          user: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
        },
      },
    },
  });

  const teammateIds = [
    ...new Set(projects.flatMap((project) => project.members.map((member) => member.user.id))),
  ];
  const memberships = await db.membership.findMany({
    where: {
      orgId: viewer.orgId,
      ...(isOrgAdmin(viewer.orgRole)
        ? {}
        : {
            OR: [
              { role: { in: ["OWNER" as const, "ADMIN" as const] } },
              { userId: { in: teammateIds } },
            ],
          }),
    },
    orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
    take: 500,
    select: {
      id: true,
      role: true,
      user: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  });

  const assignedIds = new Set(teammateIds);
  const leadership = memberships.filter(
    (membership) => membership.role === "OWNER" || membership.role === "ADMIN",
  );
  const unassigned = memberships.filter(
    (membership) => !assignedIds.has(membership.user.id) && membership.role === "MEMBER",
  );

  return {
    orgName: viewer.orgName,
    projects: buildTree(projects),
    leadership,
    unassigned,
    peopleInView: memberships.length,
    projectCount: projects.length,
    assignmentCount: projects.reduce((sum, project) => sum + project.members.length, 0),
  };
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
      where: { projectId, status: { in: ["PLANNED", "ACTIVE"] } },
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
      project: {
        select: {
          id: true,
          name: true,
          key: true,
          color: true,
          columns: {
            orderBy: { order: "asc" },
            select: { id: true, name: true, category: true },
          },
        },
      },
      column: { select: { id: true, name: true, category: true } },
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
  const { access } = await requireProjectAccess(ticket.projectId, viewer);
  return { ...ticket, canWrite: canWrite(access) };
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
 * The delivery pulse: active/planned sprints plus the small set of open work
 * that needs a human decision. It is deliberately a triage view, not another
 * board — healthy tickets stay on their project board and out of this list.
 */
export async function getDeliveryPulse(viewer: Viewer) {
  const scope = await projectScope(viewer);
  const now = new Date();
  const overdueBefore = startOfLocalDay(now);
  const staleBefore = new Date(now.getTime() - STALE_AFTER_DAYS * DAY_MS);
  const dueSoonAt = new Date(now.getTime() + DUE_SOON_DAYS * DAY_MS);
  const projectWhere = { ...scope, archived: false };

  const unassignedFocus = {
    assigneeId: null,
    OR: [
      { sprint: { status: "ACTIVE" as const } },
      {
        column: {
          category: {
            in: [
              ColumnCategory.IN_PROGRESS,
              ColumnCategory.BLOCKED,
              ColumnCategory.IN_REVIEW,
            ],
          },
        },
      },
    ],
  };
  const attentionOr = [
    { dueDate: { lt: overdueBefore } },
    { dueDate: { gte: overdueBefore, lte: dueSoonAt } },
    { lastActivityAt: { lt: staleBefore } },
    { column: { category: ColumnCategory.BLOCKED } },
    unassignedFocus,
  ];
  const sprintSelect = {
    id: true,
    name: true,
    goal: true,
    review: true,
    completedAt: true,
    completedTotal: true,
    completedDone: true,
    completedOverdue: true,
    completedUnassigned: true,
    completedBlocked: true,
    status: true,
    startDate: true,
    endDate: true,
    project: { select: { id: true, name: true, key: true, color: true } },
    tickets: {
      take: 500,
      select: {
        closedAt: true,
        dueDate: true,
        assigneeId: true,
        column: { select: { category: true } },
      },
    },
  } as const;

  const [projects, sprints, completedSprints, attention, counts] = await Promise.all([
    db.project.findMany({
      where: projectWhere,
      orderBy: [{ depth: "asc" }, { name: "asc" }],
      take: 500,
      select: { id: true, name: true, key: true, color: true, depth: true },
    }),
    db.sprint.findMany({
      where: { project: projectWhere, status: { in: ["PLANNED", "ACTIVE"] } },
      orderBy: [{ endDate: "asc" }, { startDate: "asc" }],
      take: 200,
      select: sprintSelect,
    }),
    db.sprint.findMany({
      where: { project: projectWhere, status: "COMPLETED" },
      orderBy: [{ completedAt: "desc" }, { endDate: "desc" }],
      take: 12,
      select: sprintSelect,
    }),
    db.ticket.findMany({
      where: { project: projectWhere, closedAt: null, OR: attentionOr },
      orderBy: [
        { dueDate: { sort: "asc", nulls: "last" } },
        { lastActivityAt: "asc" },
      ],
      take: 200,
      select: {
        id: true,
        key: true,
        title: true,
        priority: true,
        severity: true,
        dueDate: true,
        lastActivityAt: true,
        assigneeId: true,
        project: { select: { id: true, name: true, key: true, color: true } },
        column: { select: { name: true, category: true } },
        sprint: { select: { id: true, name: true, status: true } },
        assignee: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
    Promise.all([
      db.sprint.count({ where: { project: projectWhere, status: "ACTIVE" } }),
      db.ticket.count({
        where: { project: projectWhere, closedAt: null, dueDate: { lt: overdueBefore } },
      }),
      db.ticket.count({
        where: { project: projectWhere, closedAt: null, lastActivityAt: { lt: staleBefore } },
      }),
      db.ticket.count({
        where: { project: projectWhere, closedAt: null, OR: attentionOr },
      }),
    ]),
  ]);

  const admin = isOrgAdmin(viewer.orgRole);
  const leadRows = admin
    ? []
    : await db.projectMember.findMany({
        where: {
          userId: viewer.id,
          projectId: { in: projects.map((project) => project.id) },
          role: ProjectRole.LEAD,
        },
        select: { projectId: true },
      });
  const leadOf = new Set(leadRows.map((row) => row.projectId));
  const canManage = (projectId: string) => admin || leadOf.has(projectId);

  const sprintRows = [...sprints, ...completedSprints]
    .map((sprint) => {
      const liveTotal = sprint.tickets.length;
      const liveDone = sprint.tickets.filter((ticket) => ticket.closedAt !== null).length;
      const liveOverdue = sprint.tickets.filter(
        (ticket) => ticket.closedAt === null && ticket.dueDate && isPastDueDate(ticket.dueDate, now),
      ).length;
      const liveUnassigned = sprint.tickets.filter(
        (ticket) => ticket.closedAt === null && ticket.assigneeId === null,
      ).length;
      const liveBlocked = sprint.tickets.filter(
        (ticket) => ticket.closedAt === null && ticket.column.category === ColumnCategory.BLOCKED,
      ).length;
      const historical = sprint.status === "COMPLETED";
      const total = historical ? (sprint.completedTotal ?? liveTotal) : liveTotal;
      const done = historical ? (sprint.completedDone ?? liveDone) : liveDone;
      const overdue = historical ? (sprint.completedOverdue ?? liveOverdue) : liveOverdue;
      const unassigned = historical ? (sprint.completedUnassigned ?? liveUnassigned) : liveUnassigned;
      const blocked = historical ? (sprint.completedBlocked ?? liveBlocked) : liveBlocked;

      return {
        id: sprint.id,
        name: sprint.name,
        goal: sprint.goal,
        review: sprint.review,
        status: sprint.status,
        startDate: sprint.startDate,
        endDate: sprint.endDate,
        project: sprint.project,
        total,
        done,
        overdue,
        unassigned,
        blocked,
        percentDone: total > 0 ? Math.round((done / total) * 100) : 0,
        daysLeft: Math.ceil((sprint.endDate.getTime() - now.getTime()) / DAY_MS),
        canManage: canManage(sprint.project.id),
      };
    })
    .sort((a, b) => {
      const rank = { ACTIVE: 0, PLANNED: 1, COMPLETED: 2, CANCELLED: 3 } as const;
      if (a.status !== b.status) return rank[a.status] - rank[b.status];
      if (a.status === "COMPLETED") return b.endDate.getTime() - a.endDate.getTime();
      return a.endDate.getTime() - b.endDate.getTime();
    });

  const attentionRows = attention
    .map((ticket) => {
      const staleDays = Math.max(
        0,
        Math.floor((now.getTime() - ticket.lastActivityAt.getTime()) / DAY_MS),
      );
      const reasons: Array<"OVERDUE" | "DUE_SOON" | "STALE" | "BLOCKED" | "UNASSIGNED"> = [];
      if (ticket.dueDate && isPastDueDate(ticket.dueDate, now)) reasons.push("OVERDUE");
      else if (ticket.dueDate && ticket.dueDate <= dueSoonAt) reasons.push("DUE_SOON");
      if (ticket.lastActivityAt < staleBefore) reasons.push("STALE");
      if (ticket.column.category === ColumnCategory.BLOCKED) reasons.push("BLOCKED");
      if (
        ticket.assigneeId === null &&
        (ticket.sprint?.status === "ACTIVE" ||
          ([
            ColumnCategory.IN_PROGRESS,
            ColumnCategory.BLOCKED,
            ColumnCategory.IN_REVIEW,
          ] as ColumnCategory[]).includes(ticket.column.category))
      ) {
        reasons.push("UNASSIGNED");
      }

      const urgency =
        (reasons.includes("BLOCKED") ? 50 : 0) +
        (reasons.includes("OVERDUE") ? 40 : 0) +
        (reasons.includes("UNASSIGNED") ? 20 : 0) +
        (reasons.includes("STALE") ? 10 + staleDays : 0) +
        (reasons.includes("DUE_SOON") ? 5 : 0);

      return { ...ticket, staleDays, reasons, urgency };
    })
    .sort((a, b) => b.urgency - a.urgency || a.key.localeCompare(b.key));

  return {
    generatedAt: now,
    stats: {
      activeSprints: counts[0],
      overdue: counts[1],
      stale: counts[2],
      needsAttention: counts[3],
    },
    sprints: sprintRows,
    attention: attentionRows,
    manageableProjects: projects
      .filter((project) => canManage(project.id))
      .map((project) => ({ ...project, canManage: true as const })),
  };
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

type QualityRun = {
  id: string;
  name: string;
  buildLabel: string | null;
  status: TestRunStatus;
  completedAt: Date | null;
  results: { status: TestStatus; testCase: { severity: Severity } }[];
};

type BugSeverityCount = {
  severity: Severity | null;
  _count: { _all: number };
};

function buildQualityResult(
  latestRun: QualityRun | null,
  bugsBySeverity: BugSeverityCount[],
) {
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

const qualityRunSelect = {
  id: true,
  name: true,
  buildLabel: true,
  status: true,
  startedAt: true,
  completedAt: true,
  results: {
    select: { status: true, testCase: { select: { severity: true } } },
  },
} as const;

export async function getBuildQuality(projectId: string, viewer: Viewer) {
  await requireProjectAccess(projectId, viewer);

  // These reads are independent. Keeping them concurrent matters when the
  // database has to wake from idle or a request lands outside its home region.
  const [latestRun, bugsBySeverity] = await Promise.all([
    db.testRun.findFirst({
      where: { projectId, status: "COMPLETED" },
      orderBy: [{ completedAt: "desc" }, { startedAt: "desc" }],
      select: qualityRunSelect,
    }),
    db.ticket.groupBy({
      by: ["severity"],
      where: { projectId, type: "BUG", closedAt: null },
      _count: { _all: true },
    }),
  ]);

  return buildQualityResult(latestRun, bugsBySeverity);
}

/**
 * QA index data in four bounded queries regardless of project count. The old
 * implementation called getBuildQuality once per project, multiplying access,
 * run and bug queries as the organisation grew.
 */
export async function getBuildQualityOverview(viewer: Viewer) {
  const projects = await getVisibleProjects(viewer);
  const projectIds = projects.map((project) => project.id);
  if (projectIds.length === 0) return [];

  const [caseCounts, latestRuns, bugCounts] = await Promise.all([
    db.testCase.groupBy({
      by: ["projectId"],
      where: { projectId: { in: projectIds }, archived: false },
      _count: { _all: true },
    }),
    db.testRun.findMany({
      where: { projectId: { in: projectIds }, status: "COMPLETED" },
      orderBy: [
        { projectId: "asc" },
        { completedAt: "desc" },
        { startedAt: "desc" },
      ],
      distinct: ["projectId"],
      select: { projectId: true, ...qualityRunSelect },
    }),
    db.ticket.groupBy({
      by: ["projectId", "severity"],
      where: { projectId: { in: projectIds }, type: "BUG", closedAt: null },
      _count: { _all: true },
    }),
  ]);

  const casesByProject = new Map(
    caseCounts.map((row) => [row.projectId, row._count._all]),
  );
  const runByProject = new Map(
    latestRuns.map(({ projectId, ...run }) => [projectId, run]),
  );
  const bugsByProject = new Map<string, BugSeverityCount[]>();
  for (const row of bugCounts) {
    const rows = bugsByProject.get(row.projectId) ?? [];
    rows.push({ severity: row.severity, _count: row._count });
    bugsByProject.set(row.projectId, rows);
  }

  return projects.map((project) => ({
    project,
    caseCount: casesByProject.get(project.id) ?? 0,
    quality: buildQualityResult(
      runByProject.get(project.id) ?? null,
      bugsByProject.get(project.id) ?? [],
    ),
  }));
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
      where: { projectId, closedAt: null, dueDate: { lt: startOfLocalDay() } },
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
