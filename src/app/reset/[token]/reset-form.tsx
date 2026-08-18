"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { resetPassword } from "@/lib/actions/auth";
import {
  buttonClass,
  FormError,
  inputClass,
  labelClass,
  Spinner,
} from "@/components/auth/AuthShell";

export function ResetForm({ token }: { token: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 8)
      return setError("Password must be at least 8 characters");
    if (password !== confirm) return setError("Those passwords do not match");

    startTransition(async () => {
      const result = await resetPassword({ token, password });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setDone(true);
    });
  }

  if (done) {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-text-2">
          Your password has been updated.
        </p>
        <Link
          href="/login"
          className="inline-block text-sm text-accent underline-offset-2 hover:underline"
        >
          Sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="password">
          New password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          autoFocus
          className={inputClass}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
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
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          disabled={pending}
        />
      </div>

      <FormError message={error} />

      <button type="submit" className={buttonClass} disabled={pending}>
        {pending ? <Spinner /> : null}
        {pending ? "Saving" : "Set new password"}
      </button>
    </form>
  );
}
