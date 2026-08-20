# AndX Board — durable handoff

Last updated: 2026-08-20 (Asia/Kolkata)

## Resume here

- Repository: `/Users/ragul/web3 development/Andx Global/andx-board`
- Parent workspace: `/Users/ragul/web3 development/Andx Global`
- Branch: `main`
- Remote: `https://github.com/Ragulcv/andx-board.git`
- HEAD before this work: `419edb1cfe4cdefb45d65bbafb3f4664999dafe5`
- Stack is intentionally unchanged: Next.js 16.3.1, React 19, TypeScript,
  Prisma 7/PostgreSQL, NextAuth, Tailwind, Playwright.
- The working tree contains a large, intentional, **uncommitted** implementation.
  Do not reset, checkout, clean, or discard it. Inspect before overlapping edits.
- No development server was intentionally left running.

The user's goal is to finish the AndX Global organisational project board and
take it live for project management, development, QA, capture, context tracking,
and delivery oversight. The user asked for a multi-agent test/fix loop. Five
specialist audits were completed: security, production, workflow, data/
concurrency, and UI/accessibility.

## What is implemented in the working tree

### Delivery and sprint management

- New `/pulse` Delivery Pulse dashboard and regression suite.
- Planned, active, completed, and cancelled sprint lifecycle.
- One-active-sprint-per-project database constraint.
- Sprint completion reviews and immutable completion-time metric snapshots.
- Sprint cancellation and QA run abandonment flows.
- Attention queue, risk/readiness summaries, and due-date corrections.

### QA and concurrency integrity

- Test results can update only cases selected into the run.
- Run result writes and completion share a PostgreSQL advisory transaction lock.
- Runs cannot complete with untested cases.
- Latest build-quality score uses the latest completed run only.
- Failure-to-bug creation is serialized and transactional.
- Tickets created directly in a Done column receive `closedAt`.
- Capture confirmation atomically claims `PARSED -> CONFIRMING`; replay and
  concurrent submission tests prevent duplicate tickets.
- Password-reset tokens are consumed atomically.

### Projects, tickets, and context

- Project archive provenance (`archivedByAncestor`) preserves independently
  archived children when parents are restored.
- Creation below archived parents is rejected.
- Board rows reconcile changed server data even when ticket IDs are unchanged.
- Ticket Save waits for detail loading, avoiding description/sprint data loss.
- Due dates use end-of-local-calendar-day overdue semantics.
- Context submission is limited to Developer/Lead membership.
- `/context` now shows history and `/context/[submissionId]` shows stored content,
  previous content, analysis, drift, and risks.

### Security and production hardening

- Safe same-origin login callback validation; backslash open redirects rejected.
- Production redirects use configured canonical origin rather than Host headers.
- Unknown-login paths perform dummy bcrypt work to reduce timing enumeration.
- Mail fallback never logs bearer-token HTML; production errors when unconfigured.
- Invite and reset tokens are stored as SHA-256 digests.
- The workflow migration revokes old pending plaintext invite tokens; invitations
  existing before deployment must be reissued.
- Production sample seeding is blocked. Seed reruns no longer overwrite changed
  passwords, and reset no longer deletes shared cross-tenant User rows.
- Required production database/auth/app URL validation was added.
- Security headers and `poweredByHeader: false` were added.
- AI/transcription calls have timeouts and graceful failures.
- Paid AI/transcription operations use durable per-user and per-org database
  quotas (`UsageWindow`).

### UI and accessibility

- Mobile sidebar is an aria-modal navigation dialog with Escape, close button,
  focus containment/restoration, inert background, and scroll lock.
- QA phone-width horizontal overflow fixed.
- QA single-key shortcuts now require Alt and ignore interactive elements.
- Tabs move focus correctly for Home/End.
- Tooltip descriptions attach to their actual triggers.
- Ticket delete confirmation receives focus.
- Tertiary text contrast increased in both themes.
- Current-page navigation state and distinct page titles added.

## Database migrations

Six local migrations are applied and Prisma reports the local database current:

1. `20260818024955_init`
2. `20260818141940_add_token_version`
3. `20260819093000_one_active_sprint_per_project`
4. `20260819160000_workflow_integrity`
5. `20260819173000_usage_and_sprint_cancellation`
6. `20260819180000_project_archive_provenance`

Do not edit already-applied migration contents. Add a new migration for future
schema changes. The schema includes matching declarations for the new TestRun,
Notification, and IngestMessage indexes.

## Verification already completed

- Full Playwright suite: **115 passed, 1 data-dependent skip (116 total)**.
- The skip is an authorization notification test that requires a suitable seeded
  notification row; it is not a failure.
- `npm run build`: passed.
- `npm run lint`: passed.
- `npx tsc --noEmit`: passed.
- `npx prisma validate`: passed.
- `npx prisma migrate status`: 6 migrations, local schema up to date.
- `git diff --check`: passed.
- Failed-test debris was cleaned: one interrupted planned sprint was removed and
  one interrupted smoke QA run was marked abandoned.

Regression files added:

- `e2e/integrity.spec.ts`
- `e2e/accessibility.spec.ts`
- `e2e/security-regressions.spec.ts`
- `e2e/pulse.spec.ts`

Run the full verification from the repository root with:

```bash
npm run lint
npx tsc --noEmit
npx prisma validate
npm run build
npm run test:e2e
git diff --check
```

## Deployment state

- GitHub and Vercel are connected.
- Vercel project: `ragul-vasudevans-projects/andx-board`.
- Public production alias: `https://andx-board.vercel.app`.
- The public alias responded successfully when last checked.
- Existing production deployments are about a day old and **do not contain the
  current uncommitted fixes**.
- Vercel CLI is authenticated locally as `ragul-5824`.
- Production and Preview currently have `DATABASE_URL`, `AUTH_SECRET`,
  `NEXT_PUBLIC_APP_URL`, and `CRON_SECRET` configured.
- Vercel did not list `RESEND_API_KEY`, `EMAIL_FROM`, `OPENROUTER_API_KEY`,
  `OPENROUTER_MODEL`, or `GROQ_API_KEY` in production.
- The repository `.env` points to local PostgreSQL at `127.0.0.1:51214` and a
  localhost app origin. Never upload or commit `.env`.
- `CREDENTIALS.local.md` is local sensitive material. Do not print, commit, or
  copy it into chat/logs.
- The current production database contents, migration level, ownership, backup
  policy, and whether it contains seeded accounts still need explicit verification
  before any migration or credential rotation.

## User input still required before launch

The prior message asked the user for the following, but no choices have been
provided yet:

1. Use `andx-board.vercel.app` immediately or attach a custom domain.
2. Keep/clean the existing production data or launch with a fresh database.
3. Primary owner name/email and the team email/role/project-access matrix.
4. Configure a verified Resend sender and API key for invites/password resets.
5. Decide whether to enable OpenRouter (AI capture/context) and Groq (voice).
6. Explicit approval to migrate production, rotate auth/legacy credentials,
   deploy, and perform live smoke tests.

Do not request secrets in chat. Ask the user to add them directly to Vercel or
another approved secret manager.

Suggested compact reply for the user:

```text
Use existing Vercel URL / custom domain: ...
Keep existing database / use fresh database: ...
Owner: Name <email>
Team and access: ...
Enable email: yes/no
Enable AI and voice: yes/no
Approved to migrate and deploy: yes/no
```

## Exact launch sequence after approval

1. Inspect the diff and preserve all existing user work.
2. Verify the intended production database and establish/confirm a restorable
   backup before migrations.
3. Add/validate production environment variables. Rotate `AUTH_SECRET` before
   first real use if the current value came from the earlier test deployment.
4. Commit and push the reviewed working tree, unless the user explicitly prefers
   a direct Vercel CLI deploy.
5. Run `npx prisma migrate deploy` against the verified production database.
6. Deploy the new production build to Vercel.
7. Verify login, logout, redirects, project access, board writes, QA, capture,
   Pulse, context, invitations, password reset, email delivery, mobile layout,
   and cross-role authorization on the public origin.
8. Rotate all accounts that ever used the shared development seed password.
9. Reissue pending invitations revoked by the token-hardening migration.
10. Record the deployed commit, migration status, URL, and smoke-test result in
    this handoff.

## Known remaining risks/backlog

These are not failures in the 115 passing test paths, but should not be forgotten:

- `npm audit --omit=dev` reports three high advisories through Prisma CLI's
  `@prisma/config -> deepmerge-ts 7.1.5`. Prisma 7.9.1 was the latest version when
  checked and still pinned that package. `npm audit fix --force` proposes a
  breaking Prisma 6.12 downgrade; do not apply it blindly. Track upstream.
- Password/reset throttling outside paid AI quotas is still process-local rather
  than a distributed production limiter. Reset-request timing also has more
  variable work for real accounts because it creates/sends mail.
- A process crash after a capture is claimed can leave it in `CONFIRMING`; an
  operational recovery path/exact-origin constraint would improve exact-once
  guarantees beyond the implemented replay/concurrency protection.
- Historical QA result scoring still reads mutable TestCase metadata such as
  severity; fully immutable history needs case snapshots/versioning.
- Several same-project/cross-org invariants are enforced by application code
  rather than composite database foreign keys.
- Notifications/comments do not have client idempotency keys or a transactional
  email outbox.
- Concurrent context submissions can contend on their predecessor chain.
- Some board/Pulse reads retain 500-row caps and should become paginated/database
  aggregates before very large projects.
- Production operations still lack a readiness endpoint, automated release/
  migration gate, scheduled expired-token cleanup, and explicit monitoring/
  alerting documentation.

## Working-tree safety

All modified and untracked application files shown by `git status` belong to the
current implementation. Do not use `git reset --hard`, `git checkout --`, or
`git clean`. Before deployment, review the complete diff and include new routes,
tests, migrations, and helper modules in the commit.
