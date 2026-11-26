import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { execFile as execFileCb } from "node:child_process";
import { promisify } from "node:util";
import {
  PASSWORD,
  USERS,
  formatLogs,
  login,
  seriousOnly,
  sidebar,
  watchConsole,
  type ConsoleLog,
} from "./support";

const execFile = promisify(execFileCb);

/**
 * Project management smoke suite.
 *
 * Serial and single-page on purpose: this is one story — create a project, nest
 * a second under it, staff it, archive it, delete it — and every step depends on
 * the rows the previous one wrote into the real database.
 */
test.describe.configure({ mode: "serial" });

/** Keeps repeated runs of this suite from colliding on names and keys. */
const TAG = `e2e-${Date.now().toString(36)}`;
const PARENT = `Zz Parent ${TAG}`;
const CHILD = `Zz Child ${TAG}`;
const RENAMED = `Zz Child renamed ${TAG}`;

/** The developer this suite adds to the child project. */
const TEAMMATE = USERS.dev.email;

/** A MEMBER who leads one project, and a MEMBER who leads none. */
const LEAD = { email: "aravind@andx.global", project: "Prediction Market" };
const NOT_LEAD = { email: "ritik@andx.global", project: "AXIA" };
const LEAD_CHILD = `Zz Lead Sub ${TAG}`;

let browserRef: Browser;
let page: Page;
let logs: ConsoleLog[];
let parentId = "";
let childId = "";

// 127.0.0.1 rather than localhost: the dev Postgres binds IPv4 only and Node
// resolves localhost to ::1 first.
const TEST_DB_URL =
  process.env.E2E_DATABASE_URL ??
  "postgres://postgres:postgres@127.0.0.1:51214/template1?sslmode=disable";

const ONBOARD_SCRIPT = `
const { Client } = require("pg");
const emails = JSON.parse(process.argv[1]);
const value = process.argv[2] === "true" ? new Date() : null;
const c = new Client({ connectionString: process.argv[3] });
c.on("error", () => {});
c.connect()
  .then(async () => {
    await c.query('update "User" set "onboardedAt" = $2 where email = any($1::text[])', [emails, value]);
    await c.end();
    process.exit(0);
  })
  .catch(() => process.exit(1));
`;

/**
 * Mark seeded accounts onboarded (or not) so a test can sign in as them.
 *
 * The two non-admin accounts this suite needs have never walked the tour, and
 * the app sends anyone in that state to /onboarding instead of the app shell.
 * Walking it here would fight onboarding.spec.ts, which resets exactly these
 * flags — so the flag is flipped directly and put back in afterAll.
 *
 * Runs in a child process and retries: the local Prisma dev proxy tops out at
 * ten connections, so an extra dial while the app is busy fails asynchronously
 * rather than queuing.
 */
async function setOnboarded(emails: string[], onboarded: boolean) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      await execFile(
        process.execPath,
        ["-e", ONBOARD_SCRIPT, JSON.stringify(emails), String(onboarded), TEST_DB_URL],
        { cwd: process.cwd(), timeout: 10_000 },
      );
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, Math.min(300 * (attempt + 1), 2000)));
    }
  }
  throw new Error(`Could not set onboarding for ${emails.join(", ")}: ${String(lastError)}`);
}

/** The row for a project in the page body, not the sidebar tree. */
function row(target: Page, name: string): Locator {
  return target.locator("main").getByRole("listitem").filter({ hasText: name }).first();
}

/** Open a project row's action menu and pick one item. */
async function action(target: Page, name: string, item: string | RegExp): Promise<void> {
  await target.getByRole("button", { name: `Actions for ${name}` }).click();
  await target.getByRole("menuitem", { name: item }).click();
}

/** The project id behind a row, read off its board link. */
async function idOf(target: Page, name: string): Promise<string> {
  const href = await row(target, name).getByRole("link", { name }).getAttribute("href");
  expect(href, `${name} should link to its board`).toMatch(/^\/p\//);
  return href!.replace("/p/", "");
}

test.beforeAll(async ({ browser }) => {
  browserRef = browser;
  const context = await browser.newContext();
  page = await context.newPage();
  logs = watchConsole(page);
  await login(page, USERS.owner.email, PASSWORD);
});

test.afterAll(async () => {
  await setOnboarded([LEAD.email, NOT_LEAD.email], false).catch(() => undefined);

  // Never leave test projects behind: they would show up in every other suite's
  // sidebar assertions and in the seeded org for good. Leaves first — the action
  // refuses to delete a project that still has children.
  await page.goto("/projects").catch(() => undefined);
  for (const name of [LEAD_CHILD, RENAMED, CHILD, PARENT]) {
    const target = row(page, name);
    if ((await target.count()) === 0) continue;
    await action(page, name, "Delete").catch(() => undefined);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click()
      .catch(() => undefined);
    await expect(target).toHaveCount(0).catch(() => undefined);
  }
  await page.context().close();
});

// ---------------------------------------------------------------------------
// 1. The page is reachable from the sidebar
// ---------------------------------------------------------------------------

test("the sidebar links to project management", async () => {
  await page.goto("/");
  const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", {
    name: "Projects",
  });
  await expect(link.first()).toBeVisible();
  await link.first().click();

  await page.waitForURL("**/projects");
  await expect(page.getByRole("heading", { name: "Projects", level: 1 })).toBeVisible();
  // The seeded tree renders as an indented list with keys and roll-ups.
  await expect(row(page, "AndX Global")).toBeVisible();
  await expect(row(page, "AndX Global")).toContainText("total");
});

// ---------------------------------------------------------------------------
// 2. Create a top-level project
// ---------------------------------------------------------------------------

test("creates a top-level project with default columns", async () => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "New project" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Name").fill(PARENT);
  await dialog.getByLabel("Description").fill("Created by the projects smoke suite.");
  await dialog.getByRole("button", { name: "Cyan" }).click();
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toBeHidden();

  const created = row(page, PARENT);
  await expect(created).toBeVisible();
  await expect(created).toContainText("0 open");
  parentId = await idOf(page, PARENT);

  // It is a real project: the sidebar tree carries it too.
  await expect(sidebar(page).getByRole("link", { name: PARENT })).toBeVisible();

  // And createProject seeded the complete QA/UAT delivery workflow.
  await page.goto(`/p/${parentId}`);
  await expect(page.getByRole("heading", { name: PARENT, level: 1 })).toBeVisible();
  for (const column of [
    "To do",
    "In progress",
    "In Dev",
    "Ready for QA",
    "In QA",
    "Ready for UAT",
    "Done",
  ]) {
    await expect(page.getByRole("region", { name: column })).toBeVisible();
  }
});

test("the bottom project action menu remains visible", async () => {
  await page.goto("/projects");
  const list = page.locator("section[aria-labelledby='active-projects'] ul");
  const lastRow = list.getByRole("listitem").last();
  await lastRow.getByRole("button", { name: /^Actions for / }).click();

  const deleteItem = page.getByRole("menuitem", { name: "Delete" });
  await expect(deleteItem).toBeVisible();
  const box = await deleteItem.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.keyboard.press("Escape");
});

// ---------------------------------------------------------------------------
// 3. Nest a sub-project under it
// ---------------------------------------------------------------------------

test("creates a sub-project that nests under its parent", async () => {
  await page.goto("/projects");
  await action(page, PARENT, "Add sub-project");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // The parent comes pre-selected, which is the whole point of the entry point.
  await expect(dialog.getByLabel("Parent project")).toHaveValue(parentId);
  await dialog.getByLabel("Name").fill(CHILD);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await expect(dialog).toBeHidden();

  const child = row(page, CHILD);
  await expect(child).toBeVisible();
  childId = await idOf(page, CHILD);

  // Nesting is visible: the child row is indented one level past its parent.
  const parentIndent = await row(page, PARENT).locator("div").first().getAttribute("style");
  const childIndent = await child.locator("div").first().getAttribute("style");
  expect(parentIndent).toContain("12px");
  expect(childIndent).toContain("32px");

  // The sidebar agrees — the parent now has a subtree to collapse.
  await expect(sidebar(page).getByRole("button", { name: `Collapse ${PARENT}` })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: CHILD })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 4. Rename
// ---------------------------------------------------------------------------

test("renames a project and the rename survives a reload", async () => {
  await page.goto("/projects");
  await action(page, CHILD, "Edit");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Name")).toHaveValue(CHILD);
  await dialog.getByLabel("Name").fill(RENAMED);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toBeHidden();

  await expect(row(page, RENAMED)).toBeVisible();

  // A name that only lives in React state is not a rename.
  await page.reload();
  await expect(row(page, RENAMED)).toBeVisible();
  await expect(page.locator("main").getByText(CHILD, { exact: true })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 5. Membership
// ---------------------------------------------------------------------------

test("adds a member, changes their role and removes them", async () => {
  await page.goto("/projects");
  await action(page, RENAMED, "Members");
  await page.waitForURL(`**/projects/${childId}/members`);
  await expect(page.getByRole("heading", { name: RENAMED, level: 1 })).toBeVisible();

  // The creator is seeded as LEAD, so the panel is never empty.
  const owner = page.locator("main").getByRole("listitem").filter({ hasText: USERS.owner.email });
  await expect(owner).toBeVisible();
  await expect(owner.getByRole("combobox")).toHaveValue("LEAD");

  const picker = page.getByLabel("Person");
  const value = await picker.locator("option", { hasText: TEAMMATE }).getAttribute("value");
  expect(value, `${TEAMMATE} should be offered as a candidate`).toBeTruthy();
  await picker.selectOption(value!);
  await page.getByLabel("Role", { exact: true }).selectOption("QA");
  await page.getByRole("button", { name: "Add member" }).click();

  const added = page.locator("main").getByRole("listitem").filter({ hasText: TEAMMATE });
  await expect(added).toBeVisible();
  await expect(added.getByRole("combobox")).toHaveValue("QA");

  // Reload: the row has to come back from the database, not from state.
  await page.reload();
  await expect(added.getByRole("combobox")).toHaveValue("QA");

  await added.getByRole("combobox").selectOption("DEVELOPER");
  await expect(added.getByRole("combobox")).toHaveValue("DEVELOPER");
  await page.reload();
  await expect(added.getByRole("combobox")).toHaveValue("DEVELOPER");

  await added.getByRole("button", { name: /^Remove / }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(added).toHaveCount(0);

  await page.reload();
  await expect(added).toHaveCount(0);
  // Removed people go back into the add picker rather than disappearing.
  await expect(page.getByLabel("Person").locator("option", { hasText: TEAMMATE })).toHaveCount(1);
});

// ---------------------------------------------------------------------------
// 6. Archive and restore
// ---------------------------------------------------------------------------

test("archiving a parent takes its subtree with it, and unarchiving brings it back", async () => {
  await page.goto("/projects");
  await action(page, PARENT, "Archive");

  const archivedToggle = page.getByRole("button", { name: /^Archived/ });
  await expect(archivedToggle).toBeVisible();

  // Both rows leave the active list, and the sidebar tree drops them entirely.
  await expect(row(page, PARENT)).toHaveCount(0);
  await expect(row(page, RENAMED)).toHaveCount(0);
  await expect(sidebar(page).getByRole("link", { name: PARENT })).toHaveCount(0);

  await archivedToggle.click();
  await expect(row(page, PARENT)).toBeVisible();
  await expect(row(page, PARENT)).toContainText("Archived");
  await expect(row(page, RENAMED)).toBeVisible();

  await action(page, PARENT, "Unarchive");
  await expect(row(page, PARENT)).toBeVisible();
  await expect(row(page, PARENT)).not.toContainText("Archived");
  await expect(sidebar(page).getByRole("link", { name: PARENT })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: RENAMED })).toBeVisible();
});

// ---------------------------------------------------------------------------
// 7. Delete, including the refusal that protects a subtree
// ---------------------------------------------------------------------------

test("refuses to delete a project with children, then deletes both", async () => {
  await page.goto("/projects");
  await action(page, PARENT, "Delete");

  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  // The action refuses; that reason has to reach the person who asked.
  await expect(dialog.getByRole("alert")).toContainText("sub-projects");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(row(page, PARENT)).toBeVisible();

  await action(page, RENAMED, "Delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, RENAMED)).toHaveCount(0);

  await action(page, PARENT, "Delete");
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row(page, PARENT)).toHaveCount(0);

  // Gone from the sidebar too, and gone after a reload.
  await page.reload();
  await expect(row(page, PARENT)).toHaveCount(0);
  await expect(sidebar(page).getByRole("link", { name: PARENT })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 8. A project lead who is not an org admin
// ---------------------------------------------------------------------------

test("a project lead can nest a sub-project but cannot go top-level or delete", async () => {
  await setOnboarded([LEAD.email], true);
  const context = await browserRef.newContext();
  const lead = await context.newPage();
  try {
    await login(lead, LEAD.email, PASSWORD);
    await lead.goto("/projects");

    // MEMBERs see only the projects they belong to — that IS their permission set.
    await expect(row(lead, LEAD.project)).toBeVisible();
    await expect(row(lead, "AndX Pay")).toHaveCount(0);

    // Deleting is org-admin only, so the menu must not offer it.
    await lead.getByRole("button", { name: `Actions for ${LEAD.project}` }).click();
    await expect(lead.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
    await lead.keyboard.press("Escape");

    const parent = await idOf(lead, LEAD.project);
    await lead.getByRole("button", { name: "New project" }).click();
    const dialog = lead.getByRole("dialog");
    const picker = dialog.getByLabel("Parent project");
    // Only admins create top-level projects, so there is no top-level option.
    await expect(picker.locator("option", { hasText: "No parent" })).toHaveCount(0);
    await picker.selectOption(parent);
    await dialog.getByLabel("Name").fill(LEAD_CHILD);
    await dialog.getByRole("button", { name: "Create project" }).click();
    await expect(dialog).toBeHidden();

    const created = row(lead, LEAD_CHILD);
    await expect(created).toBeVisible();
    await expect(created.locator("div").first()).toHaveAttribute("style", /32px/);

    // It sits at MAX_DEPTH, so nothing may be nested under it.
    await lead.getByRole("button", { name: `Actions for ${LEAD_CHILD}` }).click();
    await expect(lead.getByRole("menuitem", { name: "Add sub-project" })).toHaveCount(0);
    await lead.keyboard.press("Escape");
    await lead.getByRole("button", { name: "New project" }).click();
    await expect(
      lead.getByRole("dialog").getByLabel("Parent project").locator("option", {
        hasText: LEAD_CHILD,
      }),
    ).toHaveCount(0);
    await lead.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // The creator is seeded as LEAD, so they can staff what they just made.
    await action(lead, LEAD_CHILD, "Members");
    await expect(lead.getByRole("heading", { name: "Add member" })).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// 9. Someone who is on a project but does not lead it
// ---------------------------------------------------------------------------

test("a non-lead member gets the leads-only state instead of an error", async () => {
  await setOnboarded([NOT_LEAD.email], true);
  const context = await browserRef.newContext();
  const dev = await context.newPage();
  try {
    await login(dev, NOT_LEAD.email, PASSWORD);
    await dev.goto("/projects");

    await row(dev, NOT_LEAD.project)
      .getByRole("link", { name: /members?$/ })
      .click();
    await dev.waitForURL("**/members");

    await expect(dev.getByText("Project leads only", { exact: true })).toBeVisible();
    await expect(dev.getByRole("heading", { name: "Add member" })).toHaveCount(0);
    // A refusal, not a crash: the project header still renders around it.
    await expect(dev.getByRole("heading", { name: NOT_LEAD.project, level: 1 })).toBeVisible();
  } finally {
    await context.close();
  }
});

// ---------------------------------------------------------------------------
// 10. Console hygiene
// ---------------------------------------------------------------------------

test("no console errors or uncaught exceptions across the projects surfaces", async () => {
  const findings = seriousOnly(logs);
  expect(findings, `console findings:\n${formatLogs(findings)}`).toEqual([]);
});
