"use server";

import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, requireOrgAdmin } from "@/lib/access";
import { OrgRole, ProjectRole } from "@/generated/prisma";
import { sendInviteEmail, sendPasswordResetEmail } from "@/lib/mail";
import { hitRateLimit } from "@/lib/rate-limit";
import { appUrl } from "@/lib/app-url";

/**
 * Actions return a result instead of throwing. A thrown error in a server
 * action reaches the client as an opaque digest, which is useless for showing
 * "that username is taken" next to the field.
 */
export type ActionResult = { ok: true } | { ok: false; error: string };

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 60 * 60 * 1000;
const BCRYPT_COST = 12;

/**
 * Three reset requests an hour per address. The measured behaviour before this
 * was 15 tokens and 15 emails in 1.3 seconds, which is a mail-bombing primitive
 * pointed at someone else's inbox as much as it is an attack on us. See
 * src/lib/rate-limit.ts for why in-memory counters are only part of the answer.
 */
const RESET_REQUEST_LIMIT = { limit: 3, windowMs: 60 * 60 * 1000 } as const;

/**
 * Reset tokens are stored as a SHA-256 digest, never as the value we emailed.
 *
 * Plain SHA-256 rather than bcrypt on purpose: this is a 48-character random
 * token from nanoid, not a human-chosen password, so there is nothing to
 * brute-force and no reason to pay a work factor on a lookup that must stay a
 * single indexed primary-key hit. Hashing is here so that read access to the
 * table — a backup, a log, a replica, an over-scoped analytics grant — does not
 * hand over every outstanding reset link.
 */
function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function hashInviteToken(token: string): string {
  return createHash("sha256").update(`invite:${token}`).digest("hex");
}

/** Turns an AccessError or an unexpected failure into a client-safe result. */
function fail(err: unknown, fallback: string): { ok: false; error: string } {
  if (err instanceof AccessError) return { ok: false, error: err.message };
  console.error("[actions/auth]", err);
  return { ok: false, error: fallback };
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

// Trim and lowercase before validating: emails are stored lowercase and users
// paste them with stray whitespace.
const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"));

const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters");

const usernameSchema = z
  .string()
  .trim()
  .min(2, "Username must be at least 2 characters")
  .max(32, "Username must be 32 characters or fewer")
  .regex(
    /^[a-z0-9._-]+$/i,
    "Use letters, numbers, dots, dashes or underscores only",
  )
  .transform((v) => v.toLowerCase());

const grantSchema = z.object({
  projectId: z.string().min(1),
  role: z.enum(ProjectRole),
});

const createInviteSchema = z.object({
  email: emailSchema,
  orgRole: z.enum(OrgRole),
  grants: z.array(grantSchema).default([]),
});

const acceptInviteSchema = z.object({
  token: z.string().min(1),
  name: z.string().trim().min(1, "Enter your name").max(80),
  username: usernameSchema,
  password: passwordSchema,
});

const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});

type Grant = z.infer<typeof grantSchema>;

/** Invite.grants is untyped Json; parse it back rather than casting. */
function readGrants(raw: unknown): Grant[] {
  const parsed = z.array(grantSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

/**
 * The onboarding tour is role-shaped: an admin needs the org/project tree, a QA
 * needs test runs, everyone else needs the board.
 */
function trackFor(orgRole: OrgRole, grants: Grant[]): string {
  if (orgRole === OrgRole.OWNER || orgRole === OrgRole.ADMIN) return "admin";
  if (grants.some((g) => g.role === ProjectRole.QA)) return "qa";
  return "dev";
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

/**
 * Creating the invite and delivering it are separate outcomes: the row can be
 * written while email fails. Encoded as a distinct `warning` so callers branch
 * on a field rather than string-matching the error text.
 */
export type InviteResult =
  | { ok: true; data: { acceptUrl: string }; warning?: string }
  | { ok: false; error: string };

export async function createInvite(input: {
  email: string;
  orgRole: OrgRole;
  grants: Grant[];
}): Promise<InviteResult> {
  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { email, orgRole, grants } = parsed.data;

  try {
    const viewer = await requireOrgAdmin();

    // Project IDs come from the client, so confirm every one belongs to this
    // org before it can be written into a grant.
    if (grants.length > 0) {
      const ids = [...new Set(grants.map((g) => g.projectId))];
      const owned = await db.project.findMany({
        where: { id: { in: ids }, orgId: viewer.orgId },
        select: { id: true },
      });
      if (owned.length !== ids.length) {
        return { ok: false, error: "One of those projects does not exist" };
      }
    }

    const existingUser = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      const member = await db.membership.findUnique({
        where: { userId_orgId: { userId: existingUser.id, orgId: viewer.orgId } },
        select: { id: true },
      });
      if (member) return { ok: false, error: "That person is already a member" };
    }

    const org = await db.org.findUnique({
      where: { id: viewer.orgId },
      select: { name: true },
    });
    if (!org) return { ok: false, error: "Organisation not found" };

    const token = nanoid(32);
    const tokenHash = hashInviteToken(token);
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS);

    // Re-inviting the same address refreshes the existing pending invite rather
    // than piling up rows; the old link stops working, which is the point.
    const pending = await db.invite.findFirst({
      where: { orgId: viewer.orgId, email, acceptedAt: null },
      select: { id: true },
    });

    if (pending) {
      await db.invite.update({
        where: { id: pending.id },
        data: { orgRole, grants, token: tokenHash, expiresAt, invitedById: viewer.id },
      });
    } else {
      await db.invite.create({
        data: {
          orgId: viewer.orgId,
          email,
          orgRole,
          grants,
          token: tokenHash,
          expiresAt,
          invitedById: viewer.id,
        },
      });
    }

    const acceptUrl = appUrl(`/invite/${token}`);
    const mailed = await sendInviteEmail({
      to: email,
      inviterName: viewer.name ?? viewer.email,
      orgName: org.name,
      acceptUrl,
    });
    if (!mailed.ok) {
      // The invite row is valid either way — surface the delivery problem so an
      // admin can hand over the link instead of assuming it arrived.
      return {
        ok: true,
        data: { acceptUrl },
        warning: `The invite was created, but the email did not send: ${mailed.error}`,
      };
    }

    return { ok: true, data: { acceptUrl } };
  } catch (err) {
    return fail(err, "Could not create the invite");
  }
}

export async function revokeInvite(input: {
  inviteId: string;
}): Promise<ActionResult> {
  const parsed = z.object({ inviteId: z.string().min(1) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid invite" };

  try {
    const viewer = await requireOrgAdmin();
    // Scoped by orgId so an admin of one org cannot revoke another org's invite.
    const deleted = await db.invite.deleteMany({
      where: { id: parsed.data.inviteId, orgId: viewer.orgId },
    });
    if (deleted.count === 0) return { ok: false, error: "Invite not found" };
    return { ok: true };
  } catch (err) {
    return fail(err, "Could not revoke the invite");
  }
}

export async function acceptInvite(input: {
  token: string;
  name: string;
  username: string;
  password: string;
}): Promise<ActionResult> {
  const parsed = acceptInviteSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { token, name, username, password } = parsed.data;

  try {
    const invite = await db.invite.findUnique({ where: { token: hashInviteToken(token) } });
    // One message for expired, used and unknown tokens — a valid-looking error
    // would tell a guesser their token exists.
    if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
      return { ok: false, error: "This invite has expired or already been used" };
    }

    const email = invite.email.toLowerCase();
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) {
      return { ok: false, error: "An account already exists for this email" };
    }
    if (await db.user.findUnique({ where: { username }, select: { id: true } })) {
      return { ok: false, error: "That username is taken" };
    }

    const grants = readGrants(invite.grants);
    // Projects can be deleted between invite and acceptance; drop stale grants
    // rather than failing the whole signup.
    const liveProjects =
      grants.length > 0
        ? await db.project.findMany({
            where: {
              id: { in: [...new Set(grants.map((g) => g.projectId))] },
              orgId: invite.orgId,
            },
            select: { id: true },
          })
        : [];
    const liveIds = new Set(liveProjects.map((p) => p.id));
    const validGrants = grants.filter((g) => liveIds.has(g.projectId));

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, name, username, passwordHash },
        select: { id: true },
      });

      await tx.membership.create({
        data: { userId: user.id, orgId: invite.orgId, role: invite.orgRole },
      });

      if (validGrants.length > 0) {
        await tx.projectMember.createMany({
          data: validGrants.map((g) => ({
            userId: user.id,
            projectId: g.projectId,
            role: g.role,
          })),
          skipDuplicates: true,
        });
      }

      await tx.onboardingProgress.create({
        data: { userId: user.id, track: trackFor(invite.orgRole, validGrants) },
      });

      // Guarded on acceptedAt so two concurrent submits cannot both create a user.
      const claimed = await tx.invite.updateMany({
        where: { id: invite.id, acceptedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count === 0) throw new AccessError("This invite has already been used");
    });

    return { ok: true };
  } catch (err) {
    return fail(err, "Could not complete your signup");
  }
}

// ---------------------------------------------------------------------------
// Password reset
// ---------------------------------------------------------------------------

export async function requestPasswordReset(input: {
  email: string;
}): Promise<ActionResult> {
  const parsed = z.object({ email: emailSchema }).safeParse(input);
  // Even a malformed address gets the neutral answer, so the shape of the
  // response never depends on whether an account exists.
  if (!parsed.success) return { ok: true };

  // Throttled per address, and checked before the account lookup so a limited
  // caller cannot even time the difference. Note the early return is the SAME
  // neutral `{ ok: true }` every other path gives: a distinct "too many
  // requests" answer would only ever be triggered by an address that had been
  // asked for repeatedly, turning the limiter itself into the account-existence
  // oracle this action is written to avoid.
  const throttled = hitRateLimit(
    `reset:${parsed.data.email}`,
    RESET_REQUEST_LIMIT,
  ).limited;
  if (throttled) return { ok: true };

  try {
    const user = await db.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true, email: true },
    });

    if (user) {
      const token = nanoid(48);
      await db.passwordResetToken.create({
        data: {
          // Only the digest is persisted; the raw token leaves in the email and
          // exists nowhere else on our side.
          token: hashResetToken(token),
          userId: user.id,
          expires: new Date(Date.now() + RESET_TTL_MS),
        },
      });
      const mailed = await sendPasswordResetEmail({
        to: user.email,
        resetUrl: appUrl(`/reset/${token}`),
      });
      // Keep the public response neutral, but make delivery failure observable
      // without logging the recipient or bearer URL.
      if (!mailed.ok) console.error("password reset email delivery failed", mailed.error);
    }
  } catch (err) {
    // Log, but still answer identically — an error here would otherwise be a
    // side channel for "this address exists".
    console.error("[actions/auth] requestPasswordReset", err);
  }

  return { ok: true };
}

export async function resetPassword(input: {
  token: string;
  password: string;
}): Promise<ActionResult> {
  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { token, password } = parsed.data;

  try {
    // The stored primary key is the digest, so the link the user clicked has to
    // be hashed before it can find its row.
    const tokenHash = hashResetToken(token);
    const row = await db.passwordResetToken.findUnique({
      where: { token: tokenHash },
    });
    if (!row || row.expires < new Date()) {
      // Expired tokens are worth clearing out while we are here.
      if (row) await db.passwordResetToken.delete({ where: { token: tokenHash } });
      return { ok: false, error: "This reset link has expired or already been used" };
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);

    await db.$transaction(async (tx) => {
      // Claim by deletion before changing the password. Of two concurrent
      // submits only one can delete the token; the loser rolls back without
      // overwriting the winner's password.
      const claimed = await tx.passwordResetToken.deleteMany({
        where: { token: tokenHash, expires: { gt: new Date() } },
      });
      if (claimed.count === 0) {
        throw new AccessError("This reset link has expired or already been used");
      }

      await tx.user.update({
        where: { id: row.userId },
        data: {
          passwordHash,
          tokenVersion: { increment: 1 },
        },
      });
      await tx.passwordResetToken.deleteMany({ where: { userId: row.userId } });
    });

    return { ok: true };
  } catch (err) {
    return fail(err, "Could not reset your password");
  }
}
