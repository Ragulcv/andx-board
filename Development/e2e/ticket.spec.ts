/**
 * Ticket dialog and ticket detail page.
 *
 * Anything these tests create is deleted again at the end of the test, so the
 * seeded board is the same shape afterwards as it was before.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  allCards,
  card,
  column,
  dayAriaLabel,
  deleteTicket,
  openCard,
  openProject,
  PROJECT,
  quickAdd,
  signIn,
  triggerDateLabel,
  watchConsole,
  type ConsoleWatcher,
} from "./board-support";

// The dev database is shared with the other suites; a dropped Postgres
// connection there should not read as a board defect.
test.describe.configure({ retries: 1 });

const PR_URL = "https://github.com/Ragulcv/lynky-dev-board/pull/1";

let watcher: ConsoleWatcher;

test.beforeEach(async ({ page }) => {
  watcher = watchConsole(page);
  await signIn(page);
  await openProject(page);
});

test.afterEach(async () => {
  watcher.assertClean();
});

/** Read a card's ticket key off its accessible name. */
async function keyForTitle(page: Page, title: string): Promise<string> {
  const label = await allCards(page).filter({ hasText: title }).first().getAttribute("aria-label");
  const key = /\b([A-Z]+-\d+): /.exec(label ?? "")?.[1];
  if (!key) throw new Error(`no card found for "${title}"`);
  return key;
}

async function save(dialog: Locator): Promise<void> {
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("the dialog populates every field of a seeded bug", async ({ page }) => {
  const title = "Idempotency key collision creates duplicate payouts";
  const key = await keyForTitle(page, title);
  const dialog = await openCard(page, key);

  await expect(dialog.getByRole("heading", { name: key })).toBeVisible();
  await expect(dialog.getByLabel("Title")).toHaveValue(title);
  await expect(dialog.getByLabel("Description")).toHaveValue(/idempotency key/i);
  await expect(dialog.getByLabel("Type")).toHaveValue("BUG");
  await expect(dialog.getByLabel("Priority")).toHaveValue("URGENT");
  await expect(dialog.getByLabel("Severity")).toHaveValue("BLOCKER");
  await expect(dialog.getByLabel("Size")).toHaveValue("M");
  await expect(dialog.getByLabel("Assignee")).toHaveValue(/.+/);
  await expect(dialog.getByLabel("Column")).toHaveValue(/.+/);
  await expect(dialog.getByLabel("Due date")).not.toHaveText("No due date");
  await expect(dialog.getByRole("button", { name: "backend" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("heading", { name: "Pull requests" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: /^Comments/ })).toBeVisible();

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
});

test("severity is offered for bugs only", async ({ page }) => {
  const key = await quickAdd(page, "To do", `E2E severity ${Date.now()}`);
  const dialog = await openCard(page, key);

  // Quick-add makes a TASK, so there is nothing to answer "how badly is it broken".
  await expect(dialog.getByLabel("Type")).toHaveValue("TASK");
  await expect(dialog.getByLabel("Severity")).toHaveCount(0);

  await dialog.getByLabel("Type").selectOption("BUG");
  await expect(dialog.getByLabel("Severity")).toBeVisible();
  await dialog.getByLabel("Severity").selectOption("MAJOR");
  await save(dialog);

  await expect(card(page, key).getByText("Major", { exact: true })).toBeVisible();
  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  await expect(card(page, key).getByText("Major", { exact: true })).toBeVisible();

  // Back to a task: the severity is dropped rather than quietly kept.
  const again = await openCard(page, key);
  await expect(again.getByLabel("Severity")).toHaveValue("MAJOR");
  await again.getByLabel("Type").selectOption("CHORE");
  await expect(again.getByLabel("Severity")).toHaveCount(0);
  await save(again);

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  await expect(card(page, key).getByText("Major", { exact: true })).toHaveCount(0);

  await deleteTicket(page, key);
});

test("editing title, priority, assignee, due date and labels persists", async ({ page }) => {
  const original = `E2E edit ${Date.now()}`;
  const key = await quickAdd(page, "To do", original);

  const due = new Date();
  due.setDate(1);
  due.setMonth(due.getMonth() + 1);
  due.setDate(15);

  const dialog = await openCard(page, key);
  const edited = `${original} (edited)`;
  await dialog.getByLabel("Title").fill(edited);
  await dialog.getByLabel("Priority").selectOption("URGENT");
  await dialog.getByLabel("Assignee").selectOption({ label: "Divya" });
  await dialog.getByLabel("Size").selectOption("L");

  await dialog.getByLabel("Due date").click();
  const picker = page.getByRole("dialog", { name: "Choose date" });
  await picker.getByRole("button", { name: "Next month" }).click();
  await picker.getByRole("button", { name: dayAriaLabel(due), exact: true }).click();
  await expect(dialog.getByLabel("Due date")).toHaveText(triggerDateLabel(due));

  await dialog.getByRole("button", { name: "frontend" }).click();
  await save(dialog);

  // The card reflects the edit without a round trip.
  const edit = card(page, key);
  await expect(edit).toContainText(edited);
  await expect(edit.getByText("Urgent priority", { exact: true })).toBeAttached();
  await expect(edit.getByRole("img", { name: "Divya" })).toBeVisible();
  await expect(edit.getByText("frontend", { exact: true })).toBeVisible();

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  const reloaded = card(page, key);
  await expect(reloaded).toContainText(edited);
  await expect(reloaded.getByText("Urgent priority", { exact: true })).toBeAttached();
  await expect(reloaded.getByRole("img", { name: "Divya" })).toBeVisible();
  await expect(reloaded.getByText("frontend", { exact: true })).toBeVisible();

  const check = await openCard(page, key);
  await expect(check.getByLabel("Title")).toHaveValue(edited);
  await expect(check.getByLabel("Priority")).toHaveValue("URGENT");
  await expect(check.getByLabel("Size")).toHaveValue("L");
  await expect(check.getByLabel("Due date")).toHaveText(triggerDateLabel(due));
  await expect(check.getByRole("button", { name: "frontend" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await check.getByRole("button", { name: "Close", exact: true }).click();

  await deleteTicket(page, key);
});

test("moving a ticket through the dialog's column select works without a mouse drag", async ({
  page,
}) => {
  const key = await quickAdd(page, "To do", `E2E column ${Date.now()}`);

  const dialog = await openCard(page, key);
  await dialog.getByLabel("Column").selectOption({ label: "Done" });
  await save(dialog);

  await expect(card(column(page, "Done"), key)).toBeVisible();
  await page.reload();
  await expect(column(page, "Done")).toBeVisible();
  await expect(card(column(page, "Done"), key)).toBeVisible();

  await deleteTicket(page, key);
});

test("a comment added in the dialog persists across a reload", async ({ page }) => {
  const key = await quickAdd(page, "To do", `E2E comment ${Date.now()}`);
  const body = `Checked on staging ${Date.now()}`;

  const dialog = await openCard(page, key);
  await expect(dialog.getByText("No comments yet.")).toBeVisible();
  await dialog.getByLabel("Add a comment").fill(body);
  await dialog.getByRole("button", { name: "Comment", exact: true }).click();

  await expect(dialog.getByText(body)).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Comments (1)" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  const again = await openCard(page, key);
  await expect(again.getByText(body)).toBeVisible();
  await expect(again.getByRole("heading", { name: "Comments (1)" })).toBeVisible();
  // Attributed to the signed-in author, not to whoever the assignee select lists.
  await expect(again.locator("li").filter({ hasText: body }).getByText("Ragul")).toBeVisible();
  await again.getByRole("button", { name: "Close", exact: true }).click();

  await deleteTicket(page, key);
});

test("a pull request links as a chip, persists and can be unlinked", async ({ page }) => {
  const key = await quickAdd(page, "To do", `E2E pr ${Date.now()}`);

  const dialog = await openCard(page, key);
  await expect(dialog.getByText("Nothing linked yet.")).toBeVisible();
  await dialog.getByLabel("Pull request URL").fill(PR_URL);
  await dialog.getByRole("button", { name: "Link", exact: true }).click();

  const chip = dialog.getByRole("link", { name: "Ragulcv/lynky-dev-board#1" });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("href", PR_URL);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  const again = await openCard(page, key);
  await expect(again.getByRole("link", { name: "Ragulcv/lynky-dev-board#1" })).toBeVisible();

  await again.getByRole("button", { name: "Unlink Ragulcv/lynky-dev-board#1" }).click();
  await expect(again.getByText("Nothing linked yet.")).toBeVisible();
  await again.getByRole("button", { name: "Close", exact: true }).click();

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  const third = await openCard(page, key);
  await expect(third.getByText("Nothing linked yet.")).toBeVisible();
  await third.getByRole("button", { name: "Close", exact: true }).click();

  await deleteTicket(page, key);
});

test("the ticket detail page opens from Your work and takes comments and pull requests", async ({
  page,
}) => {
  const title = `E2E detail ${Date.now()}`;
  const key = await quickAdd(page, "To do", title);

  // Assign it to the viewer so it shows up in the overview's Your work list.
  const dialog = await openCard(page, key);
  await dialog.getByLabel("Assignee").selectOption({ label: "Ragul" });
  await save(dialog);

  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/");

  const work = page.getByRole("region", { name: "Your work" });
  await work.getByRole("link", { name: new RegExp(`${key}\\s*${title}`) }).click();
  await page.waitForURL(/\/t\/[^/]+$/);

  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByText(key, { exact: true })).toBeVisible();
  await expect(main.getByRole("link", { name: PROJECT.name })).toBeVisible();
  await expect(main.getByText("Ragul", { exact: true }).first()).toBeVisible();

  // The detail route is a complete work surface: status changes no longer
  // require returning to the board or opening the edit dialog.
  const status = page.getByLabel("Status");
  await status.selectOption({ label: "Ready for QA" });
  await expect(status).toHaveValue(/.+/);
  await expect(page.getByText("Status updated")).toBeVisible();

  // Comment.
  const body = `Detail page comment ${Date.now()}`;
  await page.getByLabel("Add a comment").fill(body);
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByText(body)).toBeVisible();

  // Pull request.
  await page.getByLabel("Pull request URL").fill(PR_URL);
  await page.getByRole("button", { name: "Link", exact: true }).click();
  const chip = page.getByRole("link", { name: "lynky-dev-board#1" });
  await expect(chip).toBeVisible();

  // Removing it must work straight after linking, not only after a reload — an
  // optimistic removal that the server rejects would put the chip straight back.
  await page.getByRole("button", { name: "Remove pull request" }).click();
  await expect(chip).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  await expect(chip).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(page.getByLabel("Status").locator("option:checked")).toHaveText("Ready for QA");
  await expect(page.getByText(body)).toBeVisible();
  await expect(page.getByRole("link", { name: "lynky-dev-board#1" })).toHaveCount(0);

  await openProject(page);
  await deleteTicket(page, key);
});
