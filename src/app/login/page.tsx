import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in — AndX Board" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  // Moved off the edge deliberately (see src/proxy.ts): only the Node runtime
  // can tell a live session from one revoked by a password change, and sending
  // a revoked session to "/" only bounced it back here forever.
  const session = await auth();
  if (session?.user?.id) redirect("/");

  const { callbackUrl } = await searchParams;
  const raw = Array.isArray(callbackUrl) ? callbackUrl[0] : callbackUrl;
  // Only same-origin relative paths, so ?callbackUrl= cannot be used as an
  // open redirect to another site.
  const target = raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";

  return (
    <AuthShell title="Sign in" subtitle="AndX Board is invite only.">
      <LoginForm callbackUrl={target} />
    </AuthShell>
  );
}
