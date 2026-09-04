import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import {
  AccessError,
  canManageProject,
  getViewer,
  requireProjectAccess,
} from "@/lib/access";
import { EmptyState } from "@/components/ui";
import { MembersPanel, type Candidate, type MemberRow } from "./members-panel";

export const metadata: Metadata = { title: "Project members — AndX Board" };

export default async function ProjectMembersPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  const viewer = await getViewer();
  if (!viewer) {
    redirect(`/login?callbackUrl=${encodeURIComponent(`/projects/${projectId}/members`)}`);
  }

  // A project the viewer cannot see must look exactly like one that never
  // existed, so the access refusal collapses into a 404.
  const { access } = await requireProjectAccess(projectId, viewer).catch((err: unknown) => {
    if (err instanceof AccessError) notFound();
    throw err;
  });

  const project = await db.project.findUniqueOrThrow({
    where: { id: projectId },
    select: { id: true, name: true, key: true, color: true, archived: true },
  });

  const header = (
    <header className="mb-8">
      <Link href="/projects" className="text-xs text-text-3 hover:text-text-2">
        Projects
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: project.color }}
          aria-hidden="true"
        />
        <h1 className="text-xl font-semibold">{project.name}</h1>
        <span className="font-mono text-xs text-text-3">{project.key}</span>
        <Link href={`/p/${project.id}`} className="ml-auto text-xs text-accent hover:underline">
          Open board
        </Link>
      </div>
    </header>
  );

  // canManageProject is the authority; a member who followed the link deserves
  // an explanation rather than the error boundary.
  if (!canManageProject(access)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8 lg:px-8">
        {header}
        <EmptyState
          title="Project leads only"
          description="Adding people to a project and changing their role is limited to its leads and organisation admins."
        />
      </div>
    );
  }

  const [members, orgMembers] = await Promise.all([
    db.projectMember.findMany({
      where: { projectId },
      orderBy: [{ role: "asc" }, { addedAt: "asc" }],
      take: 200,
      select: {
        role: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
    db.membership.findMany({
      where: { orgId: access.orgId },
      orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
      take: 200,
      select: {
        role: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
  ]);

  const onProject = new Set(members.map((m) => m.user.id));

  const rows: MemberRow[] = members.map((m) => ({
    id: m.user.id,
    name: m.user.name,
    email: m.user.email,
    avatarUrl: m.user.avatarUrl,
    role: m.role,
  }));

  const candidates: Candidate[] = orgMembers
    .filter((m) => !onProject.has(m.user.id))
    .map((m) => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
      orgRole: m.role,
    }));

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8 lg:px-8">
      {header}
      <MembersPanel
        projectId={project.id}
        projectName={project.name}
        archived={project.archived}
        members={rows}
        candidates={candidates}
      />
    </div>
  );
}
