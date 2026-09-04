"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatDistanceToNow } from "date-fns";
import type { OrgRole, ProjectRole } from "@/generated/prisma";
import { cn } from "@/lib/cn";
import { Badge, Button, Input, Modal, Select, useToast } from "@/components/ui";
import { createInvite, revokeInvite } from "@/lib/actions/auth";

export type TeamProject = { id: string; name: string };

export type PendingInvite = {
  id: string;
  email: string;
  orgRole: OrgRole;
  /** ISO string; Date objects do not cross the server/client boundary cleanly. */
  expiresAt: string;
  /** Decided on the server so render stays pure and does not read the clock. */
  expired: boolean;
};

const ORG_ROLES: { value: OrgRole; label: string }[] = [
  { value: "MEMBER", label: "Member — sees only their projects" },
  { value: "ADMIN", label: "Admin — sees the whole tree" },
  { value: "OWNER", label: "Owner — sees the whole tree" },
];

const PROJECT_ROLES: { value: ProjectRole; label: string }[] = [
  { value: "DEVELOPER", label: "Developer" },
  { value: "QA", label: "QA" },
  { value: "LEAD", label: "Lead" },
  { value: "VIEWER", label: "Viewer" },
];

const ORG_ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
};

export function InvitePanel({
  projects,
  invites,
}: {
  projects: TeamProject[];
  invites: PendingInvite[];
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();

  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [orgRole, setOrgRole] = useState<OrgRole>("MEMBER");
  const [grants, setGrants] = useState<Record<string, ProjectRole>>({});
  const [error, setError] = useState<string | null>(null);
  // Email of the invite just created, so its link is surfaced immediately —
  // in dev there may be no mail provider configured at all.
  const [justInvited, setJustInvited] = useState<{
    email: string;
    acceptUrl: string;
  } | null>(null);

  function reset() {
    setEmail("");
    setOrgRole("MEMBER");
    setGrants({});
    setError(null);
  }

  function toggleProject(projectId: string) {
    setGrants((prev) => {
      const next = { ...prev };
      if (projectId in next) delete next[projectId];
      else next[projectId] = "DEVELOPER";
      return next;
    });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const address = email.trim().toLowerCase();
    if (!address) {
      setError("Enter an email address");
      return;
    }

    startTransition(async () => {
      const result = await createInvite({
        email: address,
        orgRole,
        grants: Object.entries(grants).map(([projectId, role]) => ({
          projectId,
          role,
        })),
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      setJustInvited({ email: address, acceptUrl: result.data.acceptUrl });
      setOpen(false);
      reset();

      // The invite exists either way; a warning means delivery failed and the
      // admin should hand over the link shown below instead.
      if (result.warning) {
        toast("Invite created, but the email did not send", {
          variant: "info",
          description: "Copy the link below and send it yourself.",
        });
      } else {
        toast("Invite sent", { variant: "success" });
      }
      router.refresh();
    });
  }

  function onRevoke(invite: PendingInvite) {
    startTransition(async () => {
      const result = await revokeInvite({ inviteId: invite.id });
      if (!result.ok) {
        toast(result.error, { variant: "error" });
        return;
      }
      if (justInvited?.email === invite.email) setJustInvited(null);
      toast("Invite revoked", { variant: "success" });
      router.refresh();
    });
  }

  async function onCopy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast("Invite link copied", { variant: "success" });
    } catch {
      toast("Could not copy — select the link and copy it manually", {
        variant: "error",
      });
    }
  }

  return (
    <section aria-labelledby="invites">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="invites" className="text-sm font-medium text-text-2">
          Pending invites
          {invites.length > 0 ? (
            <span className="ml-1.5 text-text-3 tabular-nums">{invites.length}</span>
          ) : null}
        </h2>
        <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
          Invite someone
        </Button>
      </div>

      {invites.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-text-3">
          No invites waiting to be accepted.
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
          {invites.map((invite) => {
            const expires = new Date(invite.expiresAt);
            const expired = invite.expired;
            const freshUrl =
              justInvited?.email === invite.email ? justInvited.acceptUrl : null;
            const highlighted = Boolean(freshUrl);
            return (
              <li
                key={invite.id}
                className={cn("px-3 py-3", highlighted && "bg-accent-soft")}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{invite.email}</p>
                    <p className="text-xs text-text-3">
                      {ORG_ROLE_LABEL[invite.orgRole] ?? invite.orgRole} ·{" "}
                      {expired
                        ? "expired"
                        : `expires ${formatDistanceToNow(expires, { addSuffix: true })}`}
                    </p>
                  </div>
                  {expired ? (
                    <Badge variant="danger" size="sm">
                      Expired
                    </Badge>
                  ) : null}
                  {freshUrl ? (
                    <Button size="sm" onClick={() => void onCopy(freshUrl)}>
                      Copy link
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="danger"
                    className="w-full sm:w-auto"
                    onClick={() => onRevoke(invite)}
                    disabled={pending}
                  >
                    Revoke
                  </Button>
                </div>

                {freshUrl ? (
                  <p className="mt-2 break-all rounded-md bg-surface px-2 py-1.5 font-mono text-[11px] text-text-2">
                    {freshUrl}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => {
          setOpen(false);
          reset();
        }}
        title="Invite someone"
        description="They get an email with a link. The link expires in 7 days."
        size="md"
        footer={
          <>
            <Button
              onClick={() => {
                setOpen(false);
                reset();
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="invite-form"
              variant="primary"
              loading={pending}
            >
              Send invite
            </Button>
          </>
        }
      >
        <form id="invite-form" onSubmit={onSubmit} className="space-y-4" noValidate>
          <Input
            label="Email"
            type="email"
            autoComplete="off"
            placeholder="name@andx.global"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />

          <Select
            label="Organisation role"
            value={orgRole}
            onChange={(e) => setOrgRole(e.target.value as OrgRole)}
            options={ORG_ROLES}
            hint="Admins and owners see every project in the tree."
          />

          <div>
            <p className="mb-1.5 text-xs font-medium text-text-2">Projects</p>
            {projects.length === 0 ? (
              <p className="text-xs text-text-3">
                No projects yet. They can be added to one later.
              </p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border p-1.5">
                {projects.map((project) => {
                  const selected = project.id in grants;
                  return (
                    <li
                      key={project.id}
                      className="flex flex-wrap items-center gap-2 rounded-md px-1.5 py-1"
                    >
                      <input
                        id={`project-${project.id}`}
                        type="checkbox"
                        checked={selected}
                        onChange={() => toggleProject(project.id)}
                        className="size-4 shrink-0 accent-accent"
                      />
                      <label
                        htmlFor={`project-${project.id}`}
                        className="min-w-0 flex-1 truncate text-sm"
                      >
                        {project.name}
                      </label>
                      <Select
                        aria-label={`Role in ${project.name}`}
                        value={grants[project.id] ?? "DEVELOPER"}
                        disabled={!selected}
                        onChange={(e) =>
                          setGrants((prev) => ({
                            ...prev,
                            [project.id]: e.target.value as ProjectRole,
                          }))
                        }
                        options={PROJECT_ROLES}
                        containerClassName="ml-6 w-[calc(100%-1.5rem)] sm:ml-0 sm:w-32 sm:shrink-0"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {error ? (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          ) : null}
        </form>
      </Modal>
    </section>
  );
}
