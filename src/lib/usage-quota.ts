import { db } from "@/lib/db";
import { AccessError } from "@/lib/access";

type Quota = { limit: number; windowMs: number; label: string };

/** Atomically spend one unit from a database-backed, cross-instance quota. */
export async function consumeUsageQuota(key: string, quota: Quota): Promise<void> {
  const now = Date.now();
  const windowStart = new Date(Math.floor(now / quota.windowMs) * quota.windowMs);
  const expiresAt = new Date(windowStart.getTime() + quota.windowMs * 2);

  const row = await db.usageWindow.upsert({
    where: { key_windowStart: { key, windowStart } },
    create: { key, windowStart, expiresAt },
    update: { count: { increment: 1 }, expiresAt },
    select: { count: true },
  });
  if (row.count > quota.limit) {
    throw new AccessError(`${quota.label} limit reached. Try again later.`);
  }

  // Opportunistic cleanup keeps the table bounded without a cron dependency.
  if (Math.random() < 0.02) {
    void db.usageWindow.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
  }
}

export const AI_HOURLY = { limit: 30, windowMs: 60 * 60 * 1000, label: "AI request" } as const;
export const AUDIO_HOURLY = { limit: 10, windowMs: 60 * 60 * 1000, label: "Transcription" } as const;
