import { expect, type Page } from "@playwright/test";
import { execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCb);

/**
 * Shared helpers for the smoke suite. Not named *.spec.ts on purpose so
 * Playwright does not try to collect it as a test file.
 */

export const PASSWORD = process.env.E2E_PASSWORD ?? "changeme123";

export const USERS = {
  owner: {
    email: process.env.E2E_OWNER_EMAIL ?? "simba4web3@gmail.com",
    name: "Ragul",
  },
  admin: { email: "pranav@andx.global", name: "Pranav" },
  dev: { email: "ritik@andx.global", name: "Ritik" },
  qa: { email: "divya@andx.global", name: "Divya" },
} as const;

/** Every project in the seeded org, in the order a full-access viewer sees them. */
export const ALL_PROJECTS = [
  "AndX Global",
  "AXIA",
  "AndX Pay",
  "DeFi Sensei",
  "Perpetuals",
  "Tap Trading",
  "Prediction Market",
  "Meme Terminal",
] as const;

export type ConsoleLog = {
  /** "console" for console.error, "pageerror" for an uncaught exception. */
  kind: "console" | "pageerror";
  text: string;
  url: string;
};

/**
 * Next dev logs a few things that are noise for a smoke run: the fast-refresh
 * chatter and failed favicon fetches. Everything else is worth reporting.
 */
const IGNORED = [
  /\[Fast Refresh\]/i,
  /Download the React DevTools/i,
  /favicon\.ico/i,
  /net::ERR_ABORTED/i,
];

function isNoise(text: string): boolean {
  return IGNORED.some((re) => re.test(text));
}

/**
 * Attach console.error and pageerror listeners. Returns the live array so a
 * test can assert on it after navigating.
 */
export function watchConsole(page: Page): ConsoleLog[] {
  const logs: ConsoleLog[] = [];

  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (isNoise(text)) return;
    logs.push({ kind: "console", text, url: page.url() });
  });

  page.on("pageerror", (err) => {
    const text = `${err.name}: ${err.message}`;
    if (isNoise(text)) return;
    logs.push({ kind: "pageerror", text, url: page.url() });
  });

  return logs;
}

/** The subset that indicates a genuine React problem rather than a warning. */
const SERIOUS = [
  /hydrat/i,
  /unique "key" prop/i,
  /did not match/i,
  /Cannot update a component/i,
  /Maximum update depth/i,
  /is not a function/i,
  /undefined is not an object/i,
  /Cannot read propert/i,
];

export function seriousOnly(logs: ConsoleLog[]): ConsoleLog[] {
  return logs.filter(
    (l) => l.kind === "pageerror" || SERIOUS.some((re) => re.test(l.text)),
  );
}

export function formatLogs(logs: ConsoleLog[]): string {
  return logs.map((l) => `[${l.kind}] ${l.url}\n  ${l.text}`).join("\n");
}

/** Fill and submit the sign-in form. Does not assert where it lands. */
export async function submitLogin(
  page: Page,
  identifier: string,
  password: string,
) {
  await page.getByLabel("Email or username").fill(identifier);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Sign in and wait for the app shell. Use for tests that start signed in. */
export async function login(
  page: Page,
  email: string,
  password: string = PASSWORD,
) {
  await page.goto("/login");
  await submitLogin(page, email, password);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
}

/** The desktop sidebar. Scoping to it keeps project assertions off page content. */
export function sidebar(page: Page) {
  return page.locator("aside");
}

// 127.0.0.1 rather than localhost: the dev Postgres binds IPv4 only and Node
// resolves localhost to ::1 first.
const TEST_DB_URL =
  process.env.E2E_DATABASE_URL ??
  "postgres://postgres:postgres@127.0.0.1:51214/template1?sslmode=disable";

const RESET_SCRIPT = `
const { Client } = require("pg");
const emails = JSON.parse(process.argv[1]);
const c = new Client({ connectionString: process.argv[2] });
c.on("error", () => {});
c.connect()
  .then(async () => {
    await c.query(
      'delete from "OnboardingProgress" where "userId" in (select id from "User" where email = any($1::text[]))',
      [emails],
    );
    await c.query(
      'update "User" set "onboardedAt" = null where email = any($1::text[])',
      [emails],
    );
    await c.end();
    process.exit(0);
  })
  .catch(() => process.exit(1));
`;

/**
 * Put seeded accounts back to "never onboarded". Completing the tour is a real
 * write, so a test that walks it must be able to undo itself or it only ever
 * passes once.
 *
 * Runs in a child process and retries. The local Prisma dev Postgres proxy tops
 * out at ten connections — exactly the dev server's pool size — so while the app
 * is under load an extra dial is reset rather than queued, and the reset arrives
 * as an asynchronous socket error that would otherwise take the whole worker
 * down instead of failing one attempt.
 */
export async function resetOnboarding(emails: string[]) {
  let lastError: unknown;

  for (let attempt = 0; attempt < 25; attempt++) {
    try {
      await execFile(
        process.execPath,
        ["-e", RESET_SCRIPT, JSON.stringify(emails), TEST_DB_URL],
        { cwd: process.cwd(), timeout: 10_000 },
      );
      return;
    } catch (err) {
      lastError = err;
      // The pool only gives a slot back about half a minute after the app goes
      // quiet, so this has to be patient rather than merely persistent.
      await new Promise((r) => setTimeout(r, Math.min(400 * (attempt + 1), 3000)));
    }
  }

  throw new Error(
    `Could not reset onboarding for ${emails.join(", ")}: ${String(lastError)}`,
  );
}

/**
 * Walk the whole tour: answer every question that appears, press Next through
 * each step, then finish on the closing screen. Returns the step titles seen so
 * a caller can assert the track was the right one.
 */
export async function walkTour(page: Page): Promise<string[]> {
  const titles: string[] = [];
  const counter = page.getByText(/^\d+ of \d+$/);
  await expect(counter).toBeVisible();

  const total = Number(
    (await counter.textContent())?.match(/of (\d+)/)?.[1] ?? "0",
  );
  expect(total).toBeGreaterThan(1);

  for (let i = 1; i < total; i++) {
    await expect(counter).toHaveText(`${i} of ${total}`);
    titles.push((await page.getByRole("heading", { level: 2 }).textContent()) ?? "");

    // Questions render as a labelled group of toggle buttons; answer the first
    // option so the tour records a real answer rather than an empty one.
    const group = page.locator('[role="group"]');
    if (await group.count()) {
      await group.getByRole("button").first().click();
    }

    await page.getByRole("button", { name: "Next", exact: true }).click();
  }

  await expect(counter).toHaveText(`${total} of ${total}`);
  titles.push((await page.getByRole("heading", { level: 2 }).textContent()) ?? "");
  await page.getByRole("button", { name: "Get started", exact: true }).click();

  return titles;
}
