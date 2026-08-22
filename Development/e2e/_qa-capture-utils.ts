import { expect, type Page } from "@playwright/test";

/**
 * Helpers shared by the QA and capture smoke suites.
 *
 * Deliberately not a Playwright fixture file: the suites run serially against a
 * live seeded database, and a plain module keeps the login and console-capture
 * mechanics visible in the specs that use them.
 */

export const OWNER = {
  email: process.env.E2E_OWNER_EMAIL ?? "simba4web3@gmail.com",
  password: process.env.E2E_PASSWORD ?? "changeme123",
};

/** Sign in through the real form — the app is invite-only and JWT-backed. */
export async function login(page: Page): Promise<void> {
  await page.goto("/login");
  await page.locator("#identifier").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
}

export type ConsoleLog = { kind: "console.error" | "pageerror"; url: string; text: string };

/**
 * Next.js dev noise that says nothing about this app. Everything else is a
 * finding and is asserted on at the end of each suite.
 */
const IGNORED = [
  /Download the React DevTools/i,
  /\[Fast Refresh\]/i,
  /favicon\.ico/i,
  /Failed to load resource: the server responded with a status of 404/i,
];

/** Attach console/pageerror collectors. Returns the (growing) list of findings. */
export function collectConsole(page: Page): ConsoleLog[] {
  const logs: ConsoleLog[] = [];

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (IGNORED.some((rx) => rx.test(text))) return;
    logs.push({ kind: "console.error", url: page.url(), text });
  });

  page.on("pageerror", (err) => {
    logs.push({ kind: "pageerror", url: page.url(), text: err.message });
  });

  return logs;
}

export function formatLogs(logs: ConsoleLog[]): string {
  return logs.map((l) => `[${l.kind}] ${l.url}\n  ${l.text}`).join("\n");
}

/** The href of the AndX Pay card on /qa, which carries its project id. */
export async function andxPayProjectId(page: Page): Promise<string> {
  await page.goto("/qa");
  // Scoped to the card grid: the sidebar tree links the same project at /p/<id>.
  const link = page.locator('a[href^="/qa/"]').filter({ hasText: "AndX Pay" }).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute("href");
  const id = href?.split("/").pop();
  expect(id, "AndX Pay card should link to /qa/<projectId>").toBeTruthy();
  return id as string;
}

/** Suffix that keeps repeated runs of this suite from colliding on titles. */
export const RUN_TAG = `e2e-${Date.now().toString(36)}`;
