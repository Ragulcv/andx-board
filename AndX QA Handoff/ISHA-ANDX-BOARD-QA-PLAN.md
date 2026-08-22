# AndX Board — Manual QA and Acceptance Plan (Git-safe copy)

**QA owner:** Isha
**Environment:** Production acceptance
**Production URL:** https://andx-board.vercel.app
**Prepared:** 21 August 2026 (Asia/Kolkata)
**Target product:** AndX Board

> **GIT-SAFE COPY — PASSWORD REDACTED**
>
> This copy may be stored in the private project repository because the password
> is redacted. Use `ISHA-ANDX-BOARD-QA-PLAN.private.md` on the authorized local
> workstation for the supplied credential. Never paste that credential into Git,
> tickets, screenshots, recordings, or shared chat.

## 1. Test credentials

| Field | Value |
|---|---|
| Username | `isha` |
| Email | `isha.qa@andx.global` |
| Password | `[REDACTED - use the private local QA copy]` |
| Organisation role | `ADMIN` |
| Login URL | https://andx-board.vercel.app/login |

The login screen accepts either the username or email plus the password. Test both forms once. Do not reveal the password in a defect report, screen recording, console capture, or shared chat.

If these credentials fail, stop and report **Environment / Account provisioning blocked** to Ragul. Do not try to reset or replace another user's password.

## 2. Product summary

AndX Board is a focused development, QA, and operations board for AndX Global. It combines:

- A nested organisation and project tree.
- Kanban and list-based ticket management.
- Personal work and notifications.
- Delivery Pulse for sprint planning, status, reviews, and at-risk work.
- Fast typed or voice-assisted capture that produces an editable draft before filing.
- Repeatable QA cases, test runs, verdicts, bug filing, and severity-weighted build quality.
- Project context snapshots based on submitted `CLAUDE.md` content, including history and comparison.
- Team invitations, organisation roles, and per-project roles.
- Role-based onboarding, profile management, password management, dark mode, responsive navigation, and keyboard support.

The core permission model has two levels:

1. **Organisation role:** Owner and Admin see the complete project tree and can administer the organisation. A Member sees only projects to which they are assigned.
2. **Project role:** Lead, Developer, QA, or Viewer governs what a person can do inside an assigned project.

The application must never expose a hidden project or ticket to an unauthorised user—not even by acknowledging that its ID exists.

## 3. Features intentionally outside scope

Do **not** report these as missing defects unless the acceptance scope changes:

- Custom workflow designers or custom-field engines.
- JQL or advanced query languages.
- Automation-rule builders.
- Time tracking.
- Epics, portfolios, Gantt charts, releases, versions, or components.
- Service desk, wiki, dashboard gadget builders, plugin marketplace, watchers, or votes.
- Bulk edit or infinitely nested subtasks.

Scheduled nudges, slippage alerts, daily digest, and AI-assisted sprint planning/review summaries remain backlog work. Their absence is not a release blocker for this acceptance round.

## 4. Current integration expectations

At the time this plan was prepared, the production handoff reported that Resend, OpenRouter, and Groq credentials were not yet configured. Therefore:

- Invites may be created successfully while email delivery warns that it did not send. The one-time manual invite link is shown immediately after creation; copy it before leaving or refreshing the page.
- Typed capture should work using the built-in fallback parser, but AI extraction quality may be limited.
- Context submission should persist; AI analysis may be absent or limited.
- The microphone should display a clear "transcription not configured" message instead of failing silently.

If Ragul confirms these integrations were configured after this document was prepared, repeat the corresponding successful email, AI parsing, analysis, and transcription paths.

## 5. Test-data and production-safety rules

This is a production acceptance environment. Use only isolated records with this naming convention:

```text
QA-ISHA-YYYYMMDD-<short-purpose>
```

Example: `QA-ISHA-20260821-Project CRUD`.

Rules:

1. Do not edit, archive, delete, reassign, or complete seeded/real tickets, projects, sprints, test runs, people, or context submissions.
2. Create one disposable top-level QA project and perform all write tests inside it.
3. Create one disposable child project to test hierarchy.
4. Keep a small cleanup ledger of every created project, ticket, sprint, test case, run, invite, comment, pull-request link, and context submission.
5. Prefix ticket titles, sprint names, QA cases, and run names with `QA-ISHA-YYYYMMDD`.
6. Do not use real customer data, credentials, secrets, wallet keys, private URLs, or production source code in descriptions/context.
7. Revoke temporary invitations and delete disposable projects at the end. Complete or abandon in-progress QA runs before cleanup when the UI requires it.
8. If deletion is blocked by dependent data, record the exact message and ask Ragul before taking any wider action.

Recommended disposable project setup:

| Item | Suggested value |
|---|---|
| Parent project | `QA-ISHA-YYYYMMDD-Parent` |
| Parent key | Automatically derived by the board |
| Child project | `QA-ISHA-YYYYMMDD-Child` |
| Description | `Disposable production acceptance data created by Isha; safe to delete after QA.` |
| PRD URL | A harmless controlled URL, such as the AndX Board homepage |

## 6. Browser and device matrix

Run the critical path in every available target and record the exact browser version:

| Priority | Platform | Browser / viewport |
|---|---|---|
| P0 | Desktop | Latest Chrome, 1440×900 or similar |
| P1 | Desktop | Latest Safari on macOS |
| P1 | Mobile | iPhone-sized viewport, 390×844 |
| P1 | Mobile | Android-sized viewport, 412×915 |
| P2 | Desktop | Latest Firefox or Edge |

Run one Chrome pass in light mode and one in dark mode. Use a private/incognito session for authentication and role-boundary tests.

## 7. Entry and exit criteria

### Entry criteria

- Production URL loads over HTTPS.
- Isha's Admin account is provisioned and can sign in.
- Ragul confirms whether email, OpenRouter, and Groq are configured.
- Isha has an approved private place to upload screenshots/videos and defects.
- A disposable QA project may be created in production.

### Pass / exit criteria

- Every P0 and P1 case below is executed and recorded.
- No open Critical or High defect remains.
- All successful writes persist after a hard reload and in a second browser tab.
- No inaccessible project/ticket data is exposed in the available role-boundary checks.
- Mobile navigation, keyboard use, and core screen-reader semantics pass.
- Disposable QA data is cleaned up, or every remaining record is listed for Ragul.
- Isha provides an explicit **Go**, **Go with known issues**, or **No-Go** decision.

## 8. Smoke test — run first (P0)

1. Open the production URL signed out.
2. Confirm the login page loads without a blank screen, raw exception, or redirect loop.
3. Sign in with the email from Section 1.
4. Confirm the URL becomes `/` and the Overview appears.
5. Confirm the left navigation contains Overview, Delivery pulse, Projects, Organisation, My work, Capture, QA, and Context.
6. Open each section once. Confirm each page renders, the correct navigation item is selected, and a loading state appears rather than the UI seeming frozen.
7. Open one existing project from the project tree without changing it.
8. Confirm the board renders in both Board and List views.
9. Open the user menu, visit Account, return, then sign out.
10. Confirm a protected URL such as `/qa` redirects to login after sign-out.

**Pass:** All signed-in sections render, navigation is responsive, and the session ends correctly.
**Stop condition:** Authentication failure, repeated 500/error screen, data from another organisation, or destructive side effects during read-only navigation.

## 9. Detailed manual test cases

Record **Pass / Fail / Blocked / Not applicable** for every numbered case.

### A. Authentication and session security

#### AUTH-01 — Sign in with email (P0)

1. Open `/login` in a private window.
2. Enter `isha.qa@andx.global` and the supplied password.
3. Select **Sign in**.
4. Verify Overview loads and Isha appears as an Admin in Account/Team.

Expected: Successful login; no credentials remain visible in the page or URL.

#### AUTH-02 — Sign in with username (P0)

1. Sign out.
2. Sign in with username `isha` and the same password.

Expected: Same account and organisation load.

#### AUTH-03 — Invalid and empty credentials (P1)

1. Try an empty form.
2. Try Isha's email with a deliberately wrong password.
3. Try an unknown email with the same wrong password.

Expected: Clear inline errors. Known and unknown accounts receive the same generic invalid-credentials message. No session is created.

#### AUTH-04 — Protected routes and callback (P1)

1. While signed out, open `/team` directly.
2. Verify login opens with an internal callback.
3. Sign in and verify Team opens.
4. Sign out and open `/login?callbackUrl=https://example.com/evil`.
5. Sign in.

Expected: Internal callback works; external callback is ignored and the app stays on its own origin.

#### AUTH-05 — Session end and multi-tab behaviour (P1)

1. Open the board in two tabs.
2. Sign out in tab A.
3. Refresh a protected page in tab B.

Expected: Tab B returns to login; protected content is not usable after refresh.

#### AUTH-06 — Forgot/reset affordance (P1)

1. Open **Forgot password** signed out.
2. Submit an unknown email and then Isha's email.

Expected: The flow does not reveal whether an account exists. If mail is not configured, record the graceful message as an environment limitation, not a crash. Do not change Isha's password during this case.

### B. Onboarding

Run this section only if Isha is redirected to onboarding on first sign-in, or if Ragul provides a fresh disposable account.

#### ONB-01 — Admin/role path (P1)

1. Confirm the tour explains the board at an understandable pace.
2. Use **Back** and confirm the previous answer/selection remains.
3. Continue through every step.
4. Finish the tour.

Expected: The tour is role-appropriate, progress is preserved, and completion lands in the app.

#### ONB-02 — Skip (P2)

1. With a fresh disposable account, select **Skip**.
2. Sign out and back in.

Expected: The tour is considered completed and does not loop.

### C. Global shell, navigation, theme, and performance

#### NAV-01 — Navigation inventory (P0)

Open every main navigation item plus Team and Account from the user menu. Confirm:

- The active item is visually distinct and semantically current.
- The document title changes meaningfully per page.
- Browser Back/Forward works.
- No page is blank, visually broken, or stuck in loading.
- The sidebar project tree remains available.

#### NAV-02 — Project tree (P0)

1. Expand and collapse nested projects.
2. Open a parent and child board.
3. Refresh on a child board.

Expected: Hierarchy and indentation are clear; collapse works; deep links survive refresh.

#### NAV-03 — Loading feedback and responsiveness (P0)

1. In Chrome DevTools, select a Slow 3G network profile.
2. Navigate rapidly between Overview, Pulse, QA, Context, Organisation, and Projects.
3. Click each destination once; do not double-click.

Expected: A visible pending/loading state appears promptly, navigation completes once, controls do not remain disabled, and stale content is not mistaken for the new section. Record any navigation that provides no feedback within one second or fails to complete within ten seconds.

#### NAV-04 — Theme (P1)

1. Toggle dark mode.
2. Visit every main section and open one modal.
3. Hard reload.
4. Toggle back to light mode.

Expected: Theme persists after reload; text, borders, badges, focus rings, menus, and modals remain legible.

### D. Overview and My work

#### HOME-01 — Overview rollups (P1)

Verify Assigned to you, Open tickets, Overdue, Projects, Your work, and Recent activity render. Compare at least one displayed ticket and project with its source board.

Expected: Links open the correct ticket/project; overdue styling is reasonable; recent actions are described clearly.

#### MY-01 — Assignment persistence (P0)

1. In the disposable project, create a ticket assigned to Isha.
2. Open **My work**.
3. Verify the ticket is grouped under the QA project.
4. Open it from My work, change its due date, save, and reload My work.

Expected: Ticket appears once, links correctly, and reflects saved due-date/column changes.

#### MY-02 — Notifications (P1)

1. Inspect unread count in the sidebar and notifications in My work.
2. Mark one notification read if a disposable notification exists.
3. Mark all read if safe.
4. Reload.

Expected: Read state persists and the sidebar count decreases accurately. Do not alter another person's notifications.

### E. Projects and organisation structure

#### PROJ-01 — Create parent and child projects (P0)

1. Open Projects and select **New project**.
2. Create the disposable parent using Section 5 values.
3. Verify default columns: To do, In progress, In review, Done.
4. Return to Projects; use the parent's action menu to add a sub-project.
5. Create the disposable child.

Expected: Both appear in Projects and the sidebar; child nesting is clear; counts begin at zero.

#### PROJ-02 — Edit and reload persistence (P0)

1. Edit the child name, description, colour, and PRD URL.
2. Save and hard reload.
3. Open the child board.

Expected: All supported values persist and the renamed child appears consistently in Projects, Organisation, and the sidebar.

#### PROJ-03 — Project members and roles (P0)

1. Open the child's **Members** action.
2. Add an approved disposable/known team member as QA.
3. Reload and verify membership.
4. Change the project role to Developer; immediately navigate away and back under a throttled network.
5. Verify the final role is persisted.
6. Remove the member, confirm, reload, and verify they return to the candidate picker.

Expected: Server-confirmed state is not lost or falsely shown as saved. Do not change real members on existing projects.

#### PROJ-04 — Archive and restore hierarchy (P1)

1. Archive the disposable parent.
2. Verify parent and child leave the active list/sidebar.
3. Show archived projects.
4. Restore the parent.

Expected: The subtree archives/restores consistently. Any child independently archived before the parent must remain archived after parent restore.

#### PROJ-05 — Protected deletion order (P0)

1. Attempt to delete the parent while its child exists.
2. Verify the app refuses and explains why.
3. Cancel, then delete the child with confirmation.
4. Reload to verify it is gone.
5. Delete the parent only at final cleanup.

Expected: Parent-with-child deletion is blocked; confirmed deletion waits for the server and persists after reload.

#### ORG-01 — Organisation operating map (P0)

1. Open Organisation.
2. Verify leadership shows Owners/Admins.
3. Verify statistics for people in view, active nodes, and assignments are present.
4. Trace at least one known parent → child project relationship.
5. Verify project people have Lead, Developer, QA, or Viewer chips.
6. Open a project through its Organisation node.

Expected: The map connects leadership, nested products, and direct assignments; the disposable project/member changes appear after refresh.

### F. Boards and tickets

#### BOARD-01 — Board and List views (P0)

1. Open the disposable project.
2. Confirm To do, In progress, In review, and Done column counts match visible cards.
3. Switch to List view and back.
4. In List view, sort available columns and open a row.

Expected: Both views represent the same tickets; selection persists reasonably within the session.

#### TKT-01 — Create a complete ticket (P0)

Create a disposable Bug with:

- Title and description.
- Type Bug.
- Column To do.
- Assignee Isha.
- Priority High.
- Severity Major.
- A size, sprint if available, due date, and one label if available.

Save, hard reload, and reopen it.

Expected: A real project key is generated; every field persists. Severity is offered for Bugs but not normal Task/Chore types.

#### TKT-02 — Edit, move, and close (P0)

1. Change title, priority, assignee, due date, label, and description.
2. Save under Slow 3G; navigate away only after completion.
3. Reload and verify.
4. Move the ticket with the Column select.
5. Drag it to another Kanban column and reload.
6. Reorder it within a column and reload.
7. Move it to Done, then back to an open column for remaining tests.

Expected: Every final state persists; no duplicate cards; counts remain correct.

#### TKT-03 — Search and filters (P1)

1. Search by title, key, and a description fragment.
2. Filter by assignee, label, type, and priority individually and in combination.
3. Attempt drag while filtered.
4. Clear filters.

Expected: Correct narrowing; dragging is disabled while filtered with a visible explanation; clearing restores all tickets.

#### TKT-04 — Comments (P0)

1. Add a uniquely named comment.
2. Reload and reopen the ticket.

Expected: Comment appears once, with correct author/time, and activity updates.

#### TKT-05 — Pull-request link (P1)

1. Link a syntactically valid GitHub pull-request URL you control or a harmless test URL approved by Ragul.
2. Reload and verify the chip/link.
3. Unlink under Slow 3G and immediately verify the control shows a pending state.
4. Reload.

Expected: Link/unlink persists and does not look complete before server confirmation.

#### TKT-06 — Delete confirmation (P0)

1. Create a second throwaway ticket.
2. Select Delete.
3. Verify focus moves into the confirmation dialog.
4. Cancel once; ticket remains.
5. Delete again and confirm.
6. Reload.

Expected: No accidental deletion, confirmation is keyboard usable, deletion persists.

### G. Delivery Pulse and sprint lifecycle

#### PULSE-01 — Summary and attention queue (P0)

1. Open Delivery pulse.
2. Verify Active sprints, Needs attention, Overdue, and Stale 7+ days summary values render.
3. Use All, Blocked, Overdue, Stale, Unassigned, and Due soon filters.
4. Open an attention ticket and return.

Expected: Each filter shows only matching reasons or a meaningful empty state; links resolve correctly.

#### PULSE-02 — Plan sprint (P0)

1. Select **Plan sprint**.
2. Choose the disposable project, name the sprint with the QA prefix, set a goal, start/end dates, and select disposable tickets.
3. Save and reload.

Expected: Sprint appears under **Up next** with correct project, dates, goal, and ticket count.

#### PULSE-03 — Start sprint and one-active rule (P0)

1. Start the planned sprint.
2. Verify it moves to Active sprints.
3. Attempt to create/start another active sprint for the same project if the UI permits.

Expected: First sprint starts; the application prevents more than one active sprint per project with a clear message.

#### PULSE-04 — Complete and review (P0)

1. Put at least one sprint ticket in Done and leave one open.
2. Select **Complete and review**.
3. Review the completion metrics, add a distinct retrospective note, and confirm.
4. Reload.

Expected: Sprint appears in Recent reviews with immutable completion-time counts and saved review text; tickets remain on their boards.

#### PULSE-05 — Cancel planned sprint (P1)

1. Create a second planned disposable sprint.
2. Select Cancel, verify explanatory confirmation, then confirm.
3. Reload.

Expected: It leaves active planning, cannot restart, and its tickets remain intact.

### H. Capture and meeting notes

#### CAP-01 — Typed capture draft (P0)

1. Open Capture.
2. Enter: `QA-ISHA-YYYYMMDD Major bug in <disposable project>: checkout button fails, assign to Isha, due tomorrow`.
3. Submit.

Expected: An editable draft appears first; no ticket is filed blindly.

#### CAP-02 — Edit, confirm, and discard (P0)

1. Change the draft project, title, type, priority/severity, assignee, or due date as available.
2. Confirm filing.
3. Open the board and verify the edited values—not the original suggestion—were used.
4. Submit another capture and discard the draft.
5. Verify no second ticket was filed.

Expected: Confirmation is authoritative and replay/double-click does not create duplicates.

#### CAP-03 — Recent captures (P1)

Confirm recent entries show source/status and that filed/discarded states are understandable after refresh.

#### CAP-04 — Quick capture keyboard shortcut (P1)

1. From another signed-in page press Cmd+K on macOS or Ctrl+K elsewhere.
2. Verify quick capture opens.
3. Close it with Escape.
4. Focus a text field and press the shortcut again.

Expected: Shortcut works globally but does not interrupt normal typing.

#### CAP-05 — Voice capture (P1)

1. Test microphone permission Allow and Deny paths.
2. Test tap-to-toggle and hold-to-record if supported.
3. Record a short harmless note.

Expected when Groq is configured: transcription appears in the text box and can be edited.
Expected when not configured: a clear unavailable message appears; typed capture remains usable.
Also verify the microphone stops when the capture UI closes and no browser recording indicator remains active.

#### CAP-06 — Meeting notes (P1)

1. Paste harmless sample meeting notes with two clear action items into the meeting-note flow.
2. Review extracted actions before confirmation.
3. Map them only to the disposable project and confirm once.
4. Refresh and inspect created tickets.

Expected: Empty/no-action notes explain the result; valid actions remain reviewable; repeated confirmation does not duplicate tickets.

### I. QA workspace, test cases, runs, and build quality

#### QA-01 — QA index (P0)

1. Open QA.
2. Confirm every visible project has a score, case count context, open bugs, blockers, and latest-run state where applicable.
3. Verify cards are ordered worst health first.
4. Open the disposable project QA workspace.

Expected: Score explanation states severity weighting and the 80/50 thresholds; no false pass-rate wording.

#### QA-02 — Workspace tabs (P0)

Use Overview, Test cases, and Runs tabs with mouse and keyboard. Press Home and End while tabs are focused.

Expected: Selected tab and keyboard focus move together; each panel is labelled and usable.

#### QA-03 — Create/edit test cases (P0)

1. Create at least three disposable cases: one Blocker, one Major, one Minor.
2. For each add title, severity, preconditions, multiple ordered steps/actions/expected results, and overall expected result.
3. Move steps up/down, remove/add a step, save, and reload.
4. Edit one case and verify persistence.

Expected: Step order and all fields persist; archived cases do not unexpectedly enter new runs.

#### QA-04 — Create a run (P0)

1. Select **New test run**.
2. Enter a unique run name and build label.
3. Optionally associate the disposable sprint.
4. Select only two of the three cases and create the run.

Expected: Run is In progress and contains exactly the selected cases.

#### QA-05 — Execute and revise verdicts (P0)

1. Open the run.
2. Record Pass on one case and Fail on another, with "What happened" notes.
3. Use only the documented Alt-based shortcuts shown by the UI; confirm plain typing/single keys never trigger a verdict.
4. Rapidly revise one verdict under Slow 3G, then reload.

Expected: Final selection wins for that case, separate cases may save independently, progress updates, notes persist, and navigation advances correctly.

#### QA-06 — File bug from failure (P0)

1. From the failed result select **File bug**.
2. Verify linked bug appears and open it.
3. Trigger the file action again if offered.

Expected: Exactly one bug exists for the failure, linked to the result, with appropriate project/severity/context.

#### QA-07 — Completion integrity (P0)

1. In a fresh disposable run, leave one result Untested and try to complete.
2. Verify the app refuses and explains what remains.
3. Finish every verdict and complete.
4. Attempt to change a verdict after completion.

Expected: Incomplete run cannot complete; completed run is immutable; QA index score uses the latest completed run.

#### QA-08 — Abandon run (P1)

1. Create a small disposable run.
2. Select Abandon and inspect confirmation.
3. Confirm and reload.

Expected: Run is Abandoned and can no longer accept results.

#### QA-09 — Build-quality weighting (P1)

Compare the QA index before and after a Blocker failure/bug versus a Minor failure/bug.

Expected: Severe failures reduce quality materially more than minor ones; open blocker count is visible; below-50 status warns not to ship.

### J. Project context (`CLAUDE.md`)

#### CTX-01 — Compliance view (P0)

1. Open Context.
2. Verify Isha's eligible project rows and due/up-to-date status.
3. As Admin, verify the **Everyone else** view shows compliance without exposing secrets.

Expected: Developer/Lead assignments determine who must submit; cadence and overdue status are understandable.

#### CTX-02 — Submit and inspect history (P0)

1. If Isha is eligible on the disposable project, submit harmless sample Markdown beginning with `# QA-ISHA-YYYYMMDD Context`.
2. Reload.
3. Open the new Recent submission.

Expected: Exact content, author, project, timestamp, and first-submission state persist. If Isha is not Developer/Lead, inability to submit is correct—record Not applicable and run with a disposable eligible account if available.

#### CTX-03 — Comparison (P1)

1. Submit a second harmless version with one added risk and one changed statement.
2. Open the latest snapshot.

Expected: Previous and Current content are distinct and readable. Stored analysis/drift/risks appear when OpenRouter is configured; without it the core history must still work.

### K. Team administration and roles

#### TEAM-01 — Admin roster (P0)

Open Team and confirm Isha can see:

- Pending invitations.
- Invite someone.
- Members with email, organisation role, project names, and project roles.

Expected: Counts and role badges are coherent; privileged links are not printed into console logs.

#### TEAM-02 — Invite and revoke (P0)

1. Use an approved alternate email controlled by the QA team; never use a random third party.
2. Create a Member invite with only the disposable child project and QA role.
3. Verify the pending invite shows role and expiry.
4. Copy the manual link privately if email is not configured.
5. Revoke it and reload.

Expected: Invite is scoped correctly, expires in seven days, warning is graceful if mail fails, and revoked invite cannot be accepted.

#### TEAM-03 — Role boundary with a second account (P0 security)

Requires a disposable Member account accepted from an approved invite.

1. Sign in as the Member in a separate private profile.
2. Verify only granted projects appear in sidebar, Projects, Organisation, QA, Capture options, Context, and My work.
3. Try `/team` directly.
4. Copy an ungranted project URL and ticket URL from the Admin session, then open each as Member.
5. Attempt create/update/delete/move/comment/PR/QA/context operations only through visible UI; do not forge requests.

Expected: Team administration shows Admins only; hidden project/ticket routes show Not Found or equivalent with no leaked name/key/content; a real hidden ID is indistinguishable from a made-up one.

#### TEAM-04 — Project roles (P1)

With approved disposable accounts, verify:

- Lead can manage their project and create a nested sub-project but cannot create top-level projects or delete outside authority.
- Developer can work on tickets/context but cannot drive QA if not assigned QA/Lead authority.
- QA can manage cases/runs in the granted project.
- Viewer can read the granted project but cannot mutate it.

Expected: Controls are absent/disabled appropriately and direct URLs/actions remain server-protected.

### L. Account settings

#### ACCT-01 — Profile (P1)

1. Verify email and Admin role.
2. Change display name to a temporary value and set a harmless valid avatar URL.
3. Save, verify sidebar/avatar update, and hard reload.
4. Restore display name to **Isha**, username to **isha**, and clear or restore the avatar.

Expected: Valid changes persist; invalid/duplicate usernames show inline errors. Do not leave the test username changed.

#### ACCT-02 — Password validation (P1)

1. Enter a wrong current password.
2. Try a new password shorter than eight characters.
3. Try mismatching confirmation.

Expected: Clear errors; the real password is unchanged. A successful password-change test is optional in production. If Ragul explicitly approves it, change to a temporary strong password and immediately restore `[REDACTED - use the private local QA copy]` in the same session, then verify a fresh login.

### M. Responsive, accessibility, and keyboard checks

#### A11Y-01 — Mobile navigation dialog (P0)

At 390×844:

1. Open navigation.
2. Verify it is presented as a modal/dialog and focus begins inside it.
3. Press Tab/Shift+Tab repeatedly; focus must remain inside.
4. Press Escape; focus must return to the menu trigger.
5. Reopen and close with the close button and backdrop.
6. While open, confirm background cannot scroll/interact.

#### A11Y-02 — Mobile layout/overflow (P0)

Inspect Overview, Pulse, Projects, Organisation, board, ticket dialog, Capture, QA index/workspace/run, Context, Team, and Account at 390 px width.

Expected: No page-wide horizontal overflow, clipped primary action, overlapping text, off-screen modal footer, or unreachable control. Intentional local horizontal scrolling (for compact filters/tables) must be obvious and contained.

#### A11Y-03 — Keyboard-only core path (P1)

Without a mouse: sign in, navigate, create/edit a ticket, use a modal, switch QA tabs, enter a QA verdict, and sign out.

Expected: Visible focus at all times; logical order; Enter/Space activate controls; Escape closes overlays; no keyboard trap except intentional contained modal focus.

#### A11Y-04 — Labels and announcements (P1)

Using VoiceOver or another available screen reader, sample:

- Login fields and errors.
- Main navigation/current page.
- Project tree expand/collapse buttons.
- Ticket and project modals.
- Capture microphone tooltip/description.
- QA tabs, progress, verdict controls, and error/success messages.
- Delete/abandon confirmations.

Expected: Controls have meaningful accessible names; errors/toasts are announced; decorative icons are not read as noise.

#### A11Y-05 — Zoom and contrast (P1)

Test desktop pages at browser zoom 200% in light and dark modes.

Expected: Content reflows without loss; tertiary text remains legible; colour is not the sole indicator of status/severity.

### N. Reliability, concurrency, and recovery

#### REL-01 — Slow saves (P0)

Under Slow 3G, repeat one membership role change, ticket save, QA verdict revision, PR unlink, and project deletion.

Expected: Pending state remains visible; no premature success; refresh shows the final confirmed state.

#### REL-02 — Double submission (P0)

Rapidly double-click Capture confirmation, meeting-action confirmation, and File bug only on disposable data.

Expected: Exactly one ticket/action/bug is created.

#### REL-03 — Two-tab conflict (P1)

1. Open the same disposable ticket in two tabs.
2. Make different edits sequentially, noting the order.
3. Reload both.

Expected: Application remains stable and converges to a clear server state. Record any silent field loss as High severity with precise timing.

#### REL-04 — Offline/error recovery (P1)

1. Open a disposable ticket edit.
2. Set browser Offline and try Save.
3. Restore network and retry once.

Expected: User receives an error rather than false success; form remains usable; retry does not duplicate data.

#### REL-05 — Navigation stress (P1)

For two minutes, move between sections, boards, tickets, QA, and browser Back/Forward while watching the browser console/network panel.

Expected: No uncaught exceptions, hydration errors, request storms, stuck loading state, or progressively slower navigation.

### O. Basic browser security checks

#### SEC-01 — HTTPS and redirects (P0)

Confirm all production navigation stays on `https://andx-board.vercel.app` unless following an intentional external PRD/PR link. There must be no mixed-content warning.

#### SEC-02 — Sensitive-data hygiene (P0)

Inspect normal page URLs, browser console, and visible errors during login, invite, forgot-password, and capture flows.

Expected: No password, auth token, reset token, database URL, API key, invite email body, or stack trace is exposed. Invite bearer links are sensitive and should appear only where intentionally shown to an Admin.

#### SEC-03 — Browser headers (P1)

In DevTools Network, inspect the main document response.

Expected: HSTS and a Content-Security-Policy are present; the server does not advertise `X-Powered-By`.

## 10. MCP / terminal integration acceptance addendum

Run this section after Ragul provides the final MCP package name, install instructions, and authentication method. Never paste a production board token into a ticket or this document.

1. Install/configure the MCP in both Codex and Claude Code using the documented procedure.
2. List tools/resources and verify descriptions clearly identify read versus write operations.
3. Authenticate as Isha and fetch current user, organisation, project tree, disposable project, board columns, tickets, sprints, QA cases/runs, context history, and team roles.
4. Through the MCP, create a prefixed disposable ticket; read it back; update title, assignee, priority, due date, sprint, and column; add a comment and PR link; move it; then delete it.
5. Create/read/update/archive/restore/delete a disposable project and child, respecting hierarchy deletion rules.
6. Plan/start/complete/review and plan/cancel disposable sprints.
7. Create/edit/archive test cases; create/execute/complete/abandon runs; file one bug from a failed result.
8. Submit/read/compare harmless disposable context if the account is eligible.
9. Create and revoke a controlled temporary invite only if the MCP exposes Admin operations.
10. Confirm every MCP write appears in the web UI after reload and every web UI write appears through MCP reads.
11. Repeat one write request with the same idempotency key/request identity if supported; verify no duplicate.
12. Attempt an invalid ID, malformed input, and an operation outside a disposable Member account's scope.
13. Verify errors are actionable but do not leak hidden resource details, tokens, SQL, stack traces, or another tenant's data.
14. Disconnect/revoke the MCP credential and verify subsequent calls fail safely.

MCP release is not accepted until tool discovery, full disposable CRUD parity, permission enforcement, safe confirmations for destructive operations, retry/idempotency behaviour, and Codex/Claude Code setup all pass.

## 11. Cleanup checklist

Complete this before sign-off:

- [ ] Abandon or complete every disposable in-progress QA run.
- [ ] Revoke every unaccepted disposable invite.
- [ ] Restore Isha display name and username to `Isha` / `isha`.
- [ ] Confirm Isha password is still the supplied password unless Ragul approved a rotation.
- [ ] Delete disposable pull-request links, comments/tickets as needed.
- [ ] Delete disposable child project first.
- [ ] Delete disposable parent project last.
- [ ] Confirm no `QA-ISHA-*` project remains in Projects or Organisation.
- [ ] List any intentionally retained test record and its owner.
- [ ] Sign out and close all private windows.
- [ ] Remove credentials from screenshots, videos, notes, and defect attachments.

Context submissions, completed sprint reviews, and some audit history may intentionally be immutable. If project deletion does not cleanly remove the isolated QA subtree, stop and give Ragul the exact project names/URLs rather than editing real data to force cleanup.

## 12. Defect severity and reporting

### Severity

| Severity | Definition | Examples |
|---|---|---|
| Critical | Security/data breach, unrecoverable widespread data loss, or application unavailable | Cross-organisation data visible; arbitrary unauthorised writes; production login unavailable for everyone |
| High | Core P0 workflow blocked or incorrect persisted state with no reasonable workaround | Ticket/sprint/test result silently lost; duplicate filing; project permissions bypassed |
| Medium | Important function impaired but workaround exists | One filter wrong; slow save gives poor feedback but state remains correct |
| Low | Cosmetic, copy, minor accessibility, or uncommon edge case | Alignment issue at one viewport; non-blocking wording inconsistency |

### Defect template

```markdown
## [Severity] Short, specific title

- Environment: Production / https://andx-board.vercel.app
- Date/time and timezone:
- Account and role: Isha / ADMIN (never include password)
- Browser/device/version:
- Viewport and theme:
- Network profile: Normal / Slow 3G / Offline
- Page URL (remove invite/reset tokens):
- Disposable data IDs/names:

### Preconditions

### Exact steps
1.
2.
3.

### Expected

### Actual

### Reproducibility
e.g. 3/3

### Evidence
Screenshot/video, console error, and failed request status/request ID. Redact tokens, passwords, email bearer links, and secrets.

### Cleanup status
What was removed and what remains.
```

For data consistency issues, always include whether the wrong result remained after a hard reload and whether a second tab saw the same state. For performance issues, include the route, normal/throttled network, approximate time to first feedback, and approximate time to usable content.

## 13. Execution summary and sign-off

Fill this section and send it privately to Ragul.

| Area | Passed | Failed | Blocked | Not applicable | Notes |
|---|---:|---:|---:|---:|---|
| Auth/onboarding |  |  |  |  |  |
| Navigation/theme/performance |  |  |  |  |  |
| Overview/My work |  |  |  |  |  |
| Projects/Organisation |  |  |  |  |  |
| Boards/Tickets |  |  |  |  |  |
| Delivery Pulse/Sprints |  |  |  |  |  |
| Capture/Meeting notes/Voice |  |  |  |  |  |
| QA/Test runs/Build quality |  |  |  |  |  |
| Context |  |  |  |  |  |
| Team/Permissions |  |  |  |  |  |
| Account |  |  |  |  |  |
| Mobile/Accessibility |  |  |  |  |  |
| Reliability/Security |  |  |  |  |  |
| MCP terminal integration |  |  |  |  |  |

**Decision:** Go / Go with known issues / No-Go
**Open Critical defects:**
**Open High defects:**
**Known integration limitations:**
**Test data left behind:**
**QA sign-off — Isha / date:**
**Product acknowledgement — Ragul / date:**
