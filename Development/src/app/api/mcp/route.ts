import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { runAsViewer } from "@/lib/access";
import { authenticateMcpRequest } from "@/lib/mcp/auth";
import { createAndxMcpServer } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonRpcError(status: number, message: string) {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

function secure(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("Vary", "Authorization");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function POST(request: Request) {
  // Native MCP clients normally omit Origin. If a browser supplies it, accept
  // only this deployment's own origin to block cross-site token use.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonRpcError(403, "Origin not allowed");
  }

  const viewer = await authenticateMcpRequest(request);
  if (!viewer) {
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Invalid or expired AndX MCP token" }, id: null }),
      {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "WWW-Authenticate": 'Bearer realm="AndX Board MCP"',
        },
      },
    );
  }

  try {
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const server = createAndxMcpServer(viewer);
    await server.connect(transport);
    const response = await runAsViewer(viewer, () => transport.handleRequest(request));
    return secure(response);
  } catch (error) {
    console.error("[api/mcp]", error);
    return jsonRpcError(500, "AndX MCP request failed");
  }
}

export async function GET() {
  return jsonRpcError(405, "This stateless MCP endpoint accepts POST requests only");
}

export async function DELETE() {
  return jsonRpcError(405, "This stateless MCP endpoint does not use sessions");
}
