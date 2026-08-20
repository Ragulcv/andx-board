import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import { PrismaClient } from "@/generated/prisma";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  pgPool?: Pool;
};

/**
 * An explicit pool rather than handing PrismaPg a bare connection string.
 *
 * Two reasons, both learned from real failures:
 *
 *  1. Idle sockets get dropped underneath us — the local `prisma dev` proxy does
 *     it, and so do Neon and most poolers. Without a client-side idle timeout,
 *     the pool cheerfully hands back a dead socket and the first query of a
 *     request fails with P1017 "Server has closed the connection". Expiring our
 *     own connections first means we never hold one long enough to be reaped.
 *  2. A pool with no "error" listener crashes the process when an idle client
 *     errors, because `pg` emits it on the pool as an unhandled event.
 *
 * `max` is deliberately below the dev proxy's 10-connection ceiling so seeds,
 * migrations and scripts can still connect while the dev server is running.
 */
function createPool() {
  if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required in production");
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.NODE_ENV === "production" ? 10 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    allowExitOnIdle: process.env.NODE_ENV !== "production",
  });

  // Without this, an idle-client error is an unhandled 'error' event and takes
  // the process down. Losing an idle connection is recoverable; log and move on.
  pool.on("error", (err) => {
    console.error("postgres pool error (idle client)", err.message);
  });

  return pool;
}

const pool = globalForPrisma.pgPool ?? createPool();
const adapter = new PrismaPg(pool);

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

// Reuse both across hot reloads so dev doesn't exhaust the connection pool.
if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.pgPool = pool;
}
