import { expect, test } from "@playwright/test";
import { login, RUN_TAG } from "./_qa-capture-utils";

const CONNECTION_NAME = `MCP browser verification ${RUN_TAG}`;
const initialize = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "andx-playwright", version: "1.0.0" },
  },
};

test("a user creates, uses, hides and revokes a personal MCP token", async ({ page }) => {
  await login(page);
  await page.goto("/account");

  const card = page.getByRole("heading", { name: "Terminal access (MCP)" }).locator("..");
  await card.getByLabel("Connection name").fill(CONNECTION_NAME);
  await card.getByRole("button", { name: "Create token" }).click();

  const secret = (await card.locator("code").filter({ hasText: /^andx_mcp_/ }).innerText()).trim();
  expect(secret).toMatch(/^andx_mcp_[A-Za-z0-9_-]{43}$/);
  await expect(card.getByText(CONNECTION_NAME, { exact: true })).toBeVisible();

  const connected = await page.request.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: "application/json, text/event-stream",
    },
    data: initialize,
    failOnStatusCode: false,
  });
  expect(connected.status()).toBe(200);
  expect(connected.headers()["content-type"]).toContain("application/json");
  const body = await connected.json();
  expect(body.result.serverInfo.name).toBe("andx-board");

  await page.reload();
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0);

  const tokenRow = page.getByText(CONNECTION_NAME, { exact: true }).locator("..").locator("..");
  await tokenRow.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText(CONNECTION_NAME, { exact: true })).toHaveCount(0);

  const revoked = await page.request.post("/api/mcp", {
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: "application/json, text/event-stream",
    },
    data: initialize,
    failOnStatusCode: false,
  });
  expect(revoked.status()).toBe(401);
});

test("the MCP endpoint returns JSON auth errors instead of browser redirects", async ({ request }) => {
  const response = await request.post("/api/mcp", {
    data: initialize,
    failOnStatusCode: false,
  });
  expect(response.status()).toBe(401);
  expect(response.headers()["content-type"]).toContain("application/json");
  await expect(response.json()).resolves.toMatchObject({
    error: { message: "Invalid or expired AndX MCP token" },
  });
});
