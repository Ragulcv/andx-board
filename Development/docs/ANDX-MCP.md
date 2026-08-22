# AndX Board MCP

The production board exposes a stateless Streamable HTTP MCP endpoint at:

```text
https://andx-board.vercel.app/api/mcp
```

Each teammate uses a personal token. MCP calls run as that person and use the
same organisation role, project role, validation, activity log, notification,
concurrency, and tenant-boundary checks as the web interface. Never share one
admin token across the team and never commit a token.

## 1. Create a personal token

1. Sign in to <https://andx-board.vercel.app/account>.
2. Under **Terminal access (MCP)**, name the connection and select **Create token**.
3. Copy the `andx_mcp_...` value immediately. It is displayed once, stored only
   as a SHA-256 digest by the board, and expires after 90 days.
4. Put it in your shell or secret manager:

   ```sh
   export ANDX_MCP_TOKEN='andx_mcp_replace_with_your_token'
   ```

Revoke a lost or unused token from the same Account page. Changing your board
password revokes every active MCP token as well.

## 2. Connect Codex

Codex supports Streamable HTTP servers with bearer tokens sourced from an
environment variable. Add this to `~/.codex/config.toml`, or to
`.codex/config.toml` inside a trusted project:

```toml
[mcp_servers.andx_board]
url = "https://andx-board.vercel.app/api/mcp"
bearer_token_env_var = "ANDX_MCP_TOKEN"
default_tools_approval_mode = "writes"
startup_timeout_sec = 20
tool_timeout_sec = 60
```

Start a new Codex session, run `/mcp`, and confirm `andx_board` is connected.
The `writes` policy lets reads run normally and asks for approval before board
mutations. Use `codex mcp list` from a shell to inspect configured servers.

## 3. Connect Claude Code

Claude Code expands environment variables in project-scoped `.mcp.json` files.
Add this file to the project in which the team should use the board:

```json
{
  "mcpServers": {
    "andx-board": {
      "type": "http",
      "url": "https://andx-board.vercel.app/api/mcp",
      "headers": {
        "Authorization": "Bearer ${ANDX_MCP_TOKEN}"
      }
    }
  }
}
```

Start Claude Code in that trusted project, approve the project MCP server, then
run `/mcp` or `claude mcp get andx-board` to verify the connection. The JSON
configuration can be committed because it references an environment variable;
the token itself must remain outside Git.

## Available operations

The server currently exposes 52 tools:

- Identity and reads: current user, project tree/board, ticket search/detail,
  delivery pulse, my work, activity, organisation map, sprints/retrospectives,
  QA workspace/run detail, context compliance/history/diff, capture history,
  and notifications.
- Projects and people: create/update/archive/restore/delete projects, set or
  remove project members, create/revoke invitations.
- Tickets: create/update/move/reorder/delete, comment, attach/remove pull requests.
- Sprints: create, start, complete with a retrospective, or cancel.
- QA: create/update/archive test cases, create runs, record results, file a
  deduplicated bug from a failure, complete or abandon runs.
- Capture and context: parse/confirm/reject quick capture, parse/confirm meeting
  actions, and submit a CLAUDE.md context snapshot.
- Notifications: list, mark one read, or mark all read.

Destructive tools are marked as destructive in MCP metadata. The server also
instructs agents to read IDs first and seek confirmation before destructive work.

## Example requests

After connecting, ask Codex or Claude Code naturally:

```text
Show me the delivery risks across all active sprints.
Find every open critical bug in Tap Trading.
Move TAP-42 to In review and add a comment explaining why.
Plan a sprint for DeFi Sensei from 2026-08-24 to 2026-09-04.
Show the last three sprint retros and recurring problems.
Create a QA run for release 1.8.0 and use all active test cases.
Show who is overdue on context submissions.
Turn these meeting notes into draft actions, but let me review before filing.
```

For changes, the agent should resolve project, column, sprint, case, and person
IDs with read tools rather than guessing them.

## Troubleshooting

- `401 Invalid or expired AndX MCP token`: create a new token or check that
  `ANDX_MCP_TOKEN` is exported in the environment that launches the client.
- Connected but a write is denied: the token works; the board role does not
  permit that operation. Adjust project membership in Team/Project members.
- Claude Code says pending approval: start it interactively in the project and
  approve the `.mcp.json` entry, then check `/mcp`.
- Codex does not see a newly edited config: start a new Codex session and inspect
  `/mcp` or `codex mcp list`.
- Invitations report an email warning: configure Resend in Vercel, or use the
  web Team flow after email delivery is available.

## Security and operations

- Tokens are user- and organisation-scoped, hashed at rest, time-limited,
  individually revocable, and never accepted in query strings.
- Browser-origin requests are same-origin only; native MCP clients omit Origin.
- Responses are `no-store`; malformed, revoked, and expired credentials receive
  the same authentication failure.
- Token use updates `lastUsedAt` at most once every five minutes to avoid adding
  a database write to every MCP call.
- Use one connection per device/client. Revoke it when the device changes hands.
