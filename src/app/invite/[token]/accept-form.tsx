"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { acceptInvite } from "@/lib/actions/auth";
import {
  buttonClass,
  FormError,
  inputClass,
  labelClass,
  Spinner,
} from "@/components/auth/AuthShell";

export function AcceptInviteForm({ token }: { token: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    username: "",
    password: "",
    confirm: "",
  });

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!form.name.trim()) return setError("Enter your name");
    if (!form.username.trim()) return setError("Pick a username");
    if (form.password.length < 8)
      return setError("Password must be at least 8 characters");
    if (form.password !== form.confirm)
      return setError("Those passwords do not match");

    startTransition(async () => {
      const result = await acceptInvite({
        token,
        name: form.name.trim(),
        username: form.username.trim(),
        password: form.password,
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      // The account exists but there is no session yet; sign in silently so the
      // tour opens as them rather than bouncing through /login.
      const { signIn } = await import("next-auth/react");
      await signIn("credentials", {
        identifier: form.username.trim(),
        password: form.password,
        redirect: false,
      });

      router.replace("/onboarding");
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="name">
          Full name
        </label>
        <input
          id="name"
          type="text"
          autoComplete="name"
          autoFocus
          className={inputClass}
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          disabled={pending}
        />
      </div>

      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="username">
          Username
        </label>
        <input
          id="username"
          type="text"
          autoComplete="username"
          className={inputClass}
          value={form.username}
          onChange={(e) => set("username", e.target.value)}
          disabled={pending}
        />
        <p className="text-xs text-text-3">
          Letters, numbers, dots, dashes and underscores.
        </p>
      </div>

      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          className={inputClass}
          value={form.password}
          onChange={(e) => set("password", e.target.value)}
          disabled={pending}
        />
        <p className="text-xs text-text-3">At least 8 characters.</p>
      </div>

      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="confirm">
          Confirm password
        </label>
        <input
          id="confirm"
          type="password"
          autoComplete="new-password"
          className={inputClass}
          value={form.confirm}
          onChange={(e) => set("confirm", e.target.value)}
          disabled={pending}
        />
      </div>

      <FormError message={error} />

      <button type="submit" className={buttonClass} disabled={pending}>
        {pending ? <Spinner /> : null}
        {pending ? "Creating account" : "Create account"}
      </button>
    </form>
  );
}
