import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { AccessError, getViewer, requireOrgAdmin, type Viewer } from "@/lib/access";
import { getVisibleProjects } from "@/lib/queries";
import { Avatar, Badge, EmptyState } from "@/components/ui";
import { InvitePanel } from "./invite-panel";

export const metadata = { title: "Team" };

const ORG_ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
};

export default async function TeamPage() {
  if (!(await getViewer())) redirect("/login");

  // requireOrgAdmin is the authority, but a thrown error here would render the
  // error boundary; a member who wandered in deserves a plain explanation.
  let admin: Viewer;
  try {
    admin = await requireOrgAdmin();
  } catch (err) {
    if (err instanceof AccessError) {
      return (
        <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8">
          <h1 className="text-xl font-semibold">Team</h1>
          <div className="mt-6">
            <EmptyState
              title="Admins only"
              description="Managing people and invites is limited to organisation owners and admins."
            />
          </div>
        </div>
      );
    }
    throw err;
  }

  const [memberships, projectMembers, invites, projects] = await Promise.all([
    db.membership.findMany({
      where: { orgId: admin.orgId },
      orderBy: [{ role: "asc" }, { joinedAt: "asc" }],
      take: 200,
      select: {
        id: true,
        role: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
    // One query for every project membership in the org, joined in memory —
    // cheaper than a nested include per member row.
    db.projectMember.findMany({
      where: { project: { orgId: admin.orgId, archived: false } },
      // Bounded like the membership list above it: people x projects, not rows
      // that grow with the work.
      take: 2000,
      select: {
        userId: true,
        role: true,
        project: { select: { id: true, name: true } },
      },
    }),
    db.invite.findMany({
      where: { orgId: admin.orgId, acceptedAt: null },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        email: true,
        orgRole: true,
        token: true,
        expiresAt: true,
      },
    }),
    getVisibleProjects(admin),
  ]);

  const now = new Date();
  const projectsByUser = new Map<string, { name: string; role: string }[]>();
  for (const pm of projectMembers) {
    const list = projectsByUser.get(pm.userId) ?? [];
    list.push({ name: pm.project.name, role: pm.role });
    projectsByUser.set(pm.userId, list);
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8">
      <header className="mb-8">
        <h1 className="text-xl font-semibold">Team</h1>
        <p className="mt-1 text-sm text-text-2">
          {memberships.length} {memberships.length === 1 ? "person" : "people"} in
          the organisation.
        </p>
      </header>

      <InvitePanel
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        invites={invites.map((i) => ({
          id: i.id,
          email: i.email,
          orgRole: i.orgRole,
          token: i.token,
          expiresAt: i.expiresAt.toISOString(),
          expired: i.expiresAt < now,
        }))}
      />

      <section aria-labelledby="members" className="mt-10">
        <h2 id="members" className="mb-3 text-sm font-medium text-text-2">
          Members
        </h2>
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {memberships.map((m) => {
            const inProjects = projectsByUser.get(m.user.id) ?? [];
            return (
              <li key={m.id} className="flex items-start gap-3 px-3 py-3">
                <Avatar
                  name={m.user.name}
                  email={m.user.email}
                  src={m.user.avatarUrl}
                  size="sm"
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {m.user.name ?? m.user.email}
                  </p>
                  <p className="truncate text-xs text-text-3">{m.user.email}</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {inProjects.length === 0 ? (
                      <span className="text-[11px] text-text-3">No projects</span>
                    ) : (
                      inProjects.map((p) => (
                        <Badge key={`${m.id}-${p.name}`} variant="neutral" size="sm">
                          {p.name} · {p.role.toLowerCase()}
                        </Badge>
                      ))
                    )}
                  </div>
                </div>
                <Badge
                  variant={m.role === "MEMBER" ? "neutral" : "accent"}
                  size="sm"
                  className="mt-0.5 shrink-0"
                >
                  {ORG_ROLE_LABEL[m.role] ?? m.role}
                </Badge>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
