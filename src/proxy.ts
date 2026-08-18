import NextAuth from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth.config";

/**
 * Next.js 16 renamed `middleware` to `proxy`.
 *
 * This deliberately builds NextAuth from `auth.config.ts` and not `auth.ts`:
 * the latter pulls in bcrypt and the Prisma client, which are far too heavy to
 * sit in front of every request (and cannot run on the edge at all). The JWT
 * strategy means the session can be read from the cookie without a DB round
 * trip, so the config half is all this needs.
 */
const { auth } = NextAuth(authConfig);

/**
 * The app is invite-only: everything is private except the handful of screens a
 * signed-out person legitimately needs. Listed as an allowlist rather than a
 * denylist so a new route is protected by default.
 */
const PUBLIC_PREFIXES = [
  "/login",
  "/invite",
  "/forgot",
  "/reset",
  "/api/auth",
];

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * The origin the browser actually asked for.
 *
 * NextAuth's `auth()` wrapper rewrites the request URL to `AUTH_URL` when that
 * variable is set, so `req.nextUrl.origin` can name a different host or port
 * than the one serving this request — a redirect built from it would bounce the
 * user off the origin they are on. The Host header is the truth here; behind a
 * proxy the forwarded pair is.
 */
function requestOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return req.nextUrl.origin;
  const proto =
    req.headers.get("x-forwarded-proto") ??
    req.nextUrl.protocol.replace(":", "");
  return `${proto}://${host}`;
}

export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const origin = requestOrigin(req);

  if (isPublic(pathname)) {
    // "A signed-in user landing on /login has nothing to do there" is decided by
    // the login page itself, not here.
    //
    // From the edge, "signed in" only means the session cookie decrypts. It
    // cannot mean more: checking `User.tokenVersion` — which is how a password
    // change revokes other sessions — needs Prisma, and Prisma cannot run in
    // front of every request. Bouncing /login to "/" on that weaker signal put a
    // revoked session in an infinite redirect: the app shell checks properly,
    // finds no viewer and sends it to /login, which sent it straight back.
    // Deciding it one runtime later costs nothing (only a request that carries a
    // cookie does any work) and the answer is the real one.
    return NextResponse.next();
  }

  if (!req.auth) {
    const login = new URL("/login", origin);
    // Preserve where they were headed so login can send them back.
    login.searchParams.set("callbackUrl", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    // Everything except Next internals, the favicon, and static asset files.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico|woff|woff2|ttf|otf)$).*)",
  ],
};
