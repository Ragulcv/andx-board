import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/AuthShell";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Forgot password — AndX Board" };

export default function ForgotPage() {
  return (
    <AuthShell
      title="Forgot password"
      subtitle="We'll email you a link to set a new one."
    >
      <ForgotForm />
    </AuthShell>
  );
}
