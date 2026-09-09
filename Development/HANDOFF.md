# AndX Board — durable handoff

Last updated: 2026-09-09 (Asia/Kolkata)

## Resume here

- Repository: `/Users/ragul/web3 development/Andx Global/andx-board/Development`
- Parent workspace: `/Users/ragul/web3 development/Andx Global`
- Branch: `main`
- Remote: `https://github.com/Ragulcv/andx-board.git`
- Current release source is the latest `main` commit (`git log -1 --oneline`).
- Stack is intentionally unchanged: Next.js 16.3.1, React 19, TypeScript,
  Prisma 7/PostgreSQL, NextAuth, Tailwind, Playwright.
- The implementation was committed and pushed to `main`. The production release
  described below was built from that code.
- No development server was intentionally left running.

The user's goal is to finish the AndX Global organisational project board and
take it live for project management, development, QA, capture, context tracking,
and delivery oversight. The user asked for a multi-agent test/fix loop. Five
specialist audits were completed: security, production, workflow, data/
concurrency, and UI/accessibility.

## What is implemented in the working tree

### Text-first capture and mobile-browser release (2026-09-04)

- Voice capture was removed end to end: the microphone UI, MediaRecorder code,
  Groq transcription client, server action, quota, onboarding choice, tests, and
  configuration references are gone. Capture remains text-first with heuristic
  parsing when OpenRouter is not configured.
- Resend was already integrated for invitations, password resets, and ticket
  assignment emails. Production still needs a verified sender domain plus
  `RESEND_API_KEY` and `EMAIL_FROM`; secrets must be added directly in Vercel.
- The authenticated shell now reserves a mobile navigation area, supports phone
  safe areas, and uses a wider modal drawer with keyboard focus containment.
- Shared inputs, selects, buttons, tabs, menus, date pickers, and modal controls
  expose phone-sized touch targets. iOS form focus no longer zooms the page.
- Dialogs render as mobile bottom sheets; dense project, team, member, dashboard,
  statistics, filter, and ticket rows reflow rather than overflowing.
- Kanban stays horizontally navigable on phones, with viewport-width snap lanes;
  wide QA tables keep their own internal scrolling.
- `e2e/mobile.spec.ts` covers every primary signed-in route at 390×844, a real
  project board, the navigation drawer, and quick capture.

### Launch cleanup (2026-09-07)

- The Capture page no longer loads or renders a Recent/history section.
- Completed and discarded capture records are deleted immediately; failed and
  empty parses retain nothing, and abandoned review drafts expire after 24 hours.
- Migration `20260907090000_ephemeral_capture_records` clears all legacy
  `IngestMessage` rows and removes the retired voice/history fields, ticket link,
  unused phone identity field, and WhatsApp ingest source.
- MCP remains the supported terminal integration. The obsolete
  `list_capture_history` tool was removed; the other 51 tools remain available,
  including full ticket/project/sprint/QA/context/team operations.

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
- The build-quality screen now publishes the exact score arithmetic, including
  executed-test handling, open-bug penalty, fallback behavior, thresholds, and
  severity weights.

### QA feedback release (2026-08-25)

- New and migrated projects use the six-stage visible workflow: To do, In
  progress, Ready for QA, In QA, Ready for UAT, and Done. The three QA/UAT
  stages intentionally retain the broad `IN_REVIEW` category so existing
  reporting and completion logic remain stable.
- Ticket detail pages expose a permission-aware Status select, so writable
  tickets can move columns without returning to the board.
- Sprint names in planned, active, and completed Delivery Pulse cards navigate
  directly to the corresponding board.
- The final project row opens its action menu upward, and project lists no
  longer clip the Delete action.
- Invitation email delivery and media attachments were reviewed but not presented
  as complete: Resend remains unconfigured, while media uploads require an
  approved object-storage provider and retention/
  size policy rather than storing large binaries in Neon.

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
- AI calls have timeouts and graceful failures.
- Paid AI operations use durable per-user and per-org database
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
- `/organization` is now a dedicated operating map with organisation leadership,
  the complete nested product tree, direct team assignments, and project-role
  chips. Member visibility remains access-scoped.
- All signed-in routes share an immediate loading surface, and sidebar/project
  links expose delayed in-flight feedback during navigation.

### Performance and slow-network reliability

- Vercel functions are pinned to Singapore (`sin1`) beside the Neon Singapore
  database instead of crossing regions for every query.
- Shell organisation data is reused from the viewer lookup, and independent
  shell/project-tree reads execute concurrently.
- QA index scoring is bounded to four queries regardless of project count,
  replacing the previous per-project query loop.
- Project membership, project deletion, and pull-request unlinking no longer look
  complete before the server confirms persistence.
- Rapid QA verdict revisions are ordered per test case while independent cases
  may still save concurrently.

### Terminal access through MCP

- A production MCP endpoint is available at
  `https://andx-board.vercel.app/api/mcp` using stateless Streamable HTTP.
- Users create and revoke their own 90-day MCP access tokens from `/account`.
  Plaintext tokens are shown once; only SHA-256 digests are stored.
- Bearer-token requests resolve to the issuing user and organisation, then run
  through the application's existing authorization and activity-log paths.
- The server exposes 51 tools covering identity, projects and the organisation
  tree, tickets, comments, pull requests, sprints and retrospectives, QA cases
  and runs, context, capture, meeting notes, people/invites, notifications, and
  lifecycle operations.
- Read, write, and destructive tool annotations allow clients to apply approval
  policies. The endpoint rejects missing/invalid tokens with JSON `401`, rejects
  cross-origin browser requests, and never redirects terminal clients to login.
- Team setup instructions for Codex and Claude Code are in
  `docs/ANDX-MCP.md`. The protocol verifier is `scripts/verify-mcp.ts` and can
  exercise read-only, temporary-ticket, or full isolated CRUD modes.
- Current Vercel/Neon environment setup, Resend configuration, the cleanup
  boundary, and the go-live checklist are in `docs/PRODUCTION-LAUNCH.md`.
- Password changes revoke all outstanding MCP tokens for that user.

### Invitation link correction

- Stored invitation tokens are SHA-256 digests and are no longer presented as
  copyable URLs. A valid raw acceptance URL is returned and shown only once,
  immediately after an Admin/Owner creates an invitation. Existing pending
  invitations without the raw URL must be revoked and reissued.

## Database migrations

Eleven migrations are applied and Prisma reports production
databases current:

1. `20260818024955_init`
2. `20260818141940_add_token_version`
3. `20260819093000_one_active_sprint_per_project`
4. `20260819160000_workflow_integrity`
5. `20260819173000_usage_and_sprint_cancellation`
6. `20260819180000_project_archive_provenance`
7. `20260821143000_add_mcp_api_tokens`
8. `20260825170000_expand_qa_workflow_columns`
9. `20260907090000_ephemeral_capture_records`
10. `20260907091000_align_capture_updated_at`
11. `20260907092000_minimize_capture_lock`

Do not edit already-applied migration contents. Add a new migration for future
schema changes. The schema includes matching declarations for the new TestRun,
Notification, and IngestMessage indexes.

## Verification already completed

- Full Playwright suite: **120 passed, 1 data-dependent skip (121 total)**.
- The skip is an authorization notification test that requires a suitable seeded
  notification row; it is not a failure.
- `npm run build`: passed.
- `npm run lint`: passed.
- `npx tsc --noEmit`: passed.
- `npx prisma validate`: passed.
- `npx prisma migrate status`: 11 migrations, production schema up to date.
- `npx prisma migrate diff`: no production schema drift.
- `git diff --check`: passed.
- Official MCP client integration test on an isolated Neon branch: **51 tools**
  discovered; project/ticket CRUD, sprint/retro, QA, capture, context, and
  cleanup passed.
- Failed-test debris was cleaned: one interrupted planned sprint was removed and
  one interrupted smoke QA run was marked abandoned.

Regression files added:

- `e2e/integrity.spec.ts`
- `e2e/accessibility.spec.ts`
- `e2e/security-regressions.spec.ts`
- `e2e/pulse.spec.ts`
- `e2e/organization.spec.ts`
- `e2e/mcp.spec.ts`

Run the full verification from the repository root with:

```bash
npm run lint
npx tsc --noEmit
npx prisma validate
npm run build
npm run test:e2e
npm run test:mcp # requires ANDX_MCP_TEST_TOKEN and a suitable target
git diff --check
```

## Deployment state

- GitHub and Vercel are connected.
- Vercel project: `ragul-vasudevans-projects/andx-board`.
- Public production alias: `https://andx-board.vercel.app`.
- The public alias serves the latest `main` release and responded successfully;
  use `vercel inspect https://andx-board.vercel.app` for its current generated URL.
- Vercel CLI is authenticated locally as `ragul-5824`.
- Production and Preview currently have `DATABASE_URL`, `AUTH_SECRET`,
  `NEXT_PUBLIC_APP_URL`, and `CRON_SECRET` configured.
- Vercel did not list `RESEND_API_KEY`, `EMAIL_FROM`, `OPENROUTER_API_KEY`,
  or `OPENROUTER_MODEL` in production.
- Production `AUTH_SECRET` was rotated after deployment and the release was
  redeployed so the new value is active.
- Production database was confirmed as the Neon project `andx-board`
  (`quiet-fog-44485032`) in `aws-ap-southeast-1`.
- `vercel.json` pins the application functions to Vercel Singapore (`sin1`) so
  compute and database are region-aligned.
- A pre-migration recovery branch named
  `pre-release-2026-08-20-2bef615` was created and expires on 2026-08-27.
- A fresh pre-MCP recovery branch named `pre-mcp-release-2026-08-21` was created
  and expires on 2026-08-29.
- A pre-QA-feedback recovery branch named `pre-qa-feedback-release-2026-08-25`
  was created before the workflow data migration and expires on 2026-09-02.
- A launch-cleanup recovery branch named
  `pre-launch-capture-cleanup-2026-09-07` was created before deleting the old
  Capture rows and expires on 2026-09-21.
- All 11 migrations are applied in production and Prisma reports the schema current.
- Production Capture history is empty (`IngestMessage` count: 0). The cleanup
  intentionally left users, projects, tickets, activity, sprints, QA records,
  invitations, and MCP tokens untouched.
- The original owner account was updated to `Ragul <cvragul777@gmail.com>`;
  existing owner sessions were revoked. Additional owners can already be added
  from Team by inviting them with the Owner organisation role.
- Isha's dedicated production QA account is provisioned with username `isha`,
  email `isha.qa@andx.global`, and organisation role `ADMIN`. Her password is
  documented only in the private QA handoff outside the repository. Onboarding
  remains reset so she can test the complete first-run experience.
- The repository `.env` points to local PostgreSQL at `127.0.0.1:51214` and a
  localhost app origin. Never upload or commit `.env`.
- `CREDENTIALS.local.md` is local sensitive material. Do not print, commit, or
  copy it into chat/logs.

Production smoke verification completed after the release:

- On 2026-09-09 the production MCP passed the full isolated verifier: all 51
  tools were discovered, and project/ticket CRUD, board movement/search,
  comments, sprint completion/retro, QA case/run/result, context submission,
  text capture, notifications, identity, and cleanup all succeeded.
- The verifier's temporary project, tickets, sprint, test case/run, context,
  capture, and token rows were removed. A direct production residue audit
  returned zero for every test prefix and `IngestMessage` remained at zero.
- The 2026-09-07 launch-cleanup release is Ready on the public alias.
- An authenticated 390×844 production check confirmed Capture has no Recent
  section, no microphone/voice control, and no page-level horizontal overflow.
- A fresh personal MCP token authenticated successfully, exposed exactly 51
  tools, and passed `who_am_i`; the temporary token was revoked immediately.
- The 2026-08-25 QA-feedback release is Ready on the public alias; authenticated
  production checks confirmed all six workflow columns, the unclipped bottom
  project action menu, and the exact QA score explanation.
- Owner login succeeds with the updated email.
- Overview, Pulse, Projects, Organisation, QA, Capture, Context, Team, My Work,
  Account, and all eight project boards render without application errors.
- CSP and HSTS are active and the `X-Powered-By` header is absent.
- A production smoke ticket was created through the deployed server action and
  deleted through the deployed server action; no test debris remains.
- A reversible developer-role check confirmed Team administration and an
  inaccessible cross-project board remain denied.
- Vercel inspection confirms all application functions are in `sin1`; live
  request headers show the `bom1::sin1` route rather than the former
  `bom1::iad1` cross-region route.
- Authenticated `/organization` browser coverage passes in production.
- The deployed MCP endpoint discovers all 51 tools and passed temporary-ticket
  create/comment/update/delete verification. Its temporary token and ticket were
  both removed and a direct production residue audit returned zero rows.
- Missing MCP credentials return `401 application/json` without a redirect.
- Isha's production login was verified with both her email and username; both
  land on `/onboarding`, which was intentionally left incomplete for QA.
- Warm authenticated server-page timings after region/query changes were:
  Pulse 803ms, Projects 522ms, My Work 225ms, Capture 339ms, QA 257ms,
  Context 194ms, Organisation 191ms, and Overview 242ms. Before this release,
  the comparable pages measured 1.37–3.00 seconds (QA 2.62s; Pulse 3.00s).

## Input still required for optional integrations and acceptance

The core application is deployed. Remaining launch inputs are:

1. Add a verified Resend sender and `RESEND_API_KEY` for invites/password resets.
2. Add `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` for AI capture/context.
3. Confirm the real team email/role/project-access matrix and invite them.
4. Have Isha perform the private manual QA plan at
   `../AndX QA Handoff/ISHA-ANDX-BOARD-QA-PLAN.private.md` and record sign-off.
   The redacted `.md` copy is tracked in Git; the `.private.md` copy contains a
   production password and must remain outside Git.
5. Decide whether the seeded sample tickets remain useful or should be cleaned
   before the board becomes the source of truth for real work.

Do not request secrets in chat. Ask the user to add them directly to Vercel or
another approved secret manager.

Suggested compact follow-up:

```text
Resend configured in Vercel: yes/no
OpenRouter configured in Vercel: yes/no; model: ...
Team and access: ...
Keep or clean seeded sample work: ...
QA acceptance result: ...
```

## Completed launch sequence

1. The implementation was reviewed, verified, committed, and pushed.
2. The Neon target was confirmed and a recovery branch was created.
3. Production `AUTH_SECRET` was rotated.
4. All migrations were deployed successfully.
5. The release was deployed to Vercel and aliased to the public URL.
6. Public, authenticated, write, security-header, and cross-role smoke checks passed.
7. There were no pending invitations to reissue at migration time.
8. The owner identity was updated and prior owner sessions were revoked.
9. The MCP migration, endpoint, 51-tool server, per-user token UI, client setup
   guide, and protocol verification were completed and deployed.
10. The Isha ADMIN QA account and private end-to-end manual test handoff were
    created; email/username production login was verified without completing her
    onboarding.

Still required before broad team use: rotate or replace the remaining seeded
accounts that share the development bootstrap password, configure email delivery,
and complete manual QA acceptance.

## Known remaining risks/backlog

These are not failures in the 120 passing test paths, but should not be forgotten:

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
- Bug screenshots, photos, and videos still need an approved object-storage
  provider (for example Vercel Blob, S3, or R2) plus file-size, retention, and
  access policies. Do not store unrestricted media binaries in Neon.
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

The release implementation is committed. Continue to treat `.env`,
`CREDENTIALS.local.md`, and the parent-workspace Isha QA plan as local sensitive
material and never stage or publish them.
