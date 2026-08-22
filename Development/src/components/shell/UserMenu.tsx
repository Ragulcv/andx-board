"use client";

import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Avatar, Dropdown } from "@/components/ui";

type Props = {
  viewer: { name: string | null; email: string; orgRole: string };
};

const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
};

export function UserMenu({ viewer }: Props) {
  const router = useRouter();

  return (
    <Dropdown
      align="start"
      // The trigger sits at the very bottom of a full-height sidebar, so a menu
      // that dropped downwards would render below the fold and be unclickable.
      menuClassName="bottom-full mb-1"
      items={[
        { label: "Account settings", onSelect: () => router.push("/account") },
        ...(viewer.orgRole === "OWNER" || viewer.orgRole === "ADMIN"
          ? [{ label: "Team & invites", onSelect: () => router.push("/team") }]
          : []),
        {
          label: "Sign out",
          danger: true,
          // redirect:false and route it ourselves. NextAuth resolves its own
          // callback against AUTH_URL, so letting it navigate drops the person
          // on whatever host that variable names rather than the one they are
          // signed in on. Same reason the login form takes the redirect itself.
          onSelect: () => {
            void signOut({ redirect: false }).then(() => {
              router.replace("/login");
              router.refresh();
            });
          },
        },
      ]}
      trigger={
        <span className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-surface-2">
          <Avatar name={viewer.name} email={viewer.email} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-text">
              {viewer.name ?? viewer.email}
            </span>
            <span className="block truncate text-[11px] text-text-3">
              {ROLE_LABEL[viewer.orgRole] ?? viewer.orgRole}
            </span>
          </span>
        </span>
      }
    />
  );
}
