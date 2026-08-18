import fs from "node:fs";
import path from "node:path";
import { request, type APIRequestContext, type APIResponse } from "@playwright/test";

export const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3100";

/**
 * A signed-in HTTP session.
 *
 * Sign-in goes through the real NextAuth credentials callback rather than a
 * forged cookie, so the suite exercises the same token the browser would get.
 */
export async function signIn(identifier: string, password: string): Promise<APIRequestContext> {
  const ctx = await request.newContext({ baseURL: BASE });

  // Retried because the first request to a cold dev server can time out while
  // the route compiles, and a flaky sign-in would look like a failed assertion.
  for (let attempt = 0; attempt < 3; attempt++) {
    const csrf = await (await ctx.get("/api/auth/csrf")).json();
    await ctx.post("/api/auth/callback/credentials", {
      form: {
        identifier,
        password,
        csrfToken: csrf.csrfToken,
        callbackUrl: `${BASE}/`,
        json: "true",
      },
      maxRedirects: 0,
    });

    const { cookies } = await ctx.storageState();
    if (cookies.some((c) => c.name.includes("session-token"))) return ctx;
  }

  await ctx.dispose();
  throw new Error(`sign-in failed for ${identifier}`);
}

/**
 * Server-action IDs are content hashes Next generates at compile time, so they
 * cannot be hardcoded. Next writes the mapping to its own manifest; read it back
 * to call an action by its source name.
 *
 * The dev manifest is filled in lazily per compiled route, which is why the
 * suite warms every route before reading it.
 */
export function actionIds(root = process.cwd()): Record<string, string> {
  // Exactly one manifest, never a merge: `next dev` and `next build` hash action
  // ids differently, so mixing them would send ids the running server rejects as
  // "not found" and a test would pass for the wrong reason.
  const dev = path.join(root, ".next/dev/server/server-reference-manifest.json");
  const built = path.join(root, ".next/server/server-reference-manifest.json");
  const manifestPath = fs.existsSync(dev) ? dev : built;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
    node?: Record<string, { filename: string; exportedName: string }>;
  };

  const table: Record<string, string> = {};
  for (const [id, entry] of Object.entries(manifest.node ?? {})) {
    const source = entry.filename.replace("src/lib/actions/", "").replace(/\.ts$/, "");
    table[`${source}.${entry.exportedName}`] = id;
  }
  return table;
}

/**
 * Invoke a server action over HTTP exactly as the client bundle would: a POST to
 * a route that hosts the action, carrying the action id in `Next-Action`.
 *
 * This is the attack surface an authorization test has to cover — the UI never
 * offers these ids, but nothing stops a caller from sending them.
 */
export async function callAction(
  ctx: APIRequestContext,
  route: string,
  actionId: string,
  args: unknown[],
): Promise<{ status: number; body: string }> {
  const res: APIResponse = await ctx.post(route, {
    headers: {
      "Next-Action": actionId,
      "content-type": "text/plain;charset=UTF-8",
    },
    data: JSON.stringify(args),
    maxRedirects: 0,
  });
  return { status: res.status(), body: await res.text() };
}
