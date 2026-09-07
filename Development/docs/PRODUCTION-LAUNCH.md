# AndX Board production launch

Production URL: <https://andx-board.vercel.app>

This checklist is written for the current Vercel + Neon deployment. Never put
API keys, database URLs, passwords, or MCP tokens in Git, screenshots, chat, or
this file.

## 1. Current production configuration

These variables are already configured in Vercel:

- `DATABASE_URL`
- `AUTH_SECRET`
- `NEXT_PUBLIC_APP_URL`
- `CRON_SECRET`

These variables are not configured yet:

- `RESEND_API_KEY`
- `EMAIL_FROM`
- `OPENROUTER_API_KEY`
- `OPENROUTER_MODEL`

The board, normal CRUD workflows, authentication, QA workspace, sprints, and
MCP do not require Resend or OpenRouter. Resend is needed for email delivery.
OpenRouter is optional and only improves natural-language capture, meeting-note
extraction, and context analysis; those flows have non-AI fallbacks.

## 2. Configure Resend email

1. Create or sign in to the organisation's Resend account.
2. In **Domains**, add a dedicated sending subdomain such as
   `notifications.andx.global`.
3. Add every DNS record Resend shows at the domain's DNS provider and wait until
   the domain is marked **Verified**.
4. In **API Keys**, create a key restricted to sending from that domain.
5. In Vercel, open the `andx-board` project, then **Settings → Environment
   Variables**. Add both variables for **Production**:

   ```text
   RESEND_API_KEY=re_...
   EMAIL_FROM=AndX Board <board@notifications.andx.global>
   ```

6. Redeploy the latest production deployment so the function receives the new
   variables.
7. Verify all three mail flows with real inboxes: invite a disposable teammate,
   request a password reset, and assign a ticket to another user.

The sender address must use the domain actually verified in Resend. Do not use
a personal Gmail address as `EMAIL_FROM`; Ragul's Gmail address can remain the
owner account and recipient address.

## 3. Optional OpenRouter configuration

Skip this section for launch if AI parsing is not needed today. No voice API is
used anywhere in the application.

If natural-language parsing is approved later, create a restricted OpenRouter
key and add these Production variables in Vercel:

```text
OPENROUTER_API_KEY=sk-or-v1-...
OPENROUTER_MODEL=<approved model identifier>
```

Redeploy after saving them. The application has timeouts and per-user/per-org
quotas, but billing limits should also be set in the OpenRouter account.

## 4. Connect teammates through MCP

MCP is already hosted at:

```text
https://andx-board.vercel.app/api/mcp
```

Each teammate must use their own board account and token:

1. Sign in and open <https://andx-board.vercel.app/account>.
2. Under **Terminal access (MCP)**, create a named 90-day token.
3. Copy the one-time `andx_mcp_...` value into the teammate's shell secret
   manager as `ANDX_MCP_TOKEN`.
4. Never commit or share that value. Revoke lost or retired-device tokens from
   the Account page.

Codex configuration (`~/.codex/config.toml` or trusted project config):

```toml
[mcp_servers.andx_board]
url = "https://andx-board.vercel.app/api/mcp"
bearer_token_env_var = "ANDX_MCP_TOKEN"
default_tools_approval_mode = "writes"
startup_timeout_sec = 20
tool_timeout_sec = 60
```

Claude Code project configuration (`.mcp.json`):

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

Start a new client session and verify the connection with `/mcp`. The server
exposes 51 tools for board reads and controlled CRUD across projects, tickets,
sprints, retrospectives, QA, team access, context, notifications, and temporary
capture. Detailed examples are in [ANDX-MCP.md](ANDX-MCP.md).

## 5. Data-cleanup boundary

The launch migration clears every legacy Capture history row. New Capture rows
exist only while a user reviews a draft; they are deleted after file/discard and
abandoned drafts are purged after 24 hours when Capture is next opened.

Projects, tickets, users, memberships, sprints, QA cases/runs, activity, and MCP
tokens are not part of that cleanup. A broader production reset must specify
which of those records should survive, especially the organisation tree and
administrator accounts.

## 6. Go-live verification

- Sign in on desktop and a real mobile browser.
- Confirm the mobile navigation, project board, ticket dialog, Delivery Pulse,
  QA workspace, organisation tree, Team, Capture, and Account pages fit without
  page-level horizontal overflow.
- Confirm Capture has no microphone and no Recent/history section.
- Create, move, edit, comment on, and delete one temporary ticket.
- Create and revoke one temporary MCP token, then connect from Codex or Claude
  Code and perform one read plus one approved temporary-ticket lifecycle.
- Test invite, password-reset, and assignment emails after Resend is configured.
- Confirm every teammate has the minimum org/project role needed for their job.
- Keep one Neon recovery branch until the launch is accepted by QA.
