import { expect, test, type Browser, type Page } from "@playwright/test";
import {
  RUN_TAG,
  andxPayProjectId,
  collectConsole,
  formatLogs,
  login,
  type ConsoleLog,
} from "./_qa-capture-utils";

/**
 * QA module smoke suite.
 *
 * Serial and single-page on purpose: the flow is one story — write a case, run
 * it, fail it, file the bug, close the run — and each step depends on the row
 * the previous one wrote into the real database.
 */
test.describe.configure({ mode: "serial" });

const CASE_TITLE = `Refund a partial capture without double-crediting (${RUN_TAG})`;
const RUN_NAME = `Smoke regression ${RUN_TAG}`;
const BUILD_LABEL = `v0.0.0-${RUN_TAG}`;

let browserRef: Browser;
let page: Page;
let logs: ConsoleLog[];
/** AndX Pay. Resolved once, then reused by every test below. */
let projectId: string;
let runUrl: string;
/** Severity of each case in the new run, in execution order — the score's weights. */
const runSeverities: string[] = [];
/** The bug key filed from the first failure, so the duplicate check can assert on it. */
let bugKey: string;
let bugHref: string;

/** Read the build-quality number out of a /qa project card. */
async function cardScore(target: Page, projectName: string): Promise<number> {
  // `a[href^="/qa/"]` keeps this on the card grid; the sidebar links /p/<id>.
  const link = target.locator('a[href^="/qa/"]').filter({ hasText: projectName }).first();
  const text = (await link.innerText()).trim();
  const match = text.match(/^(\d{1,3})\s*\n?\s*out of 100/i);
  expect(match, `card for ${projectName} should start with a score`).toBeTruthy();
  return Number(match![1]);
}

/** Mirrors SEVERITY_WEIGHT in src/lib/queries.ts — the point of the whole score. */
const WEIGHT: Record<string, number> = {
  blocker: 16,
  critical: 8,
  major: 4,
  minor: 2,
  trivial: 1,
};

/**
 * The severity chip on the currently active case of the run screen. Lowercased
 * because the chip is styled `uppercase`, and innerText reports what is painted.
 */
async function activeSeverity(target: Page): Promise<string> {
  const chip = target
    .getByRole("region", { name: "Active test case" })
    .locator("span")
    .filter({ hasText: /^(Blocker|Critical|Major|Minor|Trivial)$/i })
    .first();
  return (await chip.innerText()).trim().toLowerCase();
}

/**
 * Select a tab, retrying until it takes.
 *
 * A click landing before React hydrates does nothing at all, and on a route this
 * suite navigates to repeatedly that is the difference between a real failure
 * and a coin flip.
 */
async function openTab(target: Page, name: RegExp | string): Promise<void> {
  const tab = target.getByRole("tab", { name });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * Open the execution screen and wait until it is actually interactive.
 *
 * The keyboard shortcuts live on a window listener that only exists after React
 * hydrates, and a keypress sent before then is silently dropped — the verdict
 * never reaches the server even though nothing on screen says so. Proving
 * hydration with a click that has to move the cursor is the only honest wait.
 */
async function gotoRun(target: Page, url: string): Promise<void> {
  await target.goto(url);
  const rows = target.getByRole("navigation", { name: "Cases in this run" }).getByRole("button");
  const activeCase = target.getByRole("region", { name: "Active test case" });
  await expect(async () => {
    await rows.nth(1).click();
    await expect(activeCase).toContainText("Case 2 of", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await rows.nth(0).click();
  await expect(activeCase).toContainText("Case 1 of");
}

/** Read one of the two Overview half-scores ("Test health" / "Bug load"). */
async function halfScore(target: Page, label: string): Promise<number> {
  const block = target.getByText(label, { exact: true }).locator("..");
  // App Router streams the route loading shell before the QA data arrives. A
  // bare innerText read can observe the previous page's card or the skeleton,
  // making a correct score look absent on a cold database connection.
  const score = block.locator("p").nth(1);
  await expect(score, `${label} should show a number`).toHaveText(/^\d{1,3}$/);
  return Number((await score.innerText()).trim());
}

test.beforeAll(async ({ browser }) => {
  browserRef = browser;
  const context = await browser.newContext();
  page = await context.newPage();
  logs = collectConsole(page);
  await login(page);
});

test.afterAll(async () => {
  // Never leave a run open, even when an assertion failed before every case was
  // recorded and the completion guard correctly refuses it.
  if (runUrl) {
    await page.goto(runUrl).catch(() => undefined);
    const complete = page.getByRole("button", { name: "Complete run" });
    if (await complete.count()) {
      await complete.click().catch(() => undefined);
      // Wait for the write to land: closing the context mid-action would abort it.
      await expect(page.getByText("This run is closed.", { exact: false }))
        .toBeVisible()
        .catch(() => undefined);
    }
    const abandon = page.getByRole("button", { name: "Abandon", exact: true });
    if (await abandon.count()) {
      await abandon.click().catch(() => undefined);
      await page.getByRole("dialog", { name: "Abandon this run?" })
        .getByRole("button", { name: "Abandon run" })
        .click()
        .catch(() => undefined);
      await expect(abandon).toHaveCount(0).catch(() => undefined);
    }
  }
  await page.context().close();
});

// ---------------------------------------------------------------------------
// 1. /qa index
// ---------------------------------------------------------------------------

test("qa index shows a severity-weighted score per visible project", async () => {
  await page.goto("/qa");
  await expect(page.getByRole("heading", { name: "Quality", level: 1 })).toBeVisible();

  // The explainer has to say what the number is NOT, or people read it as a pass rate.
  const explainer = page.getByText("What the build-quality score means").locator("..");
  await expect(explainer).toContainText("not a pass rate");
  await expect(explainer).toContainText("weighted by severity");
  await expect(explainer).toContainText("Passed severity points ÷ executed severity points × 100");
  await expect(explainer).toContainText("100 − (2 × open-bug severity points)");
  await expect(explainer).toContainText("Blocker 16 · Critical 8 · Major 4 · Minor 2 · Trivial 1");

  const cards = page.locator("ul > li").filter({ has: page.getByText("out of 100") });
  const count = await cards.count();
  expect(count, "seeded org should expose at least one project").toBeGreaterThan(0);

  for (let i = 0; i < count; i += 1) {
    const text = (await cards.nth(i).innerText()).trim();
    const match = text.match(/^(\d{1,3})\s*\n?\s*out of 100/i);
    expect(match, `card ${i} should lead with its score`).toBeTruthy();
    const score = Number(match![1]);
    expect(Number.isInteger(score)).toBe(true);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  }

  projectId = await andxPayProjectId(page);
});

// ---------------------------------------------------------------------------
// 2. Project workspace
// ---------------------------------------------------------------------------

test("project QA workspace switches between its three tabs", async () => {
  await page.goto(`/qa/${projectId}`);
  await expect(page.getByRole("heading", { name: "AndX Pay", level: 1 })).toBeVisible();

  const overviewTab = page.getByRole("tab", { name: /^Overview/ });
  const casesTab = page.getByRole("tab", { name: /^Test cases/ });
  const runsTab = page.getByRole("tab", { name: /^Runs/ });

  // Overview is the landing tab: both score halves, the tally and the blockers.
  await expect(overviewTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Test health", { exact: true })).toBeVisible();
  await expect(page.getByText("Bug load", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Latest run results" })).toBeVisible();
  await expect(page.getByRole("img", { name: /pass|No results recorded/i }).first()).toBeVisible();

  const blockers = page.getByRole("heading", { name: "Open blockers" }).locator("..");
  await expect(blockers).toBeVisible();
  // The seed leaves one BLOCKER bug open on AndX Pay.
  await expect(blockers.getByRole("link").first()).toBeVisible();

  await openTab(page, /^Test cases/);
  await expect(casesTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Severity" })).toBeVisible();

  await openTab(page, /^Runs/);
  await expect(runsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: /AndX Pay v0\.9 regression/ })).toBeVisible();

  await openTab(page, /^Overview/);
  await expect(page.getByText("Test health", { exact: true })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 3. Create a test case
// ---------------------------------------------------------------------------

test("creates a test case with the repeatable steps editor and it survives a reload", async () => {
  await page.goto(`/qa/${projectId}`);
  await openTab(page, /^Test cases/);
  await page.getByRole("button", { name: "New test case" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Title").fill(CASE_TITLE);
  await dialog
    .getByLabel("Preconditions")
    .fill("A captured payment of 1,000 AED with no prior refunds.");
  await dialog.getByLabel("Severity").selectOption("CRITICAL");

  // One empty row is seeded; add two more so the editor holds three.
  await dialog.getByRole("button", { name: "Add step" }).click();
  await dialog.getByRole("button", { name: "Add step" }).click();
  await expect(dialog.getByLabel(/^Step \d+ action$/)).toHaveCount(3);

  await dialog.getByLabel("Step 1 action").fill("Refund 400 AED of the capture");
  await dialog.getByLabel("Step 1 expected result").fill("One debit of 400 AED is written");
  await dialog.getByLabel("Step 2 action").fill("Refund the remaining 600 AED");
  await dialog.getByLabel("Step 2 expected result").fill("A second debit of 600 AED is written");
  await dialog.getByLabel("Step 3 action").fill("Open the daily settlement report");
  await dialog.getByLabel("Step 3 expected result").fill("Net settlement for the merchant is zero");

  // Remove the middle step: three go in, two come out.
  await dialog.getByRole("button", { name: "Remove step 2" }).click();
  await expect(dialog.getByLabel(/^Step \d+ action$/)).toHaveCount(2);
  await expect(dialog.getByLabel("Step 2 action")).toHaveValue("Open the daily settlement report");

  await dialog.getByRole("button", { name: "Create case" }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole("row").filter({ hasText: CASE_TITLE });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Critical");
  await expect(row.getByRole("cell", { name: "2", exact: true })).toBeVisible();

  // Reload and pick the tab up again — a case that only exists in React state is
  // not a test case.
  await page.reload();
  await openTab(page, /^Test cases/);
  await expect(page.getByRole("row").filter({ hasText: CASE_TITLE })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 4. Create a run
// ---------------------------------------------------------------------------

test("creates a test run from picked cases and lists it as in progress", async () => {
  await page.goto(`/qa/${projectId}`);
  await openTab(page, /^Runs/);
  await page.getByRole("button", { name: "New run" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  await dialog.getByLabel("Run name").fill(RUN_NAME);
  await dialog.getByLabel("Build label").fill(BUILD_LABEL);

  // Everything is pre-selected; clear it and pick three so the execution screen
  // has room to navigate.
  await dialog.getByRole("button", { name: "Clear all" }).click();
  const checkboxes = dialog.locator('input[type="checkbox"]');
  await checkboxes.nth(0).check();
  await checkboxes.nth(1).check();
  await checkboxes.nth(2).check();
  await expect(dialog.getByText("3 of", { exact: false })).toBeVisible();

  await dialog.getByRole("button", { name: "Start run" }).click();

  // Starting a run drops you straight into executing it.
  await page.waitForURL(/\/qa\/run\/[^/]+$/);
  runUrl = page.url();
  await expect(page.getByRole("heading", { name: RUN_NAME, level: 1 })).toBeVisible();

  await page.goto(`/qa/${projectId}`);
  await openTab(page, /^Runs/);
  const runCard = page.getByRole("link").filter({ hasText: RUN_NAME });
  await expect(runCard).toBeVisible();
  await expect(runCard).toContainText("In progress");
  await expect(runCard).toContainText(BUILD_LABEL);
  await expect(runCard).toContainText("0 / 3 recorded");

  await page.goto("/qa");
});

// ---------------------------------------------------------------------------
// 5. Execution screen
// ---------------------------------------------------------------------------

test("execution screen records verdicts from the keyboard and advances correctly", async () => {
  await gotoRun(page, runUrl);

  const activeCase = page.getByRole("region", { name: "Active test case" });
  await expect(activeCase).toContainText("Case 1 of 3");
  await expect(activeCase.getByRole("heading", { level: 3, name: "Preconditions" })).toBeVisible();
  await expect(activeCase.getByRole("heading", { level: 3, name: "Steps" })).toBeVisible();
  const steps = activeCase.locator("ol > li");
  expect(await steps.count()).toBeGreaterThan(0);
  // Steps are numbered, so a tester can say "step 3 failed" and be understood.
  await expect(steps.first()).toContainText("1");

  const progress = page.getByText(/^\d+ of 3 recorded$/);
  await expect(progress).toHaveText("0 of 3 recorded");

  // A bare verdict key must never mutate while another control has focus.
  await page.getByRole("button", { name: "Complete run" }).focus();
  await page.keyboard.press("s");
  await expect(progress).toHaveText("0 of 3 recorded");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  // Alt+S skips and advances, like every non-FAIL verdict.
  await page.keyboard.press("Alt+s");
  await expect(progress).toHaveText("1 of 3 recorded");
  await expect(activeCase).toContainText("Case 2 of 3");

  // Back to case 1 and change the verdict — a result is a value, not an append.
  await page.keyboard.press("k");
  await expect(activeCase).toContainText("Case 1 of 3");
  await expect(activeCase.getByText("Skipped", { exact: true }).first()).toBeVisible();

  // Alt+P records a pass and, being a non-FAIL verdict, moves on by itself.
  runSeverities[0] = await activeSeverity(page);
  await page.keyboard.press("Alt+p");
  await expect(progress).toHaveText("1 of 3 recorded");
  await expect(activeCase).toContainText("Case 2 of 3");

  // J/K and the arrow keys walk the list without recording anything.
  await page.keyboard.press("j");
  await expect(activeCase).toContainText("Case 3 of 3");
  await page.keyboard.press("k");
  await expect(activeCase).toContainText("Case 2 of 3");
  await page.keyboard.press("ArrowDown");
  await expect(activeCase).toContainText("Case 3 of 3");
  await page.keyboard.press("ArrowUp");
  await expect(activeCase).toContainText("Case 2 of 3");
  await expect(progress).toHaveText("1 of 3 recorded");

  // Alt+F stays put and asks what happened.
  runSeverities[1] = await activeSeverity(page);
  await page.keyboard.press("Alt+f");
  await expect(progress).toHaveText("2 of 3 recorded");
  await expect(activeCase).toContainText("Case 2 of 3");
  await expect(activeCase.getByText("Fail", { exact: true }).first()).toBeVisible();
  const note = activeCase.getByLabel("What happened");
  await expect(note).toBeVisible();

  // Typing a verdict letter into the note must not record a verdict.
  await note.click();
  await note.pressSequentially(
    "pass, blocked, skipped: the settlement report double-counted the refund",
  );
  await expect(progress).toHaveText("2 of 3 recorded");
  await expect(activeCase).toContainText("Case 2 of 3");
  await expect(activeCase.getByText("Fail", { exact: true }).first()).toBeVisible();

  // Blocked is reachable from the keyboard once focus leaves the note field.
  await note.blur();
  await page.keyboard.press("j");
  await expect(activeCase).toContainText("Case 3 of 3");
  runSeverities[2] = await activeSeverity(page);
  await page.keyboard.press("Alt+b");
  await expect(progress).toHaveText("3 of 3 recorded");

  // That counter is optimistic. Wait for the write to settle — the verdict
  // buttons re-enable when it does — then reload: a verdict that lives only in
  // React state is not a recorded result.
  await expect(activeCase.getByRole("button", { name: "Blocked" })).toBeEnabled();
  await page.reload();
  await expect(page.getByText(/^\d+ of 3 recorded$/)).toHaveText("3 of 3 recorded");
});

// ---------------------------------------------------------------------------
// 6. File a bug from a failure
// ---------------------------------------------------------------------------

test("files a bug from the failure, and filing it twice does not duplicate", async () => {
  await gotoRun(page, runUrl);

  // Walk to the failed case.
  const activeCase = page.getByRole("region", { name: "Active test case" });
  await page
    .getByRole("navigation", { name: "Cases in this run" })
    .getByRole("button")
    .nth(1)
    .click();
  await expect(activeCase).toContainText("Case 2 of 3");
  await expect(activeCase.getByRole("button", { name: "File bug" })).toBeVisible();

  // Read the case title off the page rather than assuming which one sorted into
  // slot 2 — cases at equal severity have no guaranteed order.
  const failedCaseTitle = (await activeCase.getByRole("heading", { level: 2 }).innerText()).trim();
  const expectedBugTitle = `${failedCaseTitle} fails`;

  // A second, stale view of the same run — this is how a double-file really
  // happens: two testers, or one tester with the page open twice.
  const stale = await browserRef.newContext({ storageState: await page.context().storageState() });
  const stalePage = await stale.newPage();
  await gotoRun(stalePage, runUrl);
  await stalePage
    .getByRole("navigation", { name: "Cases in this run" })
    .getByRole("button")
    .nth(1)
    .click();
  await expect(
    stalePage.getByRole("region", { name: "Active test case" }).getByRole("button", { name: "File bug" }),
  ).toBeVisible();

  await activeCase.getByRole("button", { name: "File bug" }).click();
  const bugLink = activeCase.getByRole("link", { name: /^Bug \S+ filed$/ });
  await expect(bugLink).toBeVisible();

  const label = await bugLink.innerText();
  bugKey = label.replace(/^Bug\s+/, "").replace(/\s+filed$/, "").trim();
  expect(bugKey).toMatch(/^[A-Z]+-\d+$/);
  bugHref = (await bugLink.getAttribute("href")) ?? "";
  expect(bugHref).toMatch(/^\/t\//);

  // The ticket is real: it opens at /t/<id> with the key and the derived title.
  await page.goto(bugHref);
  await expect(page.getByText(bugKey).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: expectedBugTitle })).toBeVisible();

  // Baseline the board. An absolute count would be wrong — earlier executions of
  // this suite legitimately filed their own bug from the same seeded case.
  await page.goto(`/p/${projectId}`);
  const onBoard = page.getByText(expectedBugTitle, { exact: true });
  const before = await onBoard.count();
  expect(before).toBeGreaterThanOrEqual(1);

  // The stale page still offers the button. Clicking it must reuse the ticket.
  await stalePage
    .getByRole("region", { name: "Active test case" })
    .getByRole("button", { name: "File bug" })
    .click();
  await expect(
    stalePage.getByRole("region", { name: "Active test case" }).getByRole("link", {
      name: new RegExp(`^Bug ${bugKey} filed$`),
    }),
  ).toBeVisible();
  await stale.close();

  await page.goto(`/p/${projectId}`);
  await expect(page.getByText(expectedBugTitle, { exact: true })).toHaveCount(before);
});

// ---------------------------------------------------------------------------
// 7. Completing the run closes it for writes
// ---------------------------------------------------------------------------

test("a completed run rejects further writes", async () => {
  // Keep a stale in-progress view open so the server-side guard is exercised,
  // not just the disabled buttons.
  const stale = await browserRef.newContext({ storageState: await page.context().storageState() });
  const stalePage = await stale.newPage();
  await gotoRun(stalePage, runUrl);
  await expect(
    stalePage.getByRole("region", { name: "Active test case" }).getByRole("button", { name: "Pass" }),
  ).toBeEnabled();

  await gotoRun(page, runUrl);
  await page.getByRole("button", { name: "Complete run" }).click();

  await expect(page.getByText("This run is closed.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Complete run" })).toHaveCount(0);
  const activeCase = page.getByRole("region", { name: "Active test case" });
  for (const verdict of ["Pass", "Fail", "Blocked", "Skip"]) {
    await expect(activeCase.getByRole("button", { name: verdict })).toBeDisabled();
  }

  // The stale page believes the run is open. The server must say otherwise.
  await stalePage
    .getByRole("region", { name: "Active test case" })
    .getByRole("button", { name: "Pass" })
    .click();
  await expect(stalePage.getByRole("status").filter({ hasText: "This run is closed" })).toBeVisible();
  await stale.close();
});

// ---------------------------------------------------------------------------
// 8. The score moved
// ---------------------------------------------------------------------------

test("the build-quality score on /qa reflects the completed run", async () => {
  await page.goto("/qa");
  const card = page.locator('a[href^="/qa/"]').filter({ hasText: "AndX Pay" }).first();
  await expect(card).toContainText(RUN_NAME);
  await expect(card).toContainText("Completed");

  const scoreAfter = await cardScore(page, "AndX Pay");
  // And it is severity-weighted, not the 1-in-3 raw pass rate: only the first
  // case passed, so test health is its weight over the weight of all three.
  const [w0, w1, w2] = runSeverities.map((s) => WEIGHT[s]);
  expect(runSeverities.every((s) => s in WEIGHT), `unknown severity in ${runSeverities}`).toBe(true);
  const expectedTestHealth = Math.round((w0 / (w0 + w1 + w2)) * 100);

  await page.goto(`/qa/${projectId}`);
  const testHealth = await halfScore(page, "Test health");
  const bugLoad = await halfScore(page, "Bug load");
  expect(testHealth).toBe(expectedTestHealth);
  expect(scoreAfter).toBe(Math.round((testHealth + bugLoad) / 2));
});

// ---------------------------------------------------------------------------
// 16 (QA half). Console hygiene across every page this suite touched
// ---------------------------------------------------------------------------

test("no console errors or uncaught exceptions on the QA surfaces", async () => {
  expect(logs, `console findings:\n${formatLogs(logs)}`).toEqual([]);
});
