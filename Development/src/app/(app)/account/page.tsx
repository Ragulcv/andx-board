import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/access";
import { AccountForms } from "./account-forms";

export const metadata = { title: "Account" };

const ORG_ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Admin",
  MEMBER: "Member",
};

export default async function AccountPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // getViewer carries only what authorization needs; the profile fields come
  // from the user row, read by the viewer's own id.
  const [user, apiTokens] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: viewer.id },
      select: { name: true, username: true, avatarUrl: true, email: true },
    }),
    db.apiToken.findMany({
      where: { userId: viewer.id, orgId: viewer.orgId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        createdAt: true,
        expiresAt: true,
        lastUsedAt: true,
        revokedAt: true,
      },
    }),
  ]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-8 lg:px-8">
      <header className="mb-8">
        <h1 className="text-xl font-semibold">Account</h1>
        <p className="mt-1 text-sm text-text-2">
          {user.email} · {ORG_ROLE_LABEL[viewer.orgRole] ?? viewer.orgRole}
        </p>
      </header>

      <AccountForms
        profile={{
          name: user.name ?? "",
          username: user.username ?? "",
          avatarUrl: user.avatarUrl ?? "",
          email: user.email,
        }}
        apiTokens={apiTokens.map((token) => ({
          ...token,
          createdAt: token.createdAt.toISOString(),
          expiresAt: token.expiresAt?.toISOString() ?? null,
          lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
          revokedAt: token.revokedAt?.toISOString() ?? null,
        }))}
      />
    </div>
  );
}
