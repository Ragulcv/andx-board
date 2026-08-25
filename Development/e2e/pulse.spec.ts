import { expect, test, type Page } from "@playwright/test";
import {
  PASSWORD,
  USERS,
  formatLogs,
  login,
  seriousOnly,
  watchConsole,
  type ConsoleLog,
} from "./support";

test.describe.configure({ mode: "serial" });

const TAG = `e2e-${Date.now().toString(36)}`;
const SPRINT = `AXIA Pulse ${TAG}`;
const CANCELLED_SPRINT = `AXIA Cancel ${TAG}`;
const REVIEW = "Delivery pulse smoke test: sprint lifecycle completed successfully.";

let page: Page;
let logs: ConsoleLog[];

function sprintRow(name: string) {
  return page.getByRole("listitem").filter({ hasText: name }).first();
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  page = await context.newPage();
  logs = watchConsole(page);
  await login(page, USERS.owner.email, PASSWORD);
});

test.afterAll(async () => {
  expect(formatLogs(seriousOnly(logs))).toBe("");
  await page.context().close();
});

test("opens from the sidebar and explains current delivery health", async () => {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", {
    name: "Delivery pulse",
  }).click();

  await expect(page).toHaveURL("/pulse");
  await expect(page.getByRole("heading", { name: "Delivery pulse", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Delivery summary" })).toBeVisible();
  await expect(page.getByText("Sprint 1 — September launch").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Needs attention", level: 2 })).toBeVisible();
});

test("filters the prioritized attention queue", async () => {
  await page.goto("/pulse");
  const allRows = page.locator("section[aria-labelledby='attention'] li");
  const before = await allRows.count();
  expect(before).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Stale", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stale", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  const staleRows = page.locator("section[aria-labelledby='attention'] li");
  expect(await staleRows.count()).toBeGreaterThan(0);
  for (const row of await staleRows.all()) {
    await expect(row.getByText(/\d+d stale/)).toBeVisible();
  }
});

test("plans, starts and completes a sprint with a review", async () => {
  await page.goto("/pulse");
  await page.getByRole("button", { name: "Plan sprint" }).click();

  const create = page.getByRole("dialog");
  const axiaId = await create
    .getByLabel("Project")
    .locator("option")
    .filter({ hasText: /AXIA \(/ })
    .getAttribute("value");
  expect(axiaId).toBeTruthy();
  await create.getByLabel("Project").selectOption(axiaId!);
  await create.getByLabel("Sprint name").fill(SPRINT);
  await create.getByLabel("Goal").fill("Prove the delivery pulse sprint lifecycle end to end.");
  await create.getByRole("button", { name: "Plan sprint" }).click();
  await expect(create).toBeHidden();

  const planned = sprintRow(SPRINT);
  await expect(planned).toBeVisible();
  await expect(planned.getByRole("link", { name: `Open ${SPRINT} board` })).toHaveAttribute(
    "href",
    /^\/p\//,
  );
  await planned.getByRole("button", { name: `Actions for ${SPRINT}` }).click();
  await page.getByRole("menuitem", { name: "Start sprint" }).click();

  const active = sprintRow(SPRINT);
  await expect(active.getByText("Active", { exact: true })).toBeVisible();
  await active.getByRole("button", { name: `Actions for ${SPRINT}` }).click();
  await page.getByRole("menuitem", { name: "Complete and review" }).click();

  const complete = page.getByRole("dialog");
  await complete.getByLabel("Sprint review").fill(REVIEW);
  await complete.getByRole("button", { name: "Complete sprint" }).click();
  await expect(complete).toBeHidden();
  await expect(
    page.locator("section[aria-labelledby='active-sprints']").getByText(SPRINT),
  ).toHaveCount(0);

  const reviewed = page
    .locator("section[aria-labelledby='recent-reviews']")
    .getByRole("listitem")
    .filter({ hasText: SPRINT });
  await expect(reviewed).toBeVisible();
  await expect(reviewed).toContainText(REVIEW);
});

test("a mistaken planned sprint can be cancelled safely", async () => {
  await page.goto("/pulse");
  await page.getByRole("button", { name: "Plan sprint" }).click();
  const create = page.getByRole("dialog");
  const axiaId = await create
    .getByLabel("Project")
    .locator("option")
    .filter({ hasText: /AXIA \(/ })
    .getAttribute("value");
  await create.getByLabel("Project").selectOption(axiaId!);
  await create.getByLabel("Sprint name").fill(CANCELLED_SPRINT);
  await create.getByRole("button", { name: "Plan sprint" }).click();

  const planned = sprintRow(CANCELLED_SPRINT);
  await planned.getByRole("button", { name: `Actions for ${CANCELLED_SPRINT}` }).click();
  await page.getByRole("menuitem", { name: "Cancel sprint" }).click();
  const confirm = page.getByRole("dialog", { name: `Cancel ${CANCELLED_SPRINT}?` });
  await confirm.getByRole("button", { name: "Cancel sprint" }).click();
  await expect(confirm).toBeHidden();
  await expect(sprintRow(CANCELLED_SPRINT)).toHaveCount(0);
});
