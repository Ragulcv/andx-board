/**
 * A fixed-window rate limiter held in process memory.
 *
 * WHAT THIS IS HONESTLY WORTH
 * ---------------------------
 * This is defence in depth, not a complete solution. The counters live in a Map
 * inside one Node process, so:
 *
 *   - On Vercel (or any serverless/multi-instance host) each instance keeps its
 *     own counters. An attacker whose requests land on N instances gets N times
 *     the budget, and a cold start hands them a clean slate for free.
 *   - Nothing here survives a deploy, a restart or a hot reload.
 *   - It cannot see the traffic that never reaches the app, so it does nothing
 *     for volumetric floods.
 *
 * What it does buy is a hard stop on the naive case that was actually proven
 * against this app: a single client firing wrong passwords or reset requests in
 * a tight loop, unthrottled, with bcrypt cost 12 as the only brake — which made
 * the login endpoint a CPU-exhaustion lever as much as a guessing surface.
 *
 * Real protection at scale belongs one layer up and in shared state: Vercel WAF
 * rate-limit rules in front of the function, and/or Upstash Redis
 * (`@upstash/ratelimit`) so every instance counts against the same window. When
 * that lands, this module should become a thin wrapper over it rather than a
 * second, weaker source of truth.
 *
 * Fixed window rather than sliding: it is one integer and one timestamp per key,
 * it cannot be gamed into more than 2x the limit across a window boundary, and
 * that burst is irrelevant at the limits used here (3-5 attempts).
 */

export type RateLimitOptions = {
  /** Attempts allowed inside one window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitVerdict = {
  /** True once the caller has spent more than `limit` attempts in this window. */
  limited: boolean;
  /** Attempts left after this one. Zero once limited. */
  remaining: number;
  /** Milliseconds until the window resets, for a Retry-After style hint. */
  retryAfterMs: number;
};

type Window = { count: number; resetAt: number };

/**
 * Kept on globalThis for the same reason the Prisma client is: `next dev` swaps
 * module instances on every hot reload, and a limiter that forgets its counters
 * whenever a file is saved cannot be tested, let alone trusted.
 */
const globalForRateLimit = globalThis as unknown as {
  rateLimitWindows?: Map<string, Window>;
};

const windows: Map<string, Window> =
  globalForRateLimit.rateLimitWindows ?? new Map<string, Window>();
globalForRateLimit.rateLimitWindows = windows;

/** How often expired keys are swept out of the Map. */
const SWEEP_INTERVAL_MS = 60_000;

let lastSweptAt = 0;

/**
 * Cleanup is amortized onto calls rather than driven by setInterval on purpose:
 * a timer keeps the event loop alive, is re-registered on every hot reload, and
 * on a serverless instance it either never fires or fires on a frozen instance.
 * Sweeping on use bounds the Map to the keys that are actually being hit.
 */
function sweep(now: number): void {
  if (now - lastSweptAt < SWEEP_INTERVAL_MS) return;
  lastSweptAt = now;
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
}

/**
 * Count one attempt against `key` and report whether the caller is over budget.
 *
 * Call this only for attempts that should count — a failed login, a reset
 * request. A successful login should call `clearRateLimit` so an honest user who
 * mistyped their password a few times is not still half-locked out afterwards.
 */
export function hitRateLimit(
  key: string,
  { limit, windowMs }: RateLimitOptions,
): RateLimitVerdict {
  const now = Date.now();
  sweep(now);

  const existing = windows.get(key);
  const window =
    existing && existing.resetAt > now
      ? existing
      : { count: 0, resetAt: now + windowMs };

  window.count += 1;
  windows.set(key, window);

  return {
    limited: window.count > limit,
    remaining: Math.max(0, limit - window.count),
    retryAfterMs: Math.max(0, window.resetAt - now),
  };
}

/** Forget a key's counter, e.g. after the credentials it guards were accepted. */
export function clearRateLimit(key: string): void {
  windows.delete(key);
}

/**
 * Best-effort client address from a request's proxy headers.
 *
 * Spoofable in principle — anyone can send an `x-forwarded-for` — which is why
 * callers key on this *and* on the identifier being attacked rather than trusting
 * it alone. Behind Vercel the leftmost entry is the real client and the header is
 * rewritten at the edge, so it is trustworthy there.
 */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}
