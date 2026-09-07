# AndX Board

Development, QA and operations for the AndX Global product suite. A standalone
board in the Jira/ClickUp category with the bloat deliberately left out.

See `BUILD-SPEC.md` for the design contract and what is intentionally not built.

Terminal access through the hosted MCP server is documented in
[`docs/ANDX-MCP.md`](docs/ANDX-MCP.md).
The production setup and go-live checklist is in
[`docs/PRODUCTION-LAUNCH.md`](docs/PRODUCTION-LAUNCH.md).

## Running it locally

```bash
npm install

# Start the local Postgres (keep this running in its own terminal).
npx prisma dev --name andx-board

# In another terminal:
npx prisma migrate dev     # apply migrations
npm run seed               # load the AndX org, people, projects and sample work
npm run dev
```

Then open http://localhost:3000 and sign in with `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` (the development defaults are defined in `prisma/seed.ts`).

`npm run seed` is development-only and idempotent — running it twice produces the
same sample data without overwriting passwords that were changed after bootstrap.
`npm run seed -- --reset` wipes the seeded org first.

> If Prisma reports `ECONNREFUSED`, use `127.0.0.1` instead of `localhost` in
> `DATABASE_URL`. The dev Postgres binds IPv4 only, and Node may resolve
> `localhost` to IPv6.

## Environment

Everything below is optional in development. With no keys set the app still
runs: ticket parsing falls back to heuristics, and email bodies are omitted
rather than written to logs.

| Variable | What it does |
|---|---|
| `DATABASE_URL` | Postgres connection. Point at Neon for production. |
| `AUTH_SECRET` | NextAuth signing key. **Regenerate before deploying**: `openssl rand -base64 32` |
| `NEXT_PUBLIC_APP_URL` | Absolute base URL, used in email links. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Resend delivery for invites, password resets, and ticket assignments. Verify the sender domain first; unset development sends are skipped without logging bearer links. |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | LLM for ticket parsing, meeting-note extraction and CLAUDE.md analysis. |
| `CRON_SECRET` | Protects scheduled jobs. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Bootstrap credentials for the seed. |

## Before deploying

1. Regenerate `AUTH_SECRET`. Never run the sample-data seed against production;
   create accounts through one-time invites and rotate any legacy seeded credentials.
2. Point `DATABASE_URL` at Neon and run `npx prisma migrate deploy`.
3. Set `NEXT_PUBLIC_APP_URL` to the real origin so invite links resolve.
4. Verify a sender domain in Resend and set `RESEND_API_KEY` plus an `EMAIL_FROM`
   address on that domain. Resend's free tier is sufficient for initial team use.

Deploying the workflow-integrity migration revokes legacy pending invites because
older rows stored bearer tokens in plaintext. Reissue any outstanding invites
after deployment; new invite tokens are stored only as SHA-256 digests.

## How it is put together

- **Projects are a tree.** `Project.parentId` plus a materialized `path`, so
  `AndX Global > DeFi Sensei > Tap Trading` is native data rather than a report.
- **Organisation is an operating map.** `/organization` combines owners/admins,
  the nested product tree and direct Lead/Developer/QA assignments. Non-admins
  see only the projects and teammates already available to them.
- **Permissions are two-tier.** An org role (`OWNER`/`ADMIN`/`MEMBER`) decides
  whether you see the whole tree; a project role (`LEAD`/`DEVELOPER`/`QA`/`VIEWER`)
  decides what you can do inside a project. All of it lives in `src/lib/access.ts`,
  and every mutation resolves a client-supplied id back to its project before
  checking access.
- **Severity is not priority.** Severity is how badly something breaks and drives
  the build-quality score; priority is how soon it gets fixed.
- **Test cases are their own entity**, because they are run repeatedly across
  builds while a ticket is done once.
- **One temporary capture pipeline, two inputs.** `IngestMessage.source` is
  `WEB` or `MOM`; rows exist only while a draft is being reviewed.
- **Pull requests ship as a URL and upgrade in place** — the live GitHub fields
  stay null until a GitHub App backfills them by webhook. No migration needed.

## Layout

```
src/lib/          access control, queries, server actions, AI, mail
src/components/   ui/ (primitives) board/ capture/ shell/ onboarding/ auth/
src/app/(app)/    everything behind auth (gets the sidebar)
src/app/          auth screens and /onboarding (no sidebar)
prisma/           schema, migrations, seed
```
