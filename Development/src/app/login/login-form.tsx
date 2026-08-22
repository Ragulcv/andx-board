"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import {
  buttonClass,
  FormError,
  inputClass,
  labelClass,
  Spinner,
} from "@/components/auth/AuthShell";
import { safeRedirectPath } from "@/lib/safe-redirect";

export function LoginForm({ callbackUrl }: { callbackUrl: string }) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!identifier.trim() || !password) {
      setError("Enter your email or username and your password");
      return;
    }

    setPending(true);
    // redirect:false so a bad password renders inline instead of bouncing to
    // NextAuth's own error page.
    const result = await signIn("credentials", {
      identifier: identifier.trim(),
      password,
      redirect: false,
    });

    if (!result || result.error) {
      setError("That email or password is not right");
      setPending(false);
      return;
    }

    // Recheck at the navigation boundary as defence in depth. Props can be
    // changed by future callers; this component must never become an external
    // redirect primitive on its own.
    router.replace(safeRedirectPath(callbackUrl));
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="identifier">
          Email or username
        </label>
        <input
          id="identifier"
          name="identifier"
          type="text"
          autoComplete="username"
          autoFocus
          className={inputClass}
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          disabled={pending}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between">
          <label className={labelClass} htmlFor="password">
            Password
          </label>
          <Link
            href="/forgot"
            className="text-xs text-text-2 underline-offset-2 hover:text-text hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          className={inputClass}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={pending}
        />
      </div>

      <FormError message={error} />

      <button type="submit" className={buttonClass} disabled={pending}>
        {pending ? <Spinner /> : null}
        {pending ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
