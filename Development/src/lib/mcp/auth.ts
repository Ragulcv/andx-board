import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import type { Viewer } from "@/lib/access";

const TOKEN_PATTERN = /^andx_mcp_[A-Za-z0-9_-]{43}$/;
const LAST_USED_WRITE_INTERVAL_MS = 5 * 60 * 1000;

export async function authenticateMcpRequest(request: Request): Promise<Viewer | null> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return null;

  const token = authorization.slice("Bearer ".length).trim();
  if (!TOKEN_PATTERN.test(token)) return null;

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const now = new Date();
  const apiToken = await db.apiToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      orgId: true,
      lastUsedAt: true,
      expiresAt: true,
      revokedAt: true,
      user: {
        select: { id: true, email: true, name: true, onboardedAt: true },
      },
      org: { select: { name: true } },
    },
  });
  if (
    !apiToken ||
    apiToken.revokedAt ||
    (apiToken.expiresAt && apiToken.expiresAt <= now)
  ) {
    return null;
  }

  const membership = await db.membership.findUnique({
    where: {
      userId_orgId: { userId: apiToken.userId, orgId: apiToken.orgId },
    },
    select: { role: true },
  });
  if (!membership) return null;

  if (
    !apiToken.lastUsedAt ||
    now.getTime() - apiToken.lastUsedAt.getTime() >= LAST_USED_WRITE_INTERVAL_MS
  ) {
    await db.apiToken.updateMany({
      where: { id: apiToken.id, revokedAt: null },
      data: { lastUsedAt: now },
    });
  }

  return {
    id: apiToken.user.id,
    email: apiToken.user.email,
    name: apiToken.user.name,
    orgId: apiToken.orgId,
    orgName: apiToken.org.name,
    orgRole: membership.role,
    onboardedAt: apiToken.user.onboardedAt,
  };
}
