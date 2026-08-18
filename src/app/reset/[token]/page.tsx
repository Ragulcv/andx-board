import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Reset password — AndX Board" };

export default async function ResetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  // The token is checked when the form is submitted rather than here: a
  // validity probe on page load would let anyone test tokens with a GET.
  return (
    <AuthShell title="Set a new password">
      <ResetForm token={token} />
    </AuthShell>
  );
}
