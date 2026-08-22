import type { DefaultSession } from "next-auth";

/**
 * `session.user.id` is populated by the jwt/session callbacks in auth.config.ts,
 * but NextAuth's stock `Session` type does not know about it. Everything in
 * src/lib/access.ts reads it, so it has to be a non-optional string here rather
 * than a cast at each call site.
 */
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    /** Mirror of the user id; the session callback copies it onto session.user.id. */
    uid?: string;
  }
}

export {};
