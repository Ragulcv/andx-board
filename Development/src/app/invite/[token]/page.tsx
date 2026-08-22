import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { AuthShell } from "@/components/auth/AuthShell";
import { AcceptInviteForm } from "./accept-form";

export const metadata: Metadata = { title: "Accept invitation — AndX Board" };

// The invite row changes the moment it is accepted, so this can never be cached.
export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const invite = await db.invite.findUnique({
    where: { token },
    select: {
      email: true,
      expiresAt: true,
      acceptedAt: true,
      org: { select: { name: true } },
      invitedBy: { select: { name: true, email: true } },
    },
  });

  // Unknown, used and expired collapse into one message — a distinct "expired"
  // would confirm to a guesser that the token was real.
  const valid = invite && !invite.acceptedAt && invite.expiresAt > new Date();

  if (!valid) {
    return (
      <AuthShell title="This invite is no longer valid">
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-text-2">
            This invite has expired or already been used. Ask whoever invited you
            to send a new one.
          </p>
          <Link
            href="/login"
            className="inline-block text-sm text-accent underline-offset-2 hover:underline"
          >
            Go to sign in
          </Link>
        </div>
      </AuthShell>
    );
  }

  const inviter = invite.invitedBy?.name ?? invite.invitedBy?.email;

  return (
    <AuthShell
      title={`Join ${invite.org.name}`}
      subtitle={
        <>
          {inviter ? `${inviter} invited ` : "You were invited as "}
          <span className="text-text">{invite.email}</span>. Set a password to
          finish.
        </>
      }
    >
      <AcceptInviteForm token={token} />
    </AuthShell>
  );
}
