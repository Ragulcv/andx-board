import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  USERS,
  formatLogs,
  resetOnboarding,
  seriousOnly,
  submitLogin,
  walkTour,
  watchConsole,
} from "./support";

/**
 * Finishing the tour is a real write, so each test uses a different seeded
 * account that starts un-onboarded. That keeps the whole file to one reset at
 * each end rather than a database round trip per test — the local dev Postgres
 * proxy has a small connection ceiling and refuses extra dials under load.
 */
const TOUR_USERS = [
  USERS.dev.email,
  USERS.qa.email,
  "yogesh@andx.global",
  "aravind@andx.global",
  "steve@andx.global",
];

// Generous: the reset waits for the dev server's connection pool to release a
// slot, which only happens once the app has been idle for a moment.
test.beforeAll(async () => {
  test.setTimeout(120_000);
  await resetOnboarding(TOUR_USERS);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await resetOnboarding(TOUR_USERS);
});

test("a user who has not onboarded is sent to the tour", async ({ page }) => {
  await page.goto("/login");
  await submitLogin(page, "yogesh@andx.global", PASSWORD);

  await expect(page).toHaveURL("/onboarding");
  await expect(page.getByRole("heading", { name: "Welcome, Yogesh" })).toBeVisible();
  // The tour replaces the shell rather than sitting inside it.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);

  // It guards deep links too, not only the overview.
  for (const path of ["/my", "/capture", "/context"]) {
    await page.goto(path);
    await expect(page).toHaveURL("/onboarding");
  }
});

test("the dev track runs end to end and lands in the app", async ({ page }) => {
  const logs = watchConsole(page);

  await page.goto("/login");
  await submitLogin(page, USERS.dev.email, PASSWORD);
  await expect(page).toHaveURL("/onboarding");
  await expect(
    page.getByRole("heading", { name: `Welcome, ${USERS.dev.name}` }),
  ).toBeVisible();

  const titles = await walkTour(page);

  // Dev-flavoured content, and the closing screen every track shares.
  expect(titles).toEqual([
    "Your board",
    "This week",
    "Log it in one line",
    "Voice or typing?",
    "Link the PR",
    "CLAUDE.md, every 3 days",
    "90 percent machine, 10 percent you",
  ]);

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  // Onboarding-gated pages stop redirecting once the tour is done.
  for (const path of ["/my", "/capture", "/context"]) {
    await page.goto(path);
    await expect(page).toHaveURL(path);
  }

  // And the tour itself is a one-time thing.
  await page.goto("/onboarding");
  await expect(page).toHaveURL("/");

  expect(formatLogs(seriousOnly(logs))).toBe("");
});

test("the QA track is QA-flavoured and completes", async ({ page }) => {
  const logs = watchConsole(page);

  await page.goto("/login");
  await submitLogin(page, USERS.qa.email, PASSWORD);
  await expect(page).toHaveURL("/onboarding");
  await expect(
    page.getByRole("heading", { name: `Welcome, ${USERS.qa.name}` }),
  ).toBeVisible();

  const titles = await walkTour(page);

  // Divya holds a QA seat on two projects, so she must get the QA tour.
  expect(titles).toEqual([
    "Test cases, not tickets",
    "What are you testing?",
    "Run a build",
    "A failure becomes a bug",
    "When a case fails",
    "Build quality",
    "90 percent machine, 10 percent you",
  ]);

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  expect(formatLogs(seriousOnly(logs))).toBe("");
});

test("Back returns to the previous step and keeps the answer", async ({
  page,
}) => {
  await page.goto("/login");
  await submitLogin(page, "aravind@andx.global", PASSWORD);
  await expect(page).toHaveURL("/onboarding");

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();

  const option = page.locator('[role="group"]').getByRole("button").first();
  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Log it in one line" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This week" })).toBeVisible();
  await expect(
    page.locator('[role="group"]').getByRole("button").first(),
  ).toHaveAttribute("aria-pressed", "true");

  // Back is disabled on the first screen rather than dropping out of the tour.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Back", exact: true }),
  ).toBeDisabled();
});

test("Skip finishes the tour without walking it", async ({ page }) => {
  await page.goto("/login");
  await submitLogin(page, "steve@andx.global", PASSWORD);
  await expect(page).toHaveURL("/onboarding");

  await page.getByRole("button", { name: "Skip", exact: true }).click();

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});

test("an already-onboarded user never sees the tour", async ({ page }) => {
  await page.goto("/login");
  await submitLogin(page, USERS.owner.email, PASSWORD);
  await expect(page).toHaveURL("/");

  await page.goto("/onboarding");
  await expect(page).toHaveURL("/");
});
