import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Viewer } from "@/lib/access";
import {
  projectScope,
  requireProjectAccess,
} from "@/lib/access";
import { db } from "@/lib/db";
import {
  getActivityFeed,
  getBoard,
  getBuildQuality,
  getDeliveryPulse,
  getMyWork,
  getOrganizationMap,
  getProjectTree,
  getTicket,
} from "@/lib/queries";
import {
  createProject,
  deleteProject,
  removeProjectMember,
  setProjectArchived,
  updateProject,
  upsertProjectMember,
} from "@/lib/actions/projects";
import {
  addComment,
  attachPullRequest,
  createTicket,
  deleteTicket,
  moveTickets,
  removePullRequest,
  updateTicket,
} from "@/lib/actions/tickets";
import {
  cancelSprint,
  completeSprint,
  createSprint,
  startSprint,
} from "@/lib/actions/sprints";
import {
  abandonTestRun,
  archiveTestCase,
  completeTestRun,
  createTestCase,
  createTestRun,
  fileBugFromFailure,
  recordResult,
  updateTestCase,
} from "@/lib/actions/qa";
import {
  confirmCapture,
  confirmMeetingActions,
  getCaptureHistory,
  rejectCapture,
  submitCapture,
  submitMeetingNotes,
} from "@/lib/actions/capture";
import {
  getContextCompliance,
  getContextDiff,
  getContextHistory,
  submitContext,
} from "@/lib/actions/context";
import { markAllRead, markRead } from "@/lib/actions/notifications";
import { createInvite, revokeInvite } from "@/lib/actions/auth";

type BoardActionResult =
  | { ok: true; data?: unknown; warning?: string }
  | { ok: false; error: string };

const READ = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;
const WRITE = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;
const DESTRUCTIVE = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
} as const;

const projectRole = z.enum(["LEAD", "DEVELOPER", "QA", "VIEWER"]);
const orgRole = z.enum(["OWNER", "ADMIN", "MEMBER"]);
const ticketType = z.enum(["TASK", "BUG", "CHORE"]);
const priority = z.enum(["URGENT", "HIGH", "MEDIUM", "LOW"]);
const severity = z.enum(["BLOCKER", "CRITICAL", "MAJOR", "MINOR", "TRIVIAL"]);
const size = z.enum(["S", "M", "L", "XL"]);
const testStatus = z.enum(["PASS", "FAIL", "BLOCKED", "SKIPPED", "UNTESTED"]);
const qaStep = z.object({
  action: z.string().min(1).max(500),
  expected: z.string().max(500).default(""),
});

function serialized(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

function result(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(serialized(value), null, 2) }],
  };
}

function actionResult(value: BoardActionResult) {
  if (!value.ok) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: value.error }],
    };
  }
  const payload = value.data ?? { ok: true };
  return result(
    value.warning && typeof payload === "object" && payload !== null
      ? { ...payload, warning: value.warning }
      : payload,
  );
}

export function createAndxMcpServer(viewer: Viewer) {
  const server = new McpServer(
    { name: "andx-board", version: "1.0.0" },
    {
      instructions:
        "Operate the AndX Board as the authenticated user. Read first and never guess IDs. All permissions match the web app. Ask for confirmation before destructive calls. Sprint completion requires the retrospective in review. Prefer search_tickets before mutations, and return created keys/IDs to the user.",
    },
  );

  server.registerTool("who_am_i", {
    title: "Current AndX identity",
    description: "Show the user and organisation represented by this MCP token.",
    annotations: READ,
  }, async () => result(viewer));

  server.registerTool("list_projects", {
    title: "List projects",
    description: "List every visible project as the AndX organisation tree with work rollups.",
    annotations: READ,
  }, async () => result(await getProjectTree(viewer)));

  server.registerTool("get_project_board", {
    title: "Get project board",
    description: "Read a project, columns, tickets, labels, members, and open sprints. Use returned IDs for later writes.",
    inputSchema: { projectId: z.string().min(1) },
    annotations: READ,
  }, async ({ projectId }) => result(await getBoard(projectId, viewer)));

  server.registerTool("get_ticket", {
    title: "Get ticket",
    description: "Read one ticket including comments, labels, sprint, assignee, subtasks, and pull requests.",
    inputSchema: { ticketId: z.string().min(1) },
    annotations: READ,
  }, async ({ ticketId }) => {
    const ticket = await getTicket(ticketId, viewer);
    return ticket ? result(ticket) : { isError: true, content: [{ type: "text", text: "Ticket not found" }] };
  });

  server.registerTool("search_tickets", {
    title: "Search tickets",
    description: "Search visible tickets by text and filters. Returns newest updates first and is bounded to 100 rows.",
    inputSchema: {
      query: z.string().trim().max(200).optional(),
      projectId: z.string().optional(),
      assigneeId: z.string().optional(),
      sprintId: z.string().optional(),
      type: ticketType.optional(),
      state: z.enum(["OPEN", "CLOSED", "ALL"]).default("OPEN"),
      limit: z.number().int().min(1).max(100).default(50),
    },
    annotations: READ,
  }, async ({ query, projectId, assigneeId, sprintId, type, state, limit }) => {
    const scope = await projectScope(viewer);
    if (projectId) await requireProjectAccess(projectId, viewer);
    const rows = await db.ticket.findMany({
      where: {
        project: scope,
        ...(projectId ? { projectId } : {}),
        ...(assigneeId ? { assigneeId } : {}),
        ...(sprintId ? { sprintId } : {}),
        ...(type ? { type } : {}),
        ...(state === "OPEN" ? { closedAt: null } : state === "CLOSED" ? { closedAt: { not: null } } : {}),
        ...(query ? { OR: [
          { key: { contains: query, mode: "insensitive" } },
          { title: { contains: query, mode: "insensitive" } },
          { description: { contains: query, mode: "insensitive" } },
        ] } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: limit,
      select: {
        id: true, key: true, title: true, description: true, type: true, priority: true,
        severity: true, size: true, dueDate: true, closedAt: true, updatedAt: true,
        project: { select: { id: true, name: true, key: true } },
        column: { select: { id: true, name: true, category: true } },
        assignee: { select: { id: true, name: true, email: true } },
        sprint: { select: { id: true, name: true, status: true } },
      },
    });
    return result({ count: rows.length, tickets: rows });
  });

  server.registerTool("get_delivery_pulse", {
    title: "Get delivery pulse",
    description: "Read sprint progress and the prioritised overdue, blocked, stale, due-soon, and unassigned queue.",
    annotations: READ,
  }, async () => result(await getDeliveryPulse(viewer)));

  server.registerTool("get_my_work", {
    title: "Get my work",
    description: "List open tickets assigned to the authenticated user.",
    annotations: READ,
  }, async () => result(await getMyWork(viewer)));

  server.registerTool("list_activity", {
    title: "List activity",
    description: "Read recent activity visible to the authenticated user.",
    inputSchema: { limit: z.number().int().min(1).max(100).default(30) },
    annotations: READ,
  }, async ({ limit }) => result(await getActivityFeed(viewer, limit)));

  server.registerTool("list_team", {
    title: "List organisation map",
    description: "Read visible organisation leadership, people, project hierarchy, and project roles.",
    annotations: READ,
  }, async () => result(await getOrganizationMap(viewer)));

  server.registerTool("list_sprints", {
    title: "List sprints and retrospectives",
    description: "List project sprints in every lifecycle state, including completion metrics and retrospective review text.",
    inputSchema: { projectId: z.string().min(1), limit: z.number().int().min(1).max(100).default(50) },
    annotations: READ,
  }, async ({ projectId, limit }) => {
    await requireProjectAccess(projectId, viewer);
    return result(await db.sprint.findMany({
      where: { projectId }, orderBy: { startDate: "desc" }, take: limit,
      include: {
        tickets: { select: { id: true, key: true, title: true, closedAt: true } },
        testRuns: { select: { id: true, name: true, status: true, completedAt: true } },
      },
    }));
  });

  server.registerTool("get_qa_workspace", {
    title: "Get QA workspace",
    description: "Read test cases, runs, results, blocker bugs, and current build-quality score for a project.",
    inputSchema: { projectId: z.string().min(1) },
    annotations: READ,
  }, async ({ projectId }) => {
    await requireProjectAccess(projectId, viewer);
    const [quality, cases, runs, blockers] = await Promise.all([
      getBuildQuality(projectId, viewer),
      db.testCase.findMany({ where: { projectId }, orderBy: [{ archived: "asc" }, { updatedAt: "desc" }], take: 500 }),
      db.testRun.findMany({ where: { projectId }, orderBy: { startedAt: "desc" }, take: 100,
        include: { results: { select: { status: true } } } }),
      db.ticket.findMany({ where: { projectId, type: "BUG", closedAt: null }, orderBy: { createdAt: "desc" }, take: 100,
        select: { id: true, key: true, title: true, severity: true, priority: true } }),
    ]);
    return result({ quality, cases, runs, openBugs: blockers });
  });

  server.registerTool("get_test_run", {
    title: "Get test run",
    description: "Read a test run with every case, verdict, notes, tester, and linked bug.",
    inputSchema: { testRunId: z.string().min(1) },
    annotations: READ,
  }, async ({ testRunId }) => {
    const run = await db.testRun.findFirst({
      where: { id: testRunId, project: { orgId: viewer.orgId } },
      include: { project: true, results: { include: { testCase: true, bugTicket: { select: { id: true, key: true } }, executedBy: { select: { id: true, name: true, email: true } } } } },
    });
    if (!run) return { isError: true, content: [{ type: "text", text: "Test run not found" }] };
    await requireProjectAccess(run.projectId, viewer);
    return result(run);
  });

  server.registerTool("get_context_compliance", {
    title: "Get context compliance",
    description: "Show CLAUDE.md submission cadence and overdue contributors visible to this user.",
    annotations: READ,
  }, async () => result(await getContextCompliance()));

  server.registerTool("list_context_history", {
    title: "List context history",
    description: "List recent context submissions for one project.",
    inputSchema: { projectId: z.string().min(1), limit: z.number().int().min(1).max(100).default(20) },
    annotations: READ,
  }, async ({ projectId, limit }) => result(await getContextHistory(projectId, limit)));

  server.registerTool("get_context_submission", {
    title: "Get context submission",
    description: "Read a context submission, previous content, analysis, drift flags, and risks.",
    inputSchema: { submissionId: z.string().min(1) },
    annotations: READ,
  }, async ({ submissionId }) => actionResult(await getContextDiff(submissionId)));

  server.registerTool("list_capture_history", {
    title: "List capture history",
    description: "Read the authenticated user's recent quick-capture and meeting-note history.",
    inputSchema: { limit: z.number().int().min(1).max(50).default(20) },
    annotations: READ,
  }, async ({ limit }) => actionResult(await getCaptureHistory(limit)));

  server.registerTool("list_notifications", {
    title: "List notifications",
    description: "Read the authenticated user's notifications.",
    inputSchema: { unreadOnly: z.boolean().default(false), limit: z.number().int().min(1).max(100).default(50) },
    annotations: READ,
  }, async ({ unreadOnly, limit }) => result(await db.notification.findMany({
    where: { userId: viewer.id, ...(unreadOnly ? { readAt: null } : {}) },
    orderBy: { createdAt: "desc" }, take: limit,
  })));

  server.registerTool("create_project", {
    title: "Create project", description: "Create a top-level project (admin) or sub-project (parent lead/admin).",
    inputSchema: { name: z.string().min(1).max(80), parentId: z.string().nullable().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), description: z.string().max(500).optional() },
    annotations: WRITE,
  }, async (input) => actionResult(await createProject(input)));

  server.registerTool("update_project", {
    title: "Update project", description: "Update project name, colour, description, or PRD URL.",
    inputSchema: { projectId: z.string().min(1), name: z.string().min(1).max(80).optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), description: z.string().max(500).nullable().optional(), prdUrl: z.url().nullable().optional() },
    annotations: WRITE,
  }, async (input) => actionResult(await updateProject(input)));

  server.registerTool("set_project_archived", {
    title: "Archive or restore project", description: "Archive or restore a project and its inherited subtree state.",
    inputSchema: { projectId: z.string().min(1), archived: z.boolean() }, annotations: DESTRUCTIVE,
  }, async ({ projectId, archived }) => actionResult(await setProjectArchived(projectId, archived)));

  server.registerTool("delete_project", {
    title: "Delete project", description: "Permanently delete a leaf project and all of its work. Admin-only and irreversible.",
    inputSchema: { projectId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ projectId }) => actionResult(await deleteProject(projectId)));

  server.registerTool("set_project_member", {
    title: "Set project member", description: "Add a person to a project or change their project role.",
    inputSchema: { projectId: z.string().min(1), userId: z.string().min(1), role: projectRole }, annotations: WRITE,
  }, async (input) => actionResult(await upsertProjectMember(input)));

  server.registerTool("remove_project_member", {
    title: "Remove project member", description: "Remove a person's explicit access to a project.",
    inputSchema: { projectId: z.string().min(1), userId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ projectId, userId }) => actionResult(await removeProjectMember(projectId, userId)));

  const ticketFields = {
    columnId: z.string().optional(), title: z.string().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(), type: ticketType.optional(), priority: priority.optional(),
    severity: severity.nullable().optional(), size: size.nullable().optional(), assigneeId: z.string().nullable().optional(),
    sprintId: z.string().nullable().optional(), dueDate: z.iso.datetime().nullable().optional(), labelIds: z.array(z.string()).optional(),
  };
  server.registerTool("create_ticket", {
    title: "Create ticket", description: "Create a task, bug, or chore in a project. Read the board first for valid IDs.",
    inputSchema: { projectId: z.string().min(1), ...ticketFields, title: z.string().min(1).max(200) }, annotations: WRITE,
  }, async (input) => actionResult(await createTicket(input)));

  server.registerTool("update_ticket", {
    title: "Update ticket", description: "Update ticket fields, assignment, sprint, labels, due date, or column.",
    inputSchema: { ticketId: z.string().min(1), ...ticketFields }, annotations: WRITE,
  }, async (input) => actionResult(await updateTicket(input)));

  server.registerTool("move_tickets", {
    title: "Move or reorder tickets", description: "Atomically move one or more tickets to board columns and integer order positions.",
    inputSchema: { projectId: z.string().min(1), moves: z.array(z.object({ ticketId: z.string(), columnId: z.string(), order: z.number().int() })).min(1).max(500) }, annotations: WRITE,
  }, async (input) => actionResult(await moveTickets(input)));

  server.registerTool("delete_ticket", {
    title: "Delete ticket", description: "Permanently delete a ticket and its comments and linked records.",
    inputSchema: { ticketId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ ticketId }) => actionResult(await deleteTicket(ticketId)));

  server.registerTool("add_ticket_comment", {
    title: "Add ticket comment", description: "Add a comment to a ticket and notify its assignee when appropriate.",
    inputSchema: { ticketId: z.string().min(1), body: z.string().min(1).max(10_000) }, annotations: WRITE,
  }, async ({ ticketId, body }) => actionResult(await addComment(ticketId, body)));

  server.registerTool("attach_pull_request", {
    title: "Attach pull request", description: "Attach a pull-request URL to a ticket.",
    inputSchema: { ticketId: z.string().min(1), url: z.url() }, annotations: WRITE,
  }, async (input) => actionResult(await attachPullRequest(input)));

  server.registerTool("remove_pull_request", {
    title: "Remove pull request", description: "Remove a pull-request link from a ticket.",
    inputSchema: { pullRequestId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ pullRequestId }) => actionResult(await removePullRequest(pullRequestId)));

  server.registerTool("create_sprint", {
    title: "Create sprint", description: "Create a planned sprint. Dates use YYYY-MM-DD.",
    inputSchema: { projectId: z.string().min(1), name: z.string().min(1).max(80), goal: z.string().max(500).nullable().optional(), startDate: z.iso.date(), endDate: z.iso.date() }, annotations: WRITE,
  }, async (input) => actionResult(await createSprint(input)));

  server.registerTool("start_sprint", {
    title: "Start sprint", description: "Activate a planned sprint. A project may have only one active sprint.",
    inputSchema: { sprintId: z.string().min(1) }, annotations: WRITE,
  }, async ({ sprintId }) => actionResult(await startSprint(sprintId)));

  server.registerTool("complete_sprint", {
    title: "Complete sprint and retrospective", description: "Complete an active sprint and store its retrospective review and immutable metrics.",
    inputSchema: { sprintId: z.string().min(1), review: z.string().min(1).max(4000) }, annotations: WRITE,
  }, async (input) => actionResult(await completeSprint(input)));

  server.registerTool("cancel_sprint", {
    title: "Cancel sprint", description: "Cancel a planned or active sprint.",
    inputSchema: { sprintId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ sprintId }) => actionResult(await cancelSprint(sprintId)));

  server.registerTool("create_test_case", {
    title: "Create test case", description: "Create a reusable QA test case.",
    inputSchema: { projectId: z.string().min(1), title: z.string().min(1).max(200), preconditions: z.string().max(4000).optional(), steps: z.array(qaStep).min(1).max(60), expectedResult: z.string().max(4000).optional(), severity: severity.default("MAJOR") }, annotations: WRITE,
  }, async (input) => actionResult(await createTestCase(input)));

  server.registerTool("update_test_case", {
    title: "Update test case", description: "Update a reusable QA test case.",
    inputSchema: { testCaseId: z.string().min(1), title: z.string().min(1).max(200).optional(), preconditions: z.string().max(4000).nullable().optional(), steps: z.array(qaStep).min(1).max(60).optional(), expectedResult: z.string().max(4000).nullable().optional(), severity: severity.optional() }, annotations: WRITE,
  }, async (input) => actionResult(await updateTestCase(input)));

  server.registerTool("set_test_case_archived", {
    title: "Archive or restore test case", description: "Archive or restore a test case without rewriting historical run quality.",
    inputSchema: { testCaseId: z.string().min(1), archived: z.boolean().default(true) }, annotations: DESTRUCTIVE,
  }, async ({ testCaseId, archived }) => actionResult(await archiveTestCase(testCaseId, archived)));

  server.registerTool("create_test_run", {
    title: "Create test run", description: "Start an in-progress run with selected cases or all active project cases.",
    inputSchema: { projectId: z.string().min(1), name: z.string().min(1).max(120), buildLabel: z.string().max(80).optional(), sprintId: z.string().nullable().optional(), testCaseIds: z.array(z.string()).max(500).optional() }, annotations: WRITE,
  }, async (input) => actionResult(await createTestRun(input)));

  server.registerTool("record_test_result", {
    title: "Record test result", description: "Record or revise a verdict and notes for one case in an open run.",
    inputSchema: { testRunId: z.string().min(1), testCaseId: z.string().min(1), status: testStatus, notes: z.string().max(4000).nullable().optional() }, annotations: WRITE,
  }, async (input) => actionResult(await recordResult(input)));

  server.registerTool("file_bug_from_test_failure", {
    title: "File bug from failure", description: "Create and link one bug from a failed or blocked test result. Safe against duplicates.",
    inputSchema: { testRunId: z.string().min(1), testCaseId: z.string().min(1), title: z.string().min(1).max(200).optional(), severity: severity.optional() }, annotations: WRITE,
  }, async (input) => actionResult(await fileBugFromFailure(input)));

  server.registerTool("complete_test_run", {
    title: "Complete test run", description: "Complete a run only after every case has a verdict.",
    inputSchema: { testRunId: z.string().min(1) }, annotations: WRITE,
  }, async ({ testRunId }) => actionResult(await completeTestRun(testRunId)));

  server.registerTool("abandon_test_run", {
    title: "Abandon test run", description: "Close an in-progress test run as abandoned.",
    inputSchema: { testRunId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ testRunId }) => actionResult(await abandonTestRun(testRunId)));

  server.registerTool("submit_context", {
    title: "Submit CLAUDE.md context", description: "Store and analyse a developer or lead's current project context snapshot.",
    inputSchema: { projectId: z.string().min(1), content: z.string().min(20).max(200_000) }, annotations: WRITE,
  }, async (input) => actionResult(await submitContext(input)));

  server.registerTool("submit_capture", {
    title: "Parse quick capture", description: "Parse natural-language work into a reviewable ticket draft; call confirm_capture to file it.",
    inputSchema: { text: z.string().min(1).max(10_000), source: z.enum(["WEB", "WHATSAPP"]).default("WEB") }, annotations: WRITE,
  }, async (input) => actionResult(await submitCapture(input)));

  server.registerTool("confirm_capture", {
    title: "Confirm quick capture", description: "File a parsed quick-capture draft as exactly one ticket, with optional reviewed overrides.",
    inputSchema: { messageId: z.string().min(1), overrides: z.object({ title: z.string().min(1).max(200).optional(), description: z.string().max(10_000).nullable().optional(), type: ticketType.optional(), priority: priority.optional(), severity: severity.nullable().optional(), projectId: z.string().optional(), assigneeId: z.string().nullable().optional(), dueDate: z.iso.datetime().nullable().optional() }).optional() }, annotations: WRITE,
  }, async (input) => actionResult(await confirmCapture(input)));

  server.registerTool("reject_capture", {
    title: "Reject quick capture", description: "Reject a parsed capture without creating a ticket.",
    inputSchema: { messageId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async ({ messageId }) => actionResult(await rejectCapture(messageId)));

  server.registerTool("submit_meeting_notes", {
    title: "Parse meeting notes", description: "Extract reviewable action items from meeting notes; call confirm_meeting_actions to file selected items.",
    inputSchema: { notes: z.string().min(1).max(40_000), projectId: z.string().nullable().optional() }, annotations: WRITE,
  }, async (input) => actionResult(await submitMeetingNotes(input)));

  server.registerTool("confirm_meeting_actions", {
    title: "Confirm meeting actions", description: "Create selected, reviewed meeting actions as tickets.",
    inputSchema: { messageId: z.string().min(1), actions: z.array(z.object({ title: z.string().min(1).max(200), description: z.string().max(10_000).nullable().optional(), projectId: z.string().min(1), assigneeId: z.string().nullable().optional(), type: ticketType.default("TASK"), priority: priority.default("MEDIUM"), dueDate: z.iso.datetime().nullable().optional() })).min(1).max(40) }, annotations: WRITE,
  }, async (input) => actionResult(await confirmMeetingActions(input)));

  server.registerTool("create_invite", {
    title: "Invite team member", description: "Admin-only: invite a person with an organisation role and project grants. Requires configured email delivery.",
    inputSchema: { email: z.email(), orgRole, grants: z.array(z.object({ projectId: z.string(), role: projectRole })).default([]) }, annotations: WRITE,
  }, async (input) => actionResult(await createInvite(input)));

  server.registerTool("revoke_invite", {
    title: "Revoke invite", description: "Admin-only: revoke a pending team invitation.",
    inputSchema: { inviteId: z.string().min(1) }, annotations: DESTRUCTIVE,
  }, async (input) => actionResult(await revokeInvite(input)));

  server.registerTool("mark_notification_read", {
    title: "Mark notification read", description: "Mark one of the authenticated user's notifications as read.",
    inputSchema: { notificationId: z.string().min(1) }, annotations: WRITE,
  }, async ({ notificationId }) => actionResult(await markRead({ id: notificationId })));

  server.registerTool("mark_all_notifications_read", {
    title: "Mark all notifications read", description: "Mark all notifications for the authenticated user as read.",
    annotations: WRITE,
  }, async () => actionResult(await markAllRead()));

  return server;
}
