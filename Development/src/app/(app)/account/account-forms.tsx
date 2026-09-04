"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Avatar, Button, Input, useToast } from "@/components/ui";
import {
  changePassword,
  createApiToken,
  revokeApiToken,
  updateProfile,
} from "@/lib/actions/account";

export type AccountProfile = {
  name: string;
  username: string;
  avatarUrl: string;
  email: string;
};

export type ApiTokenSummary = {
  id: string;
  name: string;
  tokenPrefix: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export function AccountForms({
  profile,
  apiTokens,
}: {
  profile: AccountProfile;
  apiTokens: ApiTokenSummary[];
}) {
  return (
    <div className="space-y-8">
      <ProfileForm profile={profile} />
      <McpAccess apiTokens={apiTokens} />
      <PasswordForm />
    </div>
  );
}

function McpAccess({ apiTokens }: { apiTokens: ApiTokenSummary[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("My terminal");
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const activeTokens = apiTokens.filter((token) => !token.revokedAt);

  function create() {
    setError(null);
    startTransition(async () => {
      const result = await createApiToken({ name, expiresInDays: 90 });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreatedToken(result.data.token);
      toast("MCP token created", { variant: "success" });
      router.refresh();
    });
  }

  function revoke(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await revokeApiToken({ id });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("MCP token revoked", { variant: "success" });
      router.refresh();
    });
  }

  async function copyToken() {
    if (!createdToken) return;
    await navigator.clipboard.writeText(createdToken);
    toast("Token copied", { variant: "success" });
  }

  return (
    <Card
      title="Terminal access (MCP)"
      description="Create a personal token for Codex or Claude Code. It has your board permissions and expires after 90 days."
    >
      <div className="space-y-5">
        <div className="flex items-end gap-2">
          <Input
            label="Connection name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Work MacBook"
            containerClassName="flex-1"
            maxLength={80}
          />
          <Button variant="primary" onClick={create} loading={pending} disabled={!name.trim()}>
            Create token
          </Button>
        </div>

        {createdToken ? (
          <div className="rounded-lg border border-accent/40 bg-accent-soft p-4">
            <p className="text-xs font-semibold">Copy this token now</p>
            <p className="mt-1 text-xs text-text-2">
              It is shown only once. Store it in your shell or secret manager, never in Git.
            </p>
            <code className="mt-3 block overflow-x-auto rounded bg-bg px-3 py-2 text-xs">
              {createdToken}
            </code>
            <Button className="mt-3" size="sm" onClick={copyToken}>
              Copy token
            </Button>
          </div>
        ) : null}

        <div className="rounded-lg border border-border bg-bg p-4 text-xs text-text-2">
          <p className="font-medium text-text">Endpoint</p>
          <code className="mt-2 block overflow-x-auto">https://andx-board.vercel.app/api/mcp</code>
          <p className="mt-3">
            Put the token in <code>ANDX_MCP_TOKEN</code>, then follow the Codex or Claude Code
            setup in the MCP guide linked from the repository.
          </p>
        </div>

        {activeTokens.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {activeTokens.map((token) => (
              <li key={token.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{token.name}</p>
                  <p className="mt-0.5 text-xs text-text-3">
                    {token.tokenPrefix} · expires {token.expiresAt ? new Date(token.expiresAt).toLocaleDateString() : "never"}
                    {token.lastUsedAt ? ` · used ${new Date(token.lastUsedAt).toLocaleDateString()}` : " · never used"}
                  </p>
                </div>
                <Button className="w-full sm:w-auto" size="sm" variant="danger" onClick={() => revoke(token.id)} disabled={pending}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-text-3">No active terminal connections.</p>
        )}

        {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
      </div>
    </Card>
  );
}

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface p-5">
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mt-1 text-xs text-text-2">{description}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function ProfileForm({ profile }: { profile: AccountProfile }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({
    name: profile.name,
    username: profile.username,
    avatarUrl: profile.avatarUrl,
  });
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      const result = await updateProfile({
        name: form.name.trim(),
        username: form.username.trim(),
        avatarUrl: form.avatarUrl.trim() === "" ? null : form.avatarUrl.trim(),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast("Profile saved", { variant: "success" });
      // The sidebar renders the same name and avatar.
      router.refresh();
    });
  }

  return (
    <Card title="Profile" description="How you appear across the board.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="flex items-center gap-3">
          <Avatar
            name={form.name || profile.email}
            email={profile.email}
            src={form.avatarUrl || null}
            size="md"
          />
          <p className="text-xs text-text-3">
            Initials are used until an avatar URL is set.
          </p>
        </div>

        <Input
          label="Display name"
          value={form.name}
          onChange={(e) => set("name", e.target.value)}
          autoComplete="name"
          required
        />

        <Input
          label="Username"
          value={form.username}
          onChange={(e) => set("username", e.target.value)}
          autoComplete="username"
          hint="Letters, numbers, dots, dashes and underscores. Used to sign in."
          required
        />

        <Input
          label="Avatar URL"
          type="url"
          value={form.avatarUrl}
          onChange={(e) => set("avatarUrl", e.target.value)}
          placeholder="https://"
          hint="Leave empty to fall back to initials."
        />

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="primary" loading={pending}>
          Save profile
        </Button>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    // Checked here as well as on the server so the mismatch never costs a round trip.
    if (form.next.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    if (form.next !== form.confirm) {
      setError("Those passwords do not match");
      return;
    }

    startTransition(async () => {
      const result = await changePassword({
        current: form.current,
        next: form.next,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setForm({ current: "", next: "", confirm: "" });
      toast("Password changed", { variant: "success" });
    });
  }

  return (
    <Card
      title="Password"
      description="Changing it also invalidates any outstanding reset link."
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Input
          label="Current password"
          type="password"
          value={form.current}
          onChange={(e) => set("current", e.target.value)}
          autoComplete="current-password"
          required
        />
        <Input
          label="New password"
          type="password"
          value={form.next}
          onChange={(e) => set("next", e.target.value)}
          autoComplete="new-password"
          hint="At least 8 characters."
          required
        />
        <Input
          label="Confirm new password"
          type="password"
          value={form.confirm}
          onChange={(e) => set("confirm", e.target.value)}
          autoComplete="new-password"
          required
        />

        {error ? (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        ) : null}

        <Button type="submit" variant="primary" loading={pending}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
