"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, requireViewer } from "@/lib/access";
import { resolveTrack } from "@/lib/onboarding";

/**
 * Onboarding writes are always about the caller's own progress row — there is no
 * user id in the input on purpose, so one person can never advance another's tour.
 */
export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(err: unknown, fallback: string): { ok: false; error: string } {
  if (err instanceof AccessError) return { ok: false, error: err.message };
  console.error("[actions/onboarding]", err);
  return { ok: false, error: fallback };
}

// Answers are a small bag of tap-sized choices: a single value or a list of them.
// Bounded here rather than trusted, because it lands in a Json column.
const answerValue = z.union([
  z.string().max(200),
  z.array(z.string().max(200)).max(50),
]);

const answersSchema = z.record(z.string().min(1).max(60), answerValue);

const saveStepSchema = z.object({
  stepId: z.string().trim().min(1).max(60),
  answers: answersSchema.optional(),
});

/**
 * Record that a step was seen, and merge in any answers it collected.
 *
 * Upserts because the row is normally created at invite acceptance, but a user
 * seeded outside that flow should still be able to take the tour.
 */
export async function saveOnboardingStep(input: {
  stepId: string;
  answers?: Record<string, string | string[]>;
}): Promise<ActionResult> {
  const parsed = saveStepSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { stepId, answers } = parsed.data;

  try {
    const viewer = await requireViewer();

    const existing = await db.onboardingProgress.findUnique({
      where: { userId: viewer.id },
      select: { completedSteps: true, answers: true },
    });

    // Steps are a set, not a log — revisiting one must not duplicate it.
    const previousSteps = z
      .array(z.string())
      .safeParse(existing?.completedSteps ?? []);
    const steps = new Set(previousSteps.success ? previousSteps.data : []);
    steps.add(stepId);

    const previousAnswers = answersSchema.safeParse(existing?.answers ?? {});
    const mergedAnswers = {
      ...(previousAnswers.success ? previousAnswers.data : {}),
      ...(answers ?? {}),
    };

    await db.onboardingProgress.upsert({
      where: { userId: viewer.id },
      create: {
        userId: viewer.id,
        track: await resolveTrack(viewer),
        completedSteps: [...steps],
        answers: mergedAnswers,
      },
      update: {
        completedSteps: [...steps],
        answers: mergedAnswers,
      },
    });

    return { ok: true };
  } catch (err) {
    return fail(err, "Could not save your progress");
  }
}

/**
 * Finish the tour. `User.onboardedAt` is what AppShell checks, so this is the
 * one write that stops the redirect loop into /onboarding.
 */
export async function completeOnboarding(): Promise<ActionResult> {
  try {
    const viewer = await requireViewer();
    const now = new Date();
    const track = await resolveTrack(viewer);

    await db.$transaction([
      db.user.update({
        where: { id: viewer.id },
        data: { onboardedAt: viewer.onboardedAt ?? now },
      }),
      db.onboardingProgress.upsert({
        where: { userId: viewer.id },
        create: {
          userId: viewer.id,
          track,
          completedAt: now,
        },
        update: { completedAt: now },
      }),
    ]);

    // The shell reads onboardedAt on every signed-in render; drop its cached copy
    // so the redirect back to "/" does not bounce straight into the tour again.
    revalidatePath("/", "layout");

    return { ok: true };
  } catch (err) {
    return fail(err, "Could not finish onboarding");
  }
}
