import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe half of the auth setup: no Prisma, no bcrypt, so it can run in
 * middleware. The Credentials provider lives in auth.ts (Node runtime only).
 *
 * The `jwt` callback here is deliberately DB-free, which means it cannot tell a
 * revoked token from a live one — checking `User.tokenVersion` needs a query.
 * auth.ts overrides this callback with the version that does check, so the proxy
 * still treats a revoked session as signed in for exactly as long as it takes
 * the request to reach a server component or server action, where `auth()` from
 * auth.ts runs and refuses it. The proxy only decides *where to route*; every
 * read and write is authorized in the Node runtime through src/lib/access.ts,
 * so nothing is served off the back of that gap.
 */
export const authConfig = {
  pages: {
    signIn: "/login",
  },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) token.uid = user.id;
      return token;
    },
    session({ session, token }) {
      if (token.uid && session.user) {
        session.user.id = token.uid as string;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
