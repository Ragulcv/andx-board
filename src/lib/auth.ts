import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { authConfig } from "@/lib/auth.config";
import { db } from "@/lib/db";
import { clearRateLimit, clientIp, hitRateLimit } from "@/lib/rate-limit";

if (process.env.NODE_ENV === "production" && !process.env.AUTH_SECRET) {
  throw new Error("AUTH_SECRET is required in production");
}

const credentialsSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

/**
 * Five wrong answers in fifteen minutes and this identifier (and this address)
 * stop being served. Two buckets rather than one because the two attacks look
 * different: password spraying is one IP against many accounts, credential
 * stuffing is many IPs against one account, and either bucket alone misses one
 * of them. See src/lib/rate-limit.ts for what in-memory counters are honestly
 * worth — this is a brake, not a wall.
 */
const LOGIN_LIMIT = { limit: 5, windowMs: 15 * 60 * 1000 } as const;

// Comparing against a real cost-12 hash even when an identifier is unknown
// keeps account existence out of the endpoint's response time.
const DUMMY_PASSWORD_HASH =
  "$2b$12$O6ARMfUrwkneHu40lSD9XOgunr8MxUCFO1NvFgKhrai2O3od50TpK";

/**
 * How long a stamped JWT is trusted before its `tokenVersion` is re-checked.
 *
 * The `jwt` callback runs on *every* request, so verifying the version against
 * the database unconditionally would put a query in front of every page view and
 * every server action. The deal instead: a token carries the version it was
 * minted with plus the time it was last verified, and is re-verified at most
 * once a minute. The cost is a revocation window — a session revoked by a
 * password change can survive up to this long. That is the tradeoff, taken
 * deliberately: a minute of exposure is worth not paying a round trip per
 * request, and it is still bounded, which "JWTs are valid until they expire"
 * was not.
 */
const REVALIDATE_MS = 60_000;

/**
 * Second half of that deal. `auth()` called from a server component cannot set
 * cookies — next-auth drops the refreshed session cookie on the RSC path — so
 * the `checkedAt` we write into the token frequently never makes it back to the
 * browser, and the token would look stale again on the very next request. This
 * process-local cache is what actually delivers the "at most one lookup per user
 * per minute" promise; the in-token timestamp is what carries it across
 * instances and restarts. Same staleness bound, so they cannot disagree.
 */
const versionCache = new Map<string, { version: number | null; readAt: number }>();

/**
 * Current token version for a user, or null if the user no longer exists.
 * Cached for REVALIDATE_MS; see the comment above.
 */
async function readTokenVersion(userId: string): Promise<number | null> {
  const now = Date.now();
  const cached = versionCache.get(userId);
  if (cached && now - cached.readAt < REVALIDATE_MS) return cached.version;

  const row = await db.user.findUnique({
    where: { id: userId },
    select: { tokenVersion: true },
  });
  const version = row?.tokenVersion ?? null;
  versionCache.set(userId, { version, readAt: now });
  return version;
}

/** JWT claims are `unknown`; read them through these rather than casting. */
function numberClaim(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringClaim(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        identifier: { label: "Email or username" },
        password: { label: "Password", type: "password" },
      },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const { password } = parsed.data;
        const identifier = parsed.data.identifier.toLowerCase();

        const ip = clientIp(request);
        const keys = [
          `login:id:${identifier}`,
          ...(ip ? [`login:ip:${ip}`] : []),
        ];

        // Counted and checked *before* the bcrypt compare. Cost 12 is roughly a
        // quarter second of CPU per guess, so an unthrottled attacker exhausts
        // the server long before they exhaust the keyspace; refusing early is
        // what keeps the endpoint from being its own denial-of-service lever.
        const verdicts = keys.map((key) => hitRateLimit(key, LOGIN_LIMIT));
        if (verdicts.some((v) => v.limited)) return null;

        const user = await db.user.findFirst({
          where: {
            OR: [{ email: identifier }, { username: identifier }],
          },
        });
        const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
        if (!user?.passwordHash || !ok) return null;

        // A correct password clears the counters, so someone who fumbled their
        // password twice is not left half-locked-out for the next quarter hour.
        for (const key of keys) clearRateLimit(key);

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    /**
     * Overrides the edge-safe callback in auth.config.ts with the half that can
     * reach the database. Returning null invalidates the session: @auth/core
     * drops the session cookie and `auth()` resolves to null, which is what
     * makes a password change actually end other sessions.
     */
    async jwt({ token, user }) {
      // Sign-in. Stamp the version the token is being minted against, so every
      // later request has something to compare with.
      if (user) {
        const uid = stringClaim(user.id);
        if (!uid) return null;
        const version = await readTokenVersion(uid);
        if (version === null) return null;

        token.uid = uid;
        token.tv = version;
        token.checkedAt = Date.now();
        return token;
      }

      const uid = stringClaim(token.uid);
      const stamped = numberClaim(token.tv);
      // No stamp means the token predates this check (it was minted before this
      // shipped, or by the edge config). It cannot be verified, so it is not
      // trusted — those users sign in once more and get a stamped token.
      if (!uid || stamped === null) return null;

      const checkedAt = numberClaim(token.checkedAt) ?? 0;
      if (Date.now() - checkedAt < REVALIDATE_MS) return token;

      const current = await readTokenVersion(uid);
      // Null means the account is gone; a mismatch means the password changed
      // after this token was minted. Either way the session is over.
      if (current === null || current !== stamped) return null;

      token.checkedAt = Date.now();
      return token;
    },
  },
});
