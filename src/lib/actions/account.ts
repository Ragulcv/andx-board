"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, requireViewer } from "@/lib/access";

export type ActionResult = { ok: true } | { ok: false; error: string };

// Matches the cost used when accounts are created in actions/auth.ts.
const BCRYPT_COST = 12;

function fail(err: unknown, fallback: string): { ok: false; error: string } {
  if (err instanceof AccessError) return { ok: false, error: err.message };
  console.error("[actions/account]", err);
  return { ok: false, error: fallback };
}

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

const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(80),
  username: usernameSchema,
  // An empty field means "remove the avatar", so normalise it to null rather
  // than failing URL validation on "".
  avatarUrl: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .refine(
      (v) => v === null || z.url().safeParse(v).success,
      "Enter a valid image URL",
    ),
});

const passwordSchema = z.object({
  current: z.string().min(1, "Enter your current password"),
  next: z.string().min(8, "Password must be at least 8 characters"),
});

export async function updateProfile(input: {
  name: string;
  username: string;
  avatarUrl: string | null;
}): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { name, username, avatarUrl } = parsed.data;

  try {
    const viewer = await requireViewer();

    // Username is globally unique; check first so the user gets a field-level
    // message instead of an opaque constraint error.
    const taken = await db.user.findFirst({
      where: { username, NOT: { id: viewer.id } },
      select: { id: true },
    });
    if (taken) return { ok: false, error: "That username is taken" };

    // Scoped to the viewer's own id — the form never sends a user id.
    await db.user.update({
      where: { id: viewer.id },
      data: { name, username, avatarUrl },
    });

    // Name and avatar are rendered by the shell, not just this page.
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err, "Could not save your profile");
  }
}

export async function changePassword(input: {
  current: string;
  next: string;
}): Promise<ActionResult> {
  const parsed = passwordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { current, next } = parsed.data;

  try {
    const viewer = await requireViewer();

    const user = await db.user.findUnique({
      where: { id: viewer.id },
      select: { passwordHash: true },
    });
    if (!user?.passwordHash) {
      return { ok: false, error: "This account has no password set" };
    }

    // Proving knowledge of the current password is what stops a hijacked session
    // from locking the real owner out.
    const valid = await bcrypt.compare(current, user.passwordHash);
    if (!valid) return { ok: false, error: "That is not your current password" };

    if (await bcrypt.compare(next, user.passwordHash)) {
      return { ok: false, error: "Choose a password you have not used here" };
    }

    const passwordHash = await bcrypt.hash(next, BCRYPT_COST);
    await db.$transaction([
      db.user.update({
        where: { id: viewer.id },
        data: {
          passwordHash,
          // Sessions are JWTs, so there are no session rows to delete: the token
          // itself carries the version it was minted with and stops validating
          // once this moves past it. Without the bump, a session someone else
          // still holds keeps working after the change made to lock them out —
          // which is the main reason people change a password at all. The change
          // takes effect within the revalidation window in src/lib/auth.ts.
          tokenVersion: { increment: 1 },
        },
      }),
      // Any outstanding reset link is a second door to the old account state.
      db.passwordResetToken.deleteMany({ where: { userId: viewer.id } }),
    ]);

    return { ok: true };
  } catch (err) {
    return fail(err, "Could not change your password");
  }
}
