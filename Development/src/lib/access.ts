/**
 * The authorization layer. Everything that touches project data goes through here.
 *
 * Two tiers:
 *   - Org role (OWNER/ADMIN/MEMBER) decides whether you see the whole project tree.
 *   - Project role (LEAD/DEVELOPER/QA/VIEWER) decides what you can do inside a
 *     project you belong to.
 *
 * The rule that matters: never trust an ID from the client. A ticket ID, label ID
 * or column ID tells you nothing about whether the caller may touch it — resolve it
 * to a project first and check access against that.
 */
import { cache } from "react";
import { AsyncLocalStorage } from "node:async_hooks";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { OrgRole, ProjectRole } from "@/generated/prisma";

export class AccessError extends Error {
  /**
   * True when the refusal must not confirm the row exists.
   *
   * Callers that resolve one id through another (a ticket to its project, a test
   * run to its project) have to re-word such a failure in their own terms.
   * Letting "Project not found" escape from a ticket guard tells the caller their
   * ticket id was real, which is exactly the existence leak we refuse to have.
   */
  readonly notFound: boolean;

  constructor(
    message = "You do not have access to this",
    options?: { notFound?: boolean },
  ) {
    super(message);
    this.name = "AccessError";
    this.notFound = options?.notFound ?? false;
  }
}

export type Viewer = {
  id: string;
  email: string;
  name: string | null;
  orgId: string;
  orgName: string;
  orgRole: OrgRole;
  onboardedAt: Date | null;
};

// Server actions normally resolve the viewer from the browser session. The MCP
// route authenticates a personal token first, then supplies the exact same
// Viewer through this request-local context so every existing action keeps its
// normal authorization and audit behavior.
const viewerContext = new AsyncLocalStorage<Viewer>();

export function runAsViewer<T>(viewer: Viewer, fn: () => T): T {
  return viewerContext.run(viewer, fn);
}

/** Org OWNER/ADMIN see every project in the org and get the tree view. */
export function isOrgAdmin(role: OrgRole) {
  return role === OrgRole.OWNER || role === OrgRole.ADMIN;
}

/**
 * The signed-in user plus their org membership, or null.
 * Cached per request so the many callers below cost one query, not twenty.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const membership = await db.membership.findFirst({
    where: { userId },
    include: { user: true, org: { select: { name: true } } },
    orderBy: { joinedAt: "asc" },
  });
  if (!membership) return null;

  return {
    id: membership.user.id,
    email: membership.user.email,
    name: membership.user.name,
    orgId: membership.orgId,
    orgName: membership.org.name,
    orgRole: membership.role,
    onboardedAt: membership.user.onboardedAt,
  };
});

/** Same as getViewer but throws — use in server actions and protected pages. */
export async function requireViewer(): Promise<Viewer> {
  const contextualViewer = viewerContext.getStore();
  if (contextualViewer) return contextualViewer;
  const viewer = await getViewer();
  if (!viewer) throw new AccessError("You must be signed in");
  return viewer;
}

export async function requireOrgAdmin(): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!isOrgAdmin(viewer.orgRole)) throw new AccessError("Admins only");
  return viewer;
}

/**
 * Project IDs the viewer may read. Org admins get every project in the org;
 * everyone else gets exactly the projects they are a member of.
 *
 * Returning `null` means "no restriction" (admin) so callers can skip the
 * `IN (...)` clause entirely rather than passing a list of every project.
 */
export const visibleProjectIds = cache(
  async (viewer: Viewer): Promise<string[] | null> => {
    if (isOrgAdmin(viewer.orgRole)) return null;
    const rows = await db.projectMember.findMany({
      where: { userId: viewer.id, project: { orgId: viewer.orgId } },
      select: { projectId: true },
    });
    return rows.map((r) => r.projectId);
  },
);

/** A Prisma `where` fragment restricting Project queries to what the viewer may see. */
export async function projectScope(viewer: Viewer) {
  const ids = await visibleProjectIds(viewer);
  return ids === null
    ? { orgId: viewer.orgId }
    : { orgId: viewer.orgId, id: { in: ids } };
}

export type ProjectAccess = {
  projectId: string;
  orgId: string;
  /** Null when the viewer is an org admin who is not an explicit member. */
  projectRole: ProjectRole | null;
  isOrgAdmin: boolean;
};

/**
 * Assert the viewer may READ this project. Org admins pass without membership;
 * everyone else needs a ProjectMember row.
 */
export async function requireProjectAccess(
  projectId: string,
  viewer?: Viewer,
): Promise<{ viewer: Viewer; access: ProjectAccess }> {
  const v = viewer ?? (await requireViewer());

  const project = await db.project.findFirst({
    where: { id: projectId, orgId: v.orgId },
    select: { id: true, orgId: true },
  });
  // Same error whether it does not exist or is not visible — do not leak existence.
  if (!project) throw new AccessError("Project not found", { notFound: true });

  const member = await db.projectMember.findUnique({
    where: { userId_projectId: { userId: v.id, projectId } },
    select: { role: true },
  });

  const admin = isOrgAdmin(v.orgRole);
  if (!member && !admin) throw new AccessError("Project not found", { notFound: true });

  return {
    viewer: v,
    access: {
      projectId,
      orgId: project.orgId,
      projectRole: member?.role ?? null,
      isOrgAdmin: admin,
    },
  };
}

/** VIEWER is read-only; every other project role may create and edit work. */
export function canWrite(access: ProjectAccess) {
  return access.isOrgAdmin || (access.projectRole !== null && access.projectRole !== ProjectRole.VIEWER);
}

/** Only LEADs and org admins may change project settings, columns, labels, members. */
export function canManageProject(access: ProjectAccess) {
  return access.isOrgAdmin || access.projectRole === ProjectRole.LEAD;
}

/** QA and LEADs own test cases and runs. */
export function canManageQa(access: ProjectAccess) {
  return (
    access.isOrgAdmin ||
    access.projectRole === ProjectRole.QA ||
    access.projectRole === ProjectRole.LEAD
  );
}

export async function requireProjectWrite(projectId: string, viewer?: Viewer) {
  const result = await requireProjectAccess(projectId, viewer);
  if (!canWrite(result.access)) throw new AccessError("You have read-only access here");
  return result;
}

export async function requireProjectManage(projectId: string, viewer?: Viewer) {
  const result = await requireProjectAccess(projectId, viewer);
  if (!canManageProject(result.access)) throw new AccessError("Project leads only");
  return result;
}

export async function requireQaAccess(projectId: string, viewer?: Viewer) {
  const result = await requireProjectAccess(projectId, viewer);
  if (!canManageQa(result.access)) throw new AccessError("QA or project leads only");
  return result;
}

/**
 * Rethrow an existence-hiding refusal in the caller's own vocabulary.
 *
 * Without this, resolving a ticket id to its project turns "Ticket not found"
 * into "Project not found" for a ticket that exists but sits in a project the
 * viewer cannot see — which is a yes/no oracle for whether any given ticket id
 * is real. Refusals that do not hide existence (read-only, leads only) are only
 * reachable by someone who is already a member, so they pass through unchanged.
 */
export function hideExistence(err: unknown, message: string): never {
  if (err instanceof AccessError && err.notFound) {
    throw new AccessError(message, { notFound: true });
  }
  throw err;
}

/**
 * Resolve a ticket to its project and assert write access in one step.
 * This is the guard that stops a client passing someone else's ticket ID.
 */
export async function requireTicketWrite(ticketId: string, viewer?: Viewer) {
  const v = viewer ?? (await requireViewer());
  const ticket = await db.ticket.findFirst({
    where: { id: ticketId, project: { orgId: v.orgId } },
    select: { id: true, projectId: true },
  });
  if (!ticket) throw new AccessError("Ticket not found", { notFound: true });

  const { access } = await requireProjectWrite(ticket.projectId, v).catch((err) =>
    hideExistence(err, "Ticket not found"),
  );
  return { viewer: v, access, ticket };
}
