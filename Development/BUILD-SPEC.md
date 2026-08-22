# AndX Board — build spec

A dev/QA/ops board for AndX Global. Standalone product (Jira/ClickUp category) with the
bloat deliberately removed. Multi-tenant schema, AndX is the first tenant.

## Non-negotiables

1. **Authorization on every read and write.** Import from `src/lib/access.ts`. Never trust an
   ID from the client — resolve it to a project and check access. `requireTicketWrite(id)`
   exists precisely so a caller cannot pass someone else's ticket ID.
2. **Org admins (OWNER/ADMIN) see the whole project tree. MEMBERs see only projects they are
   a `ProjectMember` of.** Ragul, Prashant and Pranav are admins; devs are members.
3. **Never leak existence.** A project the viewer cannot see returns "not found", not "forbidden".
4. **Scope queries, always paginate lists.** No `findMany` without a project scope.
5. **Match the existing style.** Comments explain *why*, not *what*. No emoji in code or UI.

## What we deliberately do NOT build

Workflow designers, custom-field engines, JQL, automation rule builders, time tracking,
epics/portfolios/Gantt, versions/components/releases, service desk, wiki, dashboard-gadget
builders, plugin marketplace, watchers, votes, bulk edit, infinite subtask nesting.

If a feature can't justify "a 9-person team touches this weekly", it doesn't ship.

## Stack

Next.js 16 App Router · React 19 · TypeScript strict · Prisma 7 + Postgres (driver adapter,
see `src/lib/db.ts`) · Tailwind v4 (tokens in `globals.css`, no config file) · NextAuth v5
(credentials, JWT) · dnd-kit · Resend · Groq Whisper · OpenRouter.

Server Actions are the API. Split them by domain under `src/lib/actions/` — do NOT create one
giant actions file. Route handlers only for auth, webhooks and cron.

## Data model

See `prisma/schema.prisma` — it is commented and is the source of truth. Key decisions:

- **Projects are a tree**: `parentId` + materialized `path` (`/rootId/childId/`). Helpers in
  `src/lib/projects.ts`. Max depth 3.
- **Two-tier permissions**: `Membership.role` (org) + `ProjectMember.role` (project).
- **Severity ≠ Priority.** Severity = how badly it breaks (drives build-quality score).
  Priority = how soon we fix it.
- **Test cases are their own entity**, not a ticket type — they are *run* repeatedly across
  builds, while a ticket is done once. `TestCase` → `TestRun` → `TestResult`.
- **One ingest pipeline, many sources.** `IngestMessage.source` is WEB | WHATSAPP | MOM.
  Adding a source is an adapter, not a feature.
- **`PullRequest` ships as a URL and upgrades in place** — live GitHub fields stay null until a
  GitHub App install backfills them via webhook. No migration needed later.
- **`Ticket.lastActivityAt`** is what the staleness agent reads.

## Design language

Tokens only — never hardcode a hex. `bg-surface`, `text-text-2`, `border-border`,
`bg-accent`, `text-danger`, etc. Light and dark both required; dark class on `<html>`.

Minimal and calm. One accent colour. Hue carries meaning only for severity/status.
Generous whitespace, small type scale. The brief was "so easy it becomes a habit" — every
extra click or field is a threat to that.

## Phases

1. **Spine**: tenancy, invite-only auth, project tree, typed tickets, Kanban + List,
   assignment, email notify.
2. **Capture**: one box, type or speak. LLM parses to a structured draft, user confirms, ticket
   is filed. WhatsApp adapter behind the same pipeline.
3. **QA**: test cases, runs, pass/fail, severity-weighted build-quality score.
4. **Intelligence**: staleness detection, follow-up nudges, slippage alerts, daily digest,
   sprint planning + review.
5. **Tree view + MoM**: role-based tree with roll-ups; meeting notes paste to action items.

Also in scope, threaded through: interactive role-based onboarding tour, and mandatory
CLAUDE.md submission every 3 days (compliance tracking + version diffs + AI drift analysis).

## Implementation status

- **Shipped:** Spine, Capture, QA, role-based onboarding, project tree roll-ups, meeting-note
  extraction, and CLAUDE.md submission/compliance.
- **Intelligence in progress:** Delivery Pulse, sprint planning/start/review, stale/blocked/
  overdue/unowned triage, and sprint health are shipped. Scheduled nudges, slippage alerts,
  and the daily digest remain.
- **Next:** scheduled intelligence jobs and sprint-assisted planning/review summaries.
