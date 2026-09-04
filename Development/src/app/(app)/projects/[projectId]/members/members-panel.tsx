"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { OrgRole, ProjectRole } from "@/generated/prisma";
import { Avatar, Badge, Button, Modal, Select, useToast } from "@/components/ui";
import { removeProjectMember, upsertProjectMember } from "@/lib/actions/projects";

export type MemberRow = {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
  role: ProjectRole;
};

export type Candidate = {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
  orgRole: OrgRole;
};

const PROJECT_ROLES: { value: ProjectRole; label: string }[] = [
  { value: "LEAD", label: "Lead" },
  { value: "DEVELOPER", label: "Developer" },
  { value: "QA", label: "QA" },
  { value: "VIEWER", label: "Viewer" },
];

const ROLE_HINT: Record<ProjectRole, string> = {
  LEAD: "Manages settings, columns and members",
  DEVELOPER: "Creates and edits work",
  QA: "Owns test cases and runs",
  VIEWER: "Read-only",
};

function displayName(person: { name: string | null; email: string }): string {
  return person.name ?? person.email;
}

export function MembersPanel({
  projectId,
  projectName,
  archived,
  members,
  candidates,
}: {
  projectId: string;
  projectName: string;
  archived: boolean;
  members: MemberRow[];
  candidates: Candidate[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  // Optimistic copies. Both are re-seeded during render when a refresh brings a
  // new server list, so the server stays the source of truth.
  const [rows, setRows] = useState(members);
  const [pool, setPool] = useState(candidates);
  const [seed, setSeed] = useState(members);
  if (seed !== members) {
    setSeed(members);
    setRows(members);
    setPool(candidates);
  }

  const [addId, setAddId] = useState("");
  const [addRole, setAddRole] = useState<ProjectRole>("DEVELOPER");
  const [removing, setRemoving] = useState<MemberRow | null>(null);

  function onRoleChange(member: MemberRow, role: ProjectRole) {
    startTransition(async () => {
      const result = await upsertProjectMember({ projectId, userId: member.id, role });
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setRows((current) =>
        current.map((row) => (row.id === member.id ? { ...row, role } : row)),
      );
      toast(`${displayName(member)} is now ${role.toLowerCase()}`, { variant: "success" });
      router.refresh();
    });
  }

  function onAdd() {
    const person = pool.find((p) => p.id === addId);
    if (!person) return;

    const role = addRole;

    startTransition(async () => {
      const result = await upsertProjectMember({
        projectId,
        userId: person.id,
        role,
      });
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setRows((current) => [...current, { ...person, role }]);
      setPool((current) => current.filter((candidate) => candidate.id !== person.id));
      setAddId("");
      toast(`${displayName(person)} added`, { variant: "success" });
      router.refresh();
    });
  }

  function onRemove(member: MemberRow) {
    startTransition(async () => {
      const result = await removeProjectMember(projectId, member.id);
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      setRows((current) => current.filter((row) => row.id !== member.id));
      setPool((current) => [
        ...current,
        {
          id: member.id,
          name: member.name,
          email: member.email,
          avatarUrl: member.avatarUrl,
          orgRole: "MEMBER",
        },
      ]);
      setRemoving(null);
      toast(`${displayName(member)} removed`, { variant: "success" });
      router.refresh();
    });
  }

  return (
    <>
      {archived ? (
        <p className="mb-4 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-2">
          This project is archived. Membership changes still apply once it is restored.
        </p>
      ) : null}

      <section aria-labelledby="add-member" className="mb-8">
        <h2 id="add-member" className="mb-3 text-sm font-medium text-text-2">
          Add member
        </h2>
        {pool.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-text-3">
            Everyone in the organisation is already on {projectName}.
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3">
            <Select
              label="Person"
              value={addId}
              onChange={(e) => setAddId(e.target.value)}
              placeholder="Choose someone"
              containerClassName="w-full sm:min-w-56 sm:flex-1"
              options={pool.map((p) => ({
                value: p.id,
                label: p.name ? `${p.name} (${p.email})` : p.email,
              }))}
            />
            <Select
              label="Role"
              value={addRole}
              onChange={(e) => setAddRole(e.target.value as ProjectRole)}
              options={PROJECT_ROLES}
              containerClassName="w-[calc(50%-0.25rem)] sm:w-40"
            />
            <Button className="w-[calc(50%-0.25rem)] sm:w-auto" variant="primary" onClick={onAdd} disabled={!addId || pending}>
              Add member
            </Button>
          </div>
        )}
      </section>

      <section aria-labelledby="current-members">
        <h2 id="current-members" className="mb-3 text-sm font-medium text-text-2">
          Members
          <span className="ml-1.5 text-text-3 tabular-nums">{rows.length}</span>
        </h2>

        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-text-3">
            Nobody has been added yet. Org admins can still see this project.
          </p>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
            {rows.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
                <Avatar
                  name={member.name}
                  email={member.email}
                  src={member.avatarUrl}
                  size="sm"
                  className="shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{displayName(member)}</p>
                  <p className="truncate text-xs text-text-3">{member.email}</p>
                </div>
                <Badge variant="neutral" size="sm" className="hidden sm:inline-flex">
                  {ROLE_HINT[member.role]}
                </Badge>
                <Select
                  aria-label={`Role for ${displayName(member)}`}
                  value={member.role}
                  disabled={pending}
                  onChange={(e) => onRoleChange(member, e.target.value as ProjectRole)}
                  options={PROJECT_ROLES}
                  containerClassName="ml-11 w-[calc(100%-2.75rem)] sm:ml-0 sm:w-36 sm:shrink-0"
                />
                <Button
                  size="sm"
                  className="ml-11 w-[calc(100%-2.75rem)] sm:ml-0 sm:w-auto"
                  variant="danger"
                  disabled={pending}
                  onClick={() => setRemoving(member)}
                  aria-label={`Remove ${displayName(member)}`}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="Remove from project"
        size="sm"
        closeOnBackdrop={false}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() => removing && onRemove(removing)}
            >
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-text-2">
          Remove <span className="font-medium text-text">{removing ? displayName(removing) : ""}</span>{" "}
          from {projectName}? They keep their tickets but lose access unless they are an org admin.
        </p>
      </Modal>
    </>
  );
}
