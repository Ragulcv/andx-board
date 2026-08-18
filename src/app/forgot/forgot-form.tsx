"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { requestPasswordReset } from "@/lib/actions/auth";
import {
  buttonClass,
  inputClass,
  labelClass,
  Spinner,
} from "@/components/auth/AuthShell";

export function ForgotForm() {
  const [pending, startTransition] = useTransition();
  const [sent, setSent] = useState(false);
  const [email, setEmail] = useState("");

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      // The action never reports whether the account exists, so there is no
      // error branch to render here — that is the whole point.
      await requestPasswordReset({ email: email.trim() });
      setSent(true);
    });
  }

  if (sent) {
    return (
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-text-2">
          If that email exists, we&apos;ve sent a link. It expires in an hour.
        </p>
        <Link
          href="/login"
          className="inline-block text-sm text-accent underline-offset-2 hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="email">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          autoFocus
          className={inputClass}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={pending}
        />
      </div>

      <button type="submit" className={buttonClass} disabled={pending}>
        {pending ? <Spinner /> : null}
        {pending ? "Sending" : "Send reset link"}
      </button>

      <Link
        href="/login"
        className="block text-center text-xs text-text-2 underline-offset-2 hover:text-text hover:underline"
      >
        Back to sign in
      </Link>
    </form>
  );
}
