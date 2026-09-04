import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Avatar, AvatarStack, Badge } from "@/components/ui";
import { getViewer } from "@/lib/access";
import { getOrganizationMap } from "@/lib/queries";

export const metadata: Metadata = { title: "Organisation — AndX Board" };

type MapData = Awaited<ReturnType<typeof getOrganizationMap>>;
type OrgNode = MapData["projects"][number];
type ProjectPerson = OrgNode["members"][number];

const PROJECT_ROLE_LABEL = {
  LEAD: "Lead",
  DEVELOPER: "Developer",
  QA: "QA",
  VIEWER: "Viewer",
} as const;

const PROJECT_ROLE_VARIANT = {
  LEAD: "accent",
  DEVELOPER: "info",
  QA: "success",
  VIEWER: "neutral",
} as const;

export default async function OrganizationPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login?callbackUrl=%2Forganization");

  const map = await getOrganizationMap(viewer);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
      <header className="relative overflow-hidden rounded-2xl border border-border bg-surface px-5 py-6 sm:px-7 sm:py-7">
        <div
          className="pointer-events-none absolute inset-y-0 right-0 w-2/5 opacity-50"
          aria-hidden="true"
          style={{
            backgroundImage:
              "linear-gradient(90deg, transparent, var(--surface-2)), repeating-linear-gradient(135deg, transparent 0 12px, var(--border) 12px 13px)",
          }}
        />
        <div className="relative max-w-3xl">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-accent">
            Operating map / live
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-[-0.025em] sm:text-3xl">
            {map.orgName}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-2">
            The company as work actually moves: leadership, product lines, teams and
            delivery ownership in one navigable structure.
          </p>
        </div>

        <dl className="relative mt-6 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border min-[380px]:grid-cols-3 sm:max-w-xl">
          <Stat label="People in view" value={map.peopleInView} />
          <Stat label="Active nodes" value={map.projectCount} />
          <Stat label="Assignments" value={map.assignmentCount} />
        </dl>
      </header>

      <section aria-labelledby="leadership" className="mt-6 grid gap-3 lg:grid-cols-[220px_1fr]">
        <div className="rounded-xl border border-border bg-surface-2 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-text-3">
            Control layer
          </p>
          <h2 id="leadership" className="mt-1.5 text-sm font-semibold">
            Organisation leadership
          </h2>
          <p className="mt-1.5 text-xs leading-5 text-text-2">
            Owners and admins see the complete operating tree and set access across it.
          </p>
        </div>

        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {map.leadership.map((membership) => (
            <li
              key={membership.id}
              className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface px-3.5 py-3 shadow-sm"
            >
              <Avatar
                name={membership.user.name}
                email={membership.user.email}
                src={membership.user.avatarUrl}
                size="md"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {membership.user.name ?? membership.user.email}
                </p>
                <p className="truncate text-xs text-text-3">{membership.user.email}</p>
              </div>
              <Badge variant={membership.role === "OWNER" ? "accent" : "neutral"}>
                {membership.role === "OWNER" ? "Owner" : "Admin"}
              </Badge>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="operating-tree" className="mt-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-text-3">
              Structure / ownership
            </p>
            <h2 id="operating-tree" className="mt-1 text-lg font-semibold tracking-tight">
              Operating tree
            </h2>
          </div>
          <p className="max-w-md text-left text-xs leading-5 text-text-3 sm:text-right">
            Open a node to see its direct team. People may appear in more than one
            product when responsibilities cross project lines.
          </p>
        </div>

        {map.projects.length > 0 ? (
          <div className="space-y-3">
            {map.projects.map((node) => (
              <OrganizationNode key={node.id} node={node} level={0} />
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center text-sm text-text-3">
            No visible organisation nodes yet.
          </div>
        )}
      </section>

      {map.unassigned.length > 0 ? (
        <section aria-labelledby="unassigned" className="mt-8 rounded-xl border border-dashed border-border p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 id="unassigned" className="text-sm font-semibold">
                Organisation-wide / not assigned
              </h2>
              <p className="mt-1 text-xs text-text-3">
                Members who do not currently have a direct project assignment.
              </p>
            </div>
            <AvatarStack
              people={map.unassigned.map((membership) => ({
                id: membership.user.id,
                name: membership.user.name,
                email: membership.user.email,
                src: membership.user.avatarUrl,
              }))}
              max={8}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-surface px-3 py-3 sm:px-4">
      <dt className="text-[10px] uppercase tracking-wide text-text-3">{label}</dt>
      <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function OrganizationNode({ node, level }: { node: OrgNode; level: number }) {
  const leads = node.members.filter((member) => member.role === "LEAD");
  const contributors = node.members.filter((member) => member.role !== "LEAD");

  return (
    <article
      className="relative rounded-xl border border-border bg-surface shadow-sm"
      style={{
        borderLeftColor: node.color,
        borderLeftWidth: level === 0 ? 4 : 3,
      }}
    >
      <div className="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(190px,0.7fr)_minmax(260px,1.3fr)] lg:items-center lg:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: node.color }}
              aria-hidden="true"
            />
            <Link
              href={`/p/${node.id}`}
              className="truncate text-sm font-semibold tracking-[-0.01em] hover:text-accent"
            >
              {node.name}
            </Link>
            <span className="font-mono text-[10px] text-text-3">{node.key}</span>
          </div>
          {node.description ? (
            <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-text-3">
              {node.description}
            </p>
          ) : null}
        </div>

        <div className="min-w-0">
          {node.members.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {[...leads, ...contributors].map((member) => (
                <PersonChip key={member.id} member={member} />
              ))}
            </div>
          ) : (
            <p className="text-xs text-text-3">No direct team assigned at this node.</p>
          )}
        </div>
      </div>

      {node.children.length > 0 ? (
        <div className="border-t border-border bg-surface-2/60 px-3 py-3 sm:px-4">
          <div className="space-y-2 border-l border-border-strong pl-3 sm:pl-4">
            {node.children.map((child) => (
              <OrganizationNode key={child.id} node={child as OrgNode} level={level + 1} />
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}

function PersonChip({ member }: { member: ProjectPerson }) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-2 rounded-full border border-border bg-bg py-1 pl-1 pr-2">
      <Avatar
        name={member.user.name}
        email={member.user.email}
        src={member.user.avatarUrl}
        size="xs"
      />
      <span className="max-w-32 truncate text-xs font-medium">
        {member.user.name ?? member.user.email}
      </span>
      <Badge variant={PROJECT_ROLE_VARIANT[member.role]} className="hidden sm:inline-flex">
        {PROJECT_ROLE_LABEL[member.role]}
      </Badge>
    </div>
  );
}
