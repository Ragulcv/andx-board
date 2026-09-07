import "dotenv/config";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { db } from "../src/lib/db";
import { isPastDueDate } from "../src/lib/dates";
import { actionIds, callAction, signIn } from "./helpers";

const PASSWORD =
  process.env.E2E_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "changeme123";
const OWNER =
  process.env.E2E_OWNER_EMAIL ??
  process.env.SEED_ADMIN_EMAIL ??
  "simba4web3@gmail.com";
const TAG = `integrity-${Date.now()}`;

let owner: APIRequestContext;
let ids: Record<string, string>;
let projectId: string;

function action(name: string): string {
  const id = ids[name];
  if (!id) throw new Error(`server action ${name} was not compiled`);
  return id;
}

function cuidFrom(body: string, field: string): string {
  const normalized = body.replace(/\\"/g, '"');
  const value = normalized.match(new RegExp(`"${field}":"(c[a-z0-9]{20,})"`))?.[1];
  if (!value) throw new Error(`could not read ${field} from action response: ${body}`);
  return value;
}

test.beforeAll(async () => {
  owner = await signIn(OWNER, PASSWORD);
  const project = await db.project.findFirstOrThrow({
    where: { org: { slug: "andx-global" }, name: "AndX Pay" },
    select: { id: true },
  });
  projectId = project.id;

  // Clear debris from an interrupted prior run of this regression file.
  await db.ingestMessage.deleteMany({ where: { rawText: { startsWith: "integrity-" } } });
  await db.testRun.deleteMany({ where: { projectId, name: { startsWith: "integrity-" } } });
  await db.ticket.deleteMany({ where: { projectId, title: { startsWith: "integrity-" } } });
  const staleProjects = await db.project.findMany({
    where: { name: { startsWith: "integrity-" } },
    orderBy: { depth: "desc" },
    select: { id: true },
  });
  for (const project of staleProjects) await db.project.delete({ where: { id: project.id } });

  await owner.get("/capture");
  await owner.get("/projects");
  await owner.get(`/qa/${projectId}`);
  const run = await db.testRun.findFirst({ where: { projectId }, select: { id: true } });
  if (run) await owner.get(`/qa/run/${run.id}`);
  ids = actionIds();
});

test.afterAll(async () => {
  await owner?.dispose();
  await db.$disconnect();
});

test("a due date stays current through the end of its calendar day", () => {
  const noon = new Date(2026, 7, 19, 12, 0, 0);
  expect(isPastDueDate(new Date(2026, 7, 19, 0, 0, 0), noon)).toBe(false);
  expect(isPastDueDate(new Date(2026, 7, 18, 0, 0, 0), noon)).toBe(true);
});

test("restoring a parent preserves an independently archived child", async () => {
  const parentName = `${TAG} archive parent`;
  const childName = `${TAG} archive child`;
  await callAction(owner, "/projects", action("projects.createProject"), [{ name: parentName }]);
  const parent = await db.project.findFirstOrThrow({ where: { name: parentName }, select: { id: true } });
  await callAction(owner, "/projects", action("projects.createProject"), [
    { name: childName, parentId: parent.id },
  ]);
  const child = await db.project.findFirstOrThrow({ where: { name: childName }, select: { id: true } });

  await callAction(owner, "/projects", action("projects.setProjectArchived"), [child.id, true]);
  await callAction(owner, "/projects", action("projects.setProjectArchived"), [parent.id, true]);
  await callAction(owner, "/projects", action("projects.setProjectArchived"), [parent.id, false]);

  expect((await db.project.findUniqueOrThrow({ where: { id: parent.id }, select: { archived: true } })).archived).toBe(false);
  const childState = await db.project.findUniqueOrThrow({
    where: { id: child.id },
    select: { archived: true, archivedByAncestor: true },
  });
  expect(childState).toEqual({ archived: true, archivedByAncestor: false });

  await db.project.delete({ where: { id: child.id } });
  await db.project.delete({ where: { id: parent.id } });
});

test("one capture can create only one ticket under concurrent confirmation", async () => {
  const title = `${TAG} single capture`;
  const submitted = await callAction(owner, "/capture", action("capture.submitCapture"), [
    { text: title, source: "WEB" },
  ]);
  const messageId = cuidFrom(submitted.body, "messageId");

  await Promise.all([
    callAction(owner, "/capture", action("capture.confirmCapture"), [
      { messageId, overrides: { projectId, title } },
    ]),
    callAction(owner, "/capture", action("capture.confirmCapture"), [
      { messageId, overrides: { projectId, title } },
    ]),
  ]);

  expect(await db.ticket.count({ where: { projectId, title } })).toBe(1);
  // The confirmation row is a short-lived replay lock, not history.
  expect(await db.ingestMessage.findUnique({ where: { id: messageId } })).toBeNull();

  await db.ticket.deleteMany({ where: { projectId, title } });
});

test("meeting confirmation is replay-safe", async () => {
  const title = `${TAG} meeting action`;
  const user = await db.user.findUniqueOrThrow({
    where: { email: OWNER },
    select: { id: true, memberships: { take: 1, select: { orgId: true } } },
  });
  const message = await db.ingestMessage.create({
    data: {
      orgId: user.memberships[0].orgId,
      authorId: user.id,
      source: "MOM",
      status: "PARSED",
      rawText: `${title} needs to be done.`,
      parsed: { actions: [{ title }] },
    },
  });
  const payload = {
    messageId: message.id,
    actions: [{ title, projectId, type: "TASK", priority: "MEDIUM" }],
  };

  await callAction(owner, "/capture", action("capture.confirmMeetingActions"), [payload]);
  const replay = await callAction(owner, "/capture", action("capture.confirmMeetingActions"), [payload]);

  expect(replay.body).toContain("Capture not found");
  expect(await db.ticket.count({ where: { projectId, title } })).toBe(1);

  await db.ticket.deleteMany({ where: { projectId, title } });
});

test("a run rejects unselected cases, incomplete completion, and post-close writes", async () => {
  const cases = await db.testCase.findMany({
    where: { projectId, archived: false },
    take: 2,
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  expect(cases).toHaveLength(2);

  const runName = `${TAG} membership run`;
  await callAction(owner, `/qa/${projectId}`, action("qa.createTestRun"), [
    { projectId, name: runName, testCaseIds: [cases[0].id] },
  ]);
  const runId = (await db.testRun.findFirstOrThrow({ where: { projectId, name: runName }, select: { id: true } })).id;

  const injected = await callAction(owner, `/qa/run/${runId}`, action("qa.recordResult"), [
    { testRunId: runId, testCaseId: cases[1].id, status: "PASS" },
  ]);
  expect(injected.body).toContain("Result not found");

  const incomplete = await callAction(owner, `/qa/run/${runId}`, action("qa.completeTestRun"), [runId]);
  expect(incomplete.body).toContain("1 untested");

  await callAction(owner, `/qa/run/${runId}`, action("qa.recordResult"), [
    { testRunId: runId, testCaseId: cases[0].id, status: "PASS" },
  ]);
  await callAction(owner, `/qa/run/${runId}`, action("qa.completeTestRun"), [runId]);
  const closedWrite = await callAction(owner, `/qa/run/${runId}`, action("qa.recordResult"), [
    { testRunId: runId, testCaseId: cases[0].id, status: "FAIL" },
  ]);
  expect(closedWrite.body).toContain("closed");
  expect((await db.testResult.findUniqueOrThrow({
    where: { testRunId_testCaseId: { testRunId: runId, testCaseId: cases[0].id } },
    select: { status: true },
  })).status).toBe("PASS");

  await db.testRun.delete({ where: { id: runId } });
});

test("concurrent failure filing links exactly one bug", async () => {
  const caseRow = await db.testCase.findFirstOrThrow({
    where: { projectId, archived: false },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  const runName = `${TAG} bug run`;
  await callAction(owner, `/qa/${projectId}`, action("qa.createTestRun"), [
    { projectId, name: runName, testCaseIds: [caseRow.id] },
  ]);
  const runId = (await db.testRun.findFirstOrThrow({ where: { projectId, name: runName }, select: { id: true } })).id;
  await callAction(owner, `/qa/run/${runId}`, action("qa.recordResult"), [
    { testRunId: runId, testCaseId: caseRow.id, status: "FAIL", notes: TAG },
  ]);

  const title = `${TAG} one bug`;
  await Promise.all([
    callAction(owner, `/qa/run/${runId}`, action("qa.fileBugFromFailure"), [
      { testRunId: runId, testCaseId: caseRow.id, title },
    ]),
    callAction(owner, `/qa/run/${runId}`, action("qa.fileBugFromFailure"), [
      { testRunId: runId, testCaseId: caseRow.id, title },
    ]),
  ]);

  const result = await db.testResult.findUniqueOrThrow({
    where: { testRunId_testCaseId: { testRunId: runId, testCaseId: caseRow.id } },
    select: { bugTicketId: true },
  });
  expect(result.bugTicketId).toBeTruthy();
  expect(await db.ticket.count({ where: { projectId, title } })).toBe(1);

  await db.testRun.delete({ where: { id: runId } });
  await db.ticket.deleteMany({ where: { projectId, title } });
});
