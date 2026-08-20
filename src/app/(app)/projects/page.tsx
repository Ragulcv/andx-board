import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { startOfLocalDay } from "@/lib/dates";
import { getViewer, isOrgAdmin, projectScope } from "@/lib/access";
import { MAX_DEPTH } from "@/lib/projects";
import { ProjectRole } from "@/generated/prisma";
import { ProjectsScreen, type ProjectRow } from "./projects-screen";

export const metadata: Metadata = { title: "Projects — AndX Board" };

export default async function ProjectsPage() {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?callbackUrl=${encodeURIComponent("/projects")}`);

  const where = await projectScope(viewer);

  // Archived rows are wanted here — this page owns the archive section — which is
  // the one thing getProjectTree deliberately filters out, so the read is local.
  const projects = await db.project.findMany({
    where,
    orderBy: [{ depth: "asc" }, { name: "asc" }],
    // Bounded like every other list. A tree this big stopped being a tree.
    take: 500,
    select: {
      id: true,
      name: true,
      key: true,
      color: true,
      description: true,
      prdUrl: true,
      parentId: true,
      depth: true,
      archived: true,
      _count: { select: { tickets: true, members: true } },
    },
  });

  const ids = projects.map((p) => p.id);
  const admin = isOrgAdmin(viewer.orgRole);

  const [open, overdue, leads] = await Promise.all([
    // Open and overdue in two grouped queries rather than N per project.
    db.ticket.groupBy({
      by: ["projectId"],
      where: { projectId: { in: ids }, closedAt: null },
      _count: { _all: true },
    }),
    db.ticket.groupBy({
      by: ["projectId"],
      where: { projectId: { in: ids }, closedAt: null, dueDate: { lt: startOfLocalDay() } },
      _count: { _all: true },
    }),
    // An org admin manages everything, so the membership lookup is skipped
    // entirely rather than fetched and ignored.
    admin
      ? Promise.resolve([] as { projectId: string }[])
      : db.projectMember.findMany({
          where: { userId: viewer.id, projectId: { in: ids }, role: ProjectRole.LEAD },
          select: { projectId: true },
        }),
  ]);

  const openBy = new Map(open.map((g) => [g.projectId, g._count._all]));
  const overdueBy = new Map(overdue.map((g) => [g.projectId, g._count._all]));
  const leadOf = new Set(leads.map((l) => l.projectId));

  const rows: ProjectRow[] = projects.map((p) => ({
    id: p.id,
    name: p.name,
    key: p.key,
    color: p.color,
    description: p.description,
    prdUrl: p.prdUrl,
    parentId: p.parentId,
    depth: p.depth,
    archived: p.archived,
    total: p._count.tickets,
    open: openBy.get(p.id) ?? 0,
    overdue: overdueBy.get(p.id) ?? 0,
    members: p._count.members,
    canManage: admin || leadOf.has(p.id),
  }));

  return <ProjectsScreen rows={rows} isOrgAdmin={admin} maxDepth={MAX_DEPTH} />;
}
