"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { AccessError, requireViewer } from "@/lib/access";

export type ActionResult = { ok: true } | { ok: false; error: string };

function fail(err: unknown, fallback: string): { ok: false; error: string } {
  if (err instanceof AccessError) return { ok: false, error: err.message };
  console.error("[actions/notifications]", err);
  return { ok: false, error: fallback };
}

/**
 * Notifications are per-user, so every write here filters on the viewer's own id.
 * A notification id from the client proves nothing about who it belongs to.
 */
export async function markRead(input: { id: string }): Promise<ActionResult> {
  const parsed = z.object({ id: z.string().min(1) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid notification" };

  try {
    const viewer = await requireViewer();

    // updateMany rather than update: a where clause on both id and userId means a
    // foreign id simply matches nothing instead of throwing (or worse, updating).
    const result = await db.notification.updateMany({
      where: { id: parsed.data.id, userId: viewer.id, readAt: null },
      data: { readAt: new Date() },
    });
    // Already-read rows count zero and that is fine; only a genuinely missing row
    // is worth reporting, and we cannot tell the two apart without leaking.
    if (result.count === 0) {
      const exists = await db.notification.count({
        where: { id: parsed.data.id, userId: viewer.id },
      });
      if (exists === 0) return { ok: false, error: "Notification not found" };
    }

    revalidatePath("/my");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err, "Could not update that notification");
  }
}

export async function markAllRead(): Promise<ActionResult> {
  try {
    const viewer = await requireViewer();

    await db.notification.updateMany({
      where: { userId: viewer.id, readAt: null },
      data: { readAt: new Date() },
    });

    // The sidebar badge lives in the layout, so it needs invalidating too.
    revalidatePath("/my");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return fail(err, "Could not mark those as read");
  }
}
