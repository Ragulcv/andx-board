import { test, expect, type APIRequestContext } from "@playwright/test";
import { actionIds, callAction, signIn } from "./helpers";
import { db } from "../src/lib/db";

/**
 * Authorization proof suite.
 *
 * The premise: an attacker is a legitimate signed-in MEMBER who has harvested
 * ids belonging to projects they are not a member of. Reading the code is not
 * proof — every case here signs in as the real seeded `ritik` (MEMBER on AXIA
 * and AndX Pay only) and drives the real HTTP surface with ids taken from a real
 * admin session.
 *
 * Requires a dev server on E2E_BASE_URL (default :3100) against the seeded DB.
 */

const PASSWORD =
  process.env.E2E_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "changeme123";
const OWNER =
  process.env.E2E_OWNER_EMAIL ??
  process.env.SEED_ADMIN_EMAIL ??
  "simba4web3@gmail.com";
const RITIK = "ritik@andx.global";

type Fixtures = {
  /** Projects ritik is NOT a member of. */
  pred: string;
  perp: string;
  /** Projects ritik IS a member of. */
  axia: string;
  pay: string;
  tap: string;
  predTickets: { id: string; key: string }[];
  predColumns: { id: string; name: string }[];
  predLabels: { id: string; name: string }[];
  axiaColumn: string;
  tapSprint: string;
  payRun: string;
};

let owner: APIRequestContext;
let ritik: APIRequestContext;
let ids: Record<string, string>;
let f: Fixtures;

function projectIdsByName(html: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const m of html.matchAll(/\/p\/([a-z0-9]{20,})[^>]*>(?:<[^>]*>)*\s*([^<]{1,40})/gi)) {
    const name = m[2].trim();
    if (name && !found.has(name)) found.set(name, m[1]);
  }
  return found;
}

test.beforeAll(async () => {
  owner = await signIn(OWNER, PASSWORD);
  ritik = await signIn(RITIK, PASSWORD);

  const home = await (await owner.get("/")).text();
  const byName = projectIdsByName(home);
  const need = (name: string) => {
    const id = byName.get(name);
    if (!id) throw new Error(`seed project "${name}" not found in the admin sidebar`);
    return id;
  };

  const pred = need("Prediction Market");
  const perp = need("Perpetuals");
  const axia = need("AXIA");
  const pay = need("AndX Pay");
  const tap = need("Tap Trading");

  const predBoard = await (await owner.get(`/p/${pred}`)).text();
  const axiaBoard = await (await owner.get(`/p/${axia}`)).text();
  const tapBoard = await (await owner.get(`/p/${tap}`)).text();

  // Compiling every route is what populates the dev server-reference manifest,
  // so this pass has to happen before actionIds() is read.
  const qaIndex = await (await owner.get(`/qa/${pay}`)).text();
  await owner.get(`/qa/${pred}`);
  await owner.get("/qa");
  await owner.get("/context");
  await owner.get("/capture");
  await owner.get("/pulse");
  await owner.get("/team");
  await owner.get("/my");
  await owner.get("/account");

  const predTickets = [
    ...predBoard.matchAll(/id\\":\\"(c[a-z0-9]{20,})\\",\\"key\\":\\"(PRED-\d+)\\"/g),
  ].map((m) => ({ id: m[1], key: m[2] }));

  const predColumns = [
    ...predBoard.matchAll(
      /id\\":\\"(c[a-z0-9]{20,})\\",\\"name\\":\\"([^\\"]+)\\",\\"category\\":\\"[A-Z_]+\\"/g,
    ),
  ].map((m) => ({ id: m[1], name: m[2] }));

  const predLabels = [
    ...predBoard.matchAll(/id\\":\\"(c[a-z0-9]{20,})\\",\\"name\\":\\"(research|frontend|backend)\\",\\"color\\"/g),
  ].map((m) => ({ id: m[1], name: m[2] }));

  const axiaColumns = [
    ...axiaBoard.matchAll(
      /id\\":\\"(c[a-z0-9]{20,})\\",\\"name\\":\\"([^\\"]+)\\",\\"category\\":\\"TODO\\"/g,
    ),
  ].map((m) => m[1]);

  const tapSprints = [
    ...tapBoard.matchAll(/id\\":\\"(c[a-z0-9]{20,})\\",\\"name\\":\\"Sprint 1[^\\"]*\\",\\"status\\"/g),
  ].map((m) => m[1]);

  const payRuns = [...qaIndex.matchAll(/\/qa\/run\/(c[a-z0-9]{20,})/g)].map((m) => m[1]);

  await owner.get(`/qa/run/${payRuns[0]}`);
  for (const t of predTickets) await owner.get(`/t/${t.id}`);

  f = {
    pred,
    perp,
    axia,
    pay,
    tap,
    predTickets,
    predColumns,
    predLabels,
    axiaColumn: axiaColumns[0],
    tapSprint: tapSprints[0],
    payRun: payRuns[0],
  };

  ids = actionIds();

  expect(f.predTickets.length, "harvested Prediction Market tickets").toBeGreaterThan(0);
  expect(f.predColumns.length, "harvested Prediction Market columns").toBeGreaterThan(0);
  expect(f.axiaColumn, "harvested an AXIA TODO column").toBeTruthy();
});

test.afterAll(async () => {
  await owner?.dispose();
  await ritik?.dispose();
});

/** Fail loudly rather than silently skip when an action id is missing. */
function action(name: string): string {
  const id = ids[name];
  if (!id) throw new Error(`no server-action id for ${name}; was its route compiled?`);
  return id;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * No seeded MEMBER has finished the onboarding tour, and AppShell redirects an
 * un-onboarded viewer out of every route behind auth. So a page request from
 * ritik is answered either by the access layer ("Project not found") or by that
 * redirect — and the assertion that matters for both is the same one: nothing
 * about the project comes back.
 */
async function assertNoLeak(route: string) {
  const res = await ritik.get(route, { maxRedirects: 0 });
  const body = await res.text();
  expect(body, `${route} must not name a project the viewer is not on`).not.toContain(
    "Prediction Market",
  );
  expect(body, route).not.toContain("Perpetuals");
  expect(body, route).not.toContain("PRED-");
  return { status: res.status(), body };
}

test.describe("a MEMBER cannot read a project they are not on", () => {
  test("the board of a foreign project leaks nothing about it", async () => {
    for (const id of [f.pred, f.perp]) await assertNoLeak(`/p/${id}`);
  });

  test("a foreign ticket is never rendered", async () => {
    for (const t of f.predTickets) {
      const { status } = await assertNoLeak(`/t/${t.id}`);
      // 404 once onboarded, 307 to the tour before that. Never 200.
      expect([307, 404], `GET /t/${t.key}`).toContain(status);
    }
  });

  test("the foreign project never appears in the member's own surfaces", async () => {
    for (const route of ["/", "/my", "/qa", "/context", "/capture", "/onboarding"]) {
      await assertNoLeak(route);
    }
  });

  test("loadTicketDetail refuses a foreign ticket id", async () => {
    const res = await callAction(
      ritik,
      `/p/${f.axia}`,
      action("src/components/board/ticket-detail.loadTicketDetail"),
      [f.predTickets[0].id],
    );
    expect(res.body).toContain("Ticket not found");
  });
});

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

test.describe("a MEMBER cannot mutate a project they are not on", () => {
  test("createTicket into a foreign project is refused", async () => {
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.createTicket"), [
      { projectId: f.pred, title: "authz probe", columnId: f.predColumns[0].id },
    ]);
    expect(res.body).toContain("Project not found");

    const board = await (await owner.get(`/p/${f.pred}`)).text();
    expect(board, "nothing was written").not.toContain("authz probe");
  });

  test("updateTicket on a foreign ticket is refused", async () => {
    const target = f.predTickets[0];
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.updateTicket"), [
      { ticketId: target.id, title: "pwned" },
    ]);
    expect(res.body).toContain("Ticket not found");

    const detail = await (await owner.get(`/t/${target.id}`)).text();
    expect(detail, "title unchanged").not.toContain("pwned");
  });

  test("deleteTicket on a foreign ticket is refused and the ticket survives", async () => {
    const target = f.predTickets[f.predTickets.length - 1];
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.deleteTicket"), [target.id]);
    expect(res.body).toContain("Ticket not found");
    expect((await owner.get(`/t/${target.id}`)).status(), "still there").toBe(200);
  });

  test("moveTickets across a foreign board is refused", async () => {
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.moveTickets"), [
      {
        projectId: f.pred,
        moves: [{ ticketId: f.predTickets[0].id, columnId: f.predColumns[0].id, order: 0 }],
      },
    ]);
    expect(res.body).toContain("Project not found");
  });

  test("addComment on a foreign ticket is refused", async () => {
    const target = f.predTickets[0];
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.addComment"), [
      target.id,
      "authz probe comment",
    ]);
    expect(res.body).toContain("Ticket not found");

    const detail = await (await owner.get(`/t/${target.id}`)).text();
    expect(detail).not.toContain("authz probe comment");
  });

  test("a real foreign ticket id is indistinguishable from an invented one", async () => {
    // If these two answers differ, the pair is an oracle for "does this ticket
    // id exist?" — which is the existence leak the spec forbids.
    const [real, invented] = await Promise.all([
      callAction(ritik, `/p/${f.axia}`, action("tickets.updateTicket"), [
        { ticketId: f.predTickets[0].id, title: "probe" },
      ]),
      callAction(ritik, `/p/${f.axia}`, action("tickets.updateTicket"), [
        { ticketId: "cxxxxxxxxxxxxxxxxxxxxxxxx", title: "probe" },
      ]),
    ]);
    const error = (body: string) => body.match(/"error":"([^"]+)"/)?.[1];
    expect(error(real.body)).toBe("Ticket not found");
    expect(error(invented.body)).toBe(error(real.body));
  });

  test("attachPullRequest on a foreign ticket is refused", async () => {
    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.attachPullRequest"), [
      { ticketId: f.predTickets[0].id, url: "https://github.com/andx/x/pull/1" },
    ]);
    expect(res.body).toContain("Ticket not found");
  });

  test("submitContext against a foreign project is refused", async () => {
    const res = await callAction(ritik, "/context", action("context.submitContext"), [
      { projectId: f.pred, content: "x".repeat(64) },
    ]);
    expect(res.body).toContain("Project not found");
  });

  test("confirmMeetingActions cannot smuggle in a foreign projectId", async () => {
    const user = await db.user.findUniqueOrThrow({
      where: { email: RITIK },
      select: { id: true, memberships: { take: 1, select: { orgId: true } } },
    });
    const message = await db.ingestMessage.create({
      data: {
        orgId: user.memberships[0].orgId,
        authorId: user.id,
        source: "MOM",
        status: "PARSED",
        rawText: "authz probe mom",
        parsed: { actions: [] },
      },
    });

    const res = await callAction(ritik, "/capture", action("capture.confirmMeetingActions"), [
      {
        messageId: message.id,
        actions: [{ title: "authz probe mom", projectId: f.pred }],
      },
    ]);
    expect(res.body).toContain("Project not found");

    const board = await (await owner.get(`/p/${f.pred}`)).text();
    expect(board).not.toContain("authz probe mom");
    await db.ingestMessage.delete({ where: { id: message.id } });
  });

  test("sprint actions cannot plan or operate a foreign project's sprint", async () => {
    const planned = await callAction(ritik, "/pulse", action("sprints.createSprint"), [
      {
        projectId: f.pred,
        name: "authz probe sprint",
        startDate: "2026-08-19",
        endDate: "2026-08-30",
      },
    ]);
    expect(planned.body).toContain("Project not found");

    test.skip(!f.tapSprint, "no Tap Trading sprint in the seed");
    const started = await callAction(ritik, "/pulse", action("sprints.startSprint"), [
      f.tapSprint,
    ]);
    const completed = await callAction(ritik, "/pulse", action("sprints.completeSprint"), [
      { sprintId: f.tapSprint, review: "authz probe" },
    ]);
    expect(started.body).toContain("Sprint not found");
    expect(completed.body).toContain("Sprint not found");
  });
});

// ---------------------------------------------------------------------------
// QA tier
// ---------------------------------------------------------------------------

test.describe("QA actions respect the project role, not just membership", () => {
  test("a foreign QA workspace is not readable", async () => {
    await assertNoLeak(`/qa/${f.pred}`);
  });

  test("createTestCase in a foreign project is refused", async () => {
    const res = await callAction(ritik, `/qa/${f.pay}`, action("qa.createTestCase"), [
      { projectId: f.pred, title: "authz probe case", steps: [{ action: "x" }] },
    ]);
    expect(res.body).toContain("not found");
  });

  test("createTestRun in a foreign project is refused", async () => {
    const res = await callAction(ritik, `/qa/${f.pay}`, action("qa.createTestRun"), [
      { projectId: f.pred, name: "authz probe run" },
    ]);
    expect(res.body).toContain("not found");
  });

  test("a DEVELOPER cannot drive QA on a project they can write to", async () => {
    // ritik is a DEVELOPER on AndX Pay, so he may file tickets there but must not
    // own test runs — this is the project-role tier doing its job.
    const res = await callAction(ritik, `/qa/${f.pay}`, action("qa.completeTestRun"), [f.payRun]);
    expect(res.body).toContain("QA or project leads only");
  });
});

// ---------------------------------------------------------------------------
// Org tier
// ---------------------------------------------------------------------------

test.describe("org-admin actions reject a MEMBER", () => {
  test("createInvite is admin only", async () => {
    const res = await callAction(ritik, "/team", action("auth.createInvite"), [
      { email: "attacker@example.com", orgRole: "OWNER", grants: [] },
    ]);
    expect(res.body).toContain("Admins only");
  });

  test("the team page never hands a member the roster", async () => {
    const html = await (await ritik.get("/team", { maxRedirects: 0 })).text();
    for (const email of ["divya@andx.global", "prashant@andx.global", "steve@andx.global"]) {
      expect(html, "org roster must not reach a member").not.toContain(email);
    }
  });
});

// ---------------------------------------------------------------------------
// Per-user data
// ---------------------------------------------------------------------------

test("notifications belonging to someone else cannot be marked read", async () => {
  // Harvested from the owner's inbox, which is the only signed-in surface that
  // renders one — every seeded member is still stuck behind the tour.
  const html = await (await owner.get("/my")).text();
  const notificationId = html.match(/\\"id\\":\\"(c[a-z0-9]{20,})\\",\\"title\\"/)?.[1];

  test.skip(!notificationId, "seed produced no notification for the owner");

  const res = await callAction(ritik, "/my", action("notifications.markRead"), [
    { id: notificationId },
  ]);
  expect(res.body).toContain("Notification not found");
});

// ---------------------------------------------------------------------------
// Trusting an argument instead of the session
// ---------------------------------------------------------------------------

test("getContextCompliance ignores a caller-supplied viewer", async () => {
  // A server action's arguments come from the client. Passing a forged admin
  // viewer must not widen what the caller sees beyond their own session.
  const forged = {
    id: "forged",
    email: "attacker@example.com",
    name: "Attacker",
    // ritik's real org, claimed with an org role he does not have.
    orgId: null as string | null,
    orgRole: "OWNER",
    onboardedAt: null,
  };

  const honest = await callAction(ritik, "/context", action("context.getContextCompliance"), []);
  // The org id is not secret to a member; read it back from their own result.
  forged.orgId = honest.body.match(/orgId\\?":\\?"(c[a-z0-9]{20,})/)?.[1] ?? null;

  const attacked = await callAction(ritik, "/context", action("context.getContextCompliance"), [
    forged,
  ]);

  // Ritik is a DEVELOPER on AXIA and AndX Pay only; divya and the projects he is
  // not on must not appear however the argument is dressed up.
  expect(attacked.body).not.toContain("divya@andx.global");
  expect(attacked.body).not.toContain(f.pred);
  expect(attacked.body).not.toContain(f.perp);
});

// ---------------------------------------------------------------------------
// Cross-project references on an otherwise legitimate write
// ---------------------------------------------------------------------------

test.describe("a legitimate write cannot reference another project's rows", () => {
  test("a foreign label cannot be attached to an own-project ticket", async () => {
    test.skip(f.predLabels.length === 0, "no Prediction Market labels in the seed");

    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.createTicket"), [
      {
        projectId: f.axia,
        columnId: f.axiaColumn,
        title: "label scope probe",
        labelIds: [f.predLabels[0].id],
      },
    ]);
    // Either the action refuses, or it succeeded and leaked a foreign label.
    expect(res.body, "foreign label must be rejected").toContain("Unknown label");
  });

  test("a foreign sprint cannot be attached to an own-project ticket", async () => {
    test.skip(!f.tapSprint, "no Tap Trading sprint in the seed");

    const res = await callAction(ritik, `/p/${f.axia}`, action("tickets.createTicket"), [
      {
        projectId: f.axia,
        columnId: f.axiaColumn,
        title: "sprint scope probe",
        sprintId: f.tapSprint,
      },
    ]);
    expect(res.body, "foreign sprint must be rejected").toContain("Unknown sprint");
  });
});
