import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const endpoint = process.env.ANDX_MCP_TEST_URL ?? "http://127.0.0.1:3100/api/mcp";
const token = process.env.ANDX_MCP_TEST_TOKEN;
if (!token) throw new Error("ANDX_MCP_TEST_TOKEN is required");
const mode = process.env.ANDX_MCP_TEST_MODE ?? "full";

const client = new Client({ name: "andx-mcp-verifier", version: "1.0.0" });
const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
  requestInit: { headers: { Authorization: `Bearer ${token}` } },
});

type ToolPayload = Record<string, unknown>;

async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolPayload> {
  const response = await client.callTool({ name, arguments: args });
  if (response.isError) {
    const text = Array.isArray(response.content)
      ? response.content.map((item) => (item.type === "text" ? item.text : "")).join("\n")
      : "MCP tool failed";
    throw new Error(`${name}: ${text}`);
  }
  const text = Array.isArray(response.content)
    ? response.content.find((item) => item.type === "text")
    : null;
  if (!text || text.type !== "text") throw new Error(`${name}: missing text payload`);
  return JSON.parse(text.text) as ToolPayload;
}

function id(payload: ToolPayload, label: string) {
  const value = payload.id;
  if (typeof value !== "string") throw new Error(`${label}: missing id`);
  return value;
}

let projectId: string | null = null;

async function main() {
try {
  await client.connect(transport);

  const tools = await client.listTools();
  if (tools.tools.length < 52) throw new Error(`Expected at least 52 tools, found ${tools.tools.length}`);

  const identity = await call("who_am_i");
  if (identity.orgRole !== "OWNER" && identity.orgRole !== "ADMIN") {
    throw new Error("The integration verifier requires an org admin token");
  }

  if (mode === "read") {
    await call("list_projects");
    await call("get_delivery_pulse");
    console.log(`AndX MCP production reads verified: ${tools.tools.length} tools discovered.`);
    return;
  }

  if (mode === "ticket") {
    const projects = await call("list_projects");
    const roots = Array.isArray(projects) ? projects : [];
    const first = roots[0] as { id?: unknown } | undefined;
    if (typeof first?.id !== "string") throw new Error("list_projects returned no writable project");
    const suffix = Date.now().toString(36);
    const ticket = await call("create_ticket", {
      projectId: first.id,
      title: `MCP production smoke ${suffix}`,
      description: "Temporary ticket created and removed by the MCP production smoke test",
      priority: "LOW",
      type: "CHORE",
    });
    const ticketId = id(ticket, "create_ticket");
    await call("add_ticket_comment", { ticketId, body: "Production MCP write path verified." });
    await call("update_ticket", { ticketId, priority: "MEDIUM", size: "S" });
    await call("delete_ticket", { ticketId });
    console.log(`AndX MCP production ticket CRUD verified: ${tools.tools.length} tools discovered; no test ticket retained.`);
    return;
  }

  const suffix = Date.now().toString(36);
  const project = await call("create_project", {
    name: `MCP Validation ${suffix}`,
    color: "#5B5BD6",
    description: "Temporary isolated MCP integration test",
  });
  projectId = id(project, "create_project");

  await call("update_project", {
    projectId,
    description: "Updated through the AndX MCP verifier",
  });

  const board = await call("get_project_board", { projectId });
  const columns = board.columns;
  if (!Array.isArray(columns) || columns.length < 2) throw new Error("get_project_board: missing columns");
  const inProgress = columns.find(
    (column) => typeof column === "object" && column !== null && "category" in column && column.category === "IN_PROGRESS",
  ) as { id?: unknown } | undefined;
  if (typeof inProgress?.id !== "string") throw new Error("No in-progress column returned");

  const ticket = await call("create_ticket", {
    projectId,
    title: `MCP smoke ticket ${suffix}`,
    description: "Created by the isolated MCP verifier",
    type: "TASK",
    priority: "MEDIUM",
  });
  const ticketId = id(ticket, "create_ticket");

  await call("add_ticket_comment", { ticketId, body: "MCP comment round-trip verified." });
  await call("update_ticket", { ticketId, priority: "HIGH", size: "S" });
  await call("move_tickets", {
    projectId,
    moves: [{ ticketId, columnId: inProgress.id, order: 0 }],
  });
  const searched = await call("search_tickets", { query: String(ticket.key), state: "ALL" });
  if (searched.count !== 1) throw new Error("search_tickets did not find the created ticket");

  const sprint = await call("create_sprint", {
    projectId,
    name: `MCP Sprint ${suffix}`,
    goal: "Verify sprint lifecycle and retrospective",
    startDate: "2099-01-01",
    endDate: "2099-01-14",
  });
  const sprintId = id(sprint, "create_sprint");
  await call("start_sprint", { sprintId });
  await call("complete_sprint", {
    sprintId,
    review: "MCP validation retrospective: lifecycle and immutable metrics passed.",
  });

  const testCase = await call("create_test_case", {
    projectId,
    title: `MCP test case ${suffix}`,
    steps: [{ action: "Call the board through MCP", expected: "The operation succeeds" }],
    expectedResult: "The MCP response contains structured board data",
    severity: "MAJOR",
  });
  const testCaseId = id(testCase, "create_test_case");
  const run = await call("create_test_run", {
    projectId,
    name: `MCP test run ${suffix}`,
    buildLabel: "isolated-validation",
    testCaseIds: [testCaseId],
  });
  const testRunId = id(run, "create_test_run");
  await call("record_test_result", {
    testRunId,
    testCaseId,
    status: "PASS",
    notes: "Recorded through MCP",
  });
  await call("complete_test_run", { testRunId });

  await call("submit_context", {
    projectId,
    content: "# MCP validation\n\nThe remote AndX Board integration is being verified end to end.",
  });
  await call("mark_all_notifications_read");

  const capture = await call("submit_capture", {
    text: `Create an MCP capture verification task for ${suffix}`,
    source: "WEB",
  });
  const messageId = capture.messageId;
  if (typeof messageId !== "string") throw new Error("submit_capture: missing messageId");
  const capturedTicket = await call("confirm_capture", {
    messageId,
    overrides: { projectId, title: `MCP captured ticket ${suffix}` },
  });
  await call("delete_ticket", { ticketId: id(capturedTicket, "confirm_capture") });

  await call("set_test_case_archived", { testCaseId, archived: true });
  await call("delete_ticket", { ticketId });
  await call("delete_project", { projectId });
  projectId = null;

  console.log(`AndX MCP integration verified: ${tools.tools.length} tools, CRUD + sprint + QA + capture + context passed.`);
} finally {
  if (projectId) {
    try {
      await call("delete_project", { projectId });
    } catch (error) {
      console.error("MCP verifier cleanup failed", error);
    }
  }
  await client.close();
}
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
