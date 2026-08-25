/**
 * Board smoke tests against the seeded AndX Pay project.
 *
 * These write to the shared database on purpose — drag-and-drop and quick-add
 * cannot be proven any other way. Every test either restores what it moved or
 * deletes what it created.
 */
import { expect, test, type Page } from "@playwright/test";
import {
  COLUMNS,
  allCards,
  card,
  cardKeys,
  column,
  columnCount,
  deleteTicket,
  dragCard,
  firstCardKey,
  openProject,
  PROJECT,
  quickAdd,
  signIn,
  watchConsole,
  type ConsoleWatcher,
} from "./board-support";

// The dev database is shared with the other suites; a dropped Postgres
// connection there should not read as a board defect.
test.describe.configure({ retries: 1 });

let watcher: ConsoleWatcher;

test.beforeEach(async ({ page }) => {
  watcher = watchConsole(page);
  await signIn(page);
  await openProject(page);
});

test.afterEach(async () => {
  watcher.assertClean();
});

/** The count badge each column renders next to its name. */
async function counts(page: Page): Promise<Record<string, number>> {
  const entries = await Promise.all(
    COLUMNS.map(async (name) => [name, Number(await columnCount(page, name).innerText())] as const),
  );
  return Object.fromEntries(entries);
}

/** Keys of every card currently on the board, whatever column it sits in. */
async function visibleKeys(page: Page): Promise<string[]> {
  const perColumn = await Promise.all(COLUMNS.map((name) => cardKeys(column(page, name))));
  return perColumn.flat();
}

test("board renders every column with a count that matches its cards", async ({ page }) => {
  for (const name of COLUMNS) {
    await expect(column(page, name)).toBeVisible();
    await expect(columnCount(page, name)).toBeVisible();
  }

  for (const name of COLUMNS) {
    const badge = Number(await columnCount(page, name).innerText());
    const keys = await cardKeys(column(page, name));
    expect(keys.length, `${name} badge should match the cards it holds`).toBe(badge);
  }

  // The seeded board is not empty, or the rest of these tests prove nothing.
  const total = Object.values(await counts(page)).reduce((a, b) => a + b, 0);
  expect(total).toBeGreaterThan(5);
});

test("a card shows its key, title, type, priority, severity, labels, due date and assignee", async ({
  page,
}) => {
  const bug = allCards(page).filter({
    hasText: "Idempotency key collision creates duplicate payouts",
  });
  await expect(bug).toHaveCount(1);

  await expect(bug).toContainText(/AXP-\d+/);
  await expect(bug.getByText("Bug", { exact: true })).toBeAttached();
  await expect(bug.getByText("Urgent priority", { exact: true })).toBeAttached();
  await expect(bug.getByText("Blocker", { exact: true })).toBeVisible();
  await expect(bug.getByText("backend", { exact: true })).toBeVisible();
  await expect(bug.getByRole("img", { name: "Yogesh" })).toBeVisible();
  // Seeded three days out; the card renders it as date-fns "d MMM".
  await expect(bug.locator('[title="Due date"], [title="Overdue"]')).toBeVisible();
});

test("dragging a card to another column persists across a reload, and back again", async ({
  page,
}) => {
  const todoBefore = await cardKeys(column(page, "To do"));
  const reviewBefore = await cardKeys(column(page, "Ready for QA"));
  const before = await counts(page);
  const key = todoBefore[0];
  expect(key, "the To do column is seeded with work").toBeTruthy();

  // Dropped on the column's empty space rather than on a card, which is the
  // gesture that should append to the end of that column.
  await dragCard(page, card(column(page, "To do"), key), column(page, "Ready for QA"), {
    position: "empty",
  });

  // Moved in the DOM before anything is reloaded.
  await expect(card(column(page, "Ready for QA"), key)).toBeVisible();
  await expect(card(column(page, "To do"), key)).toHaveCount(0);
  expect(await cardKeys(column(page, "Ready for QA"))).toEqual([...reviewBefore, key]);
  expect(Number(await columnCount(page, "To do").innerText())).toBe(before["To do"] - 1);
  expect(Number(await columnCount(page, "Ready for QA").innerText())).toBe(
    before["Ready for QA"] + 1,
  );

  await page.reload();
  await expect(column(page, "Ready for QA")).toBeVisible();
  expect(await cardKeys(column(page, "Ready for QA"))).toEqual([...reviewBefore, key]);
  await expect(card(column(page, "To do"), key)).toHaveCount(0);

  // Put it back at the top of To do so the seeded order survives the run.
  await dragCard(
    page,
    card(column(page, "Ready for QA"), key),
    card(column(page, "To do"), todoBefore[1]),
  );
  await expect(card(column(page, "To do"), key)).toBeVisible();

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  expect(await cardKeys(column(page, "To do"))).toEqual(todoBefore);
  expect(await cardKeys(column(page, "Ready for QA"))).toEqual(reviewBefore);
  expect(await counts(page)).toEqual(before);
});

test("reordering inside a column persists across a reload", async ({ page }) => {
  const name = "To do";
  const original = await cardKeys(column(page, name));
  expect(original.length, "need at least three cards to reorder meaningfully").toBeGreaterThan(2);

  const [first, second] = original;

  // Drop the top card onto the one below it. dnd-kit's own drag preview swaps
  // the two, so the committed order has to agree with what the user just saw.
  await dragCard(page, card(column(page, name), first), card(column(page, name), second));

  const expected = [second, first, ...original.slice(2)];
  expect(await cardKeys(column(page, name))).toEqual(expected);

  await page.reload();
  await expect(column(page, name)).toBeVisible();
  expect(await cardKeys(column(page, name))).toEqual(expected);

  // Restore the seeded order.
  await dragCard(page, card(column(page, name), first), card(column(page, name), second));
  await page.reload();
  await expect(column(page, name)).toBeVisible();
  expect(await cardKeys(column(page, name))).toEqual(original);
});

test("quick add creates a ticket with a real key that survives a reload", async ({ page }) => {
  const title = `E2E quick add ${Date.now()}`;
  const key = await quickAdd(page, "To do", title);
  expect(key.startsWith(`${PROJECT.key}-`)).toBe(true);

  await expect(card(column(page, "To do"), key)).toContainText(title);

  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  await expect(card(column(page, "To do"), key)).toContainText(title);

  await deleteTicket(page, key);
  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  await expect(card(page, key)).toHaveCount(0);
});

test("filters narrow the board and switch dragging off with a visible reason", async ({ page }) => {
  const totalBefore = (await visibleKeys(page)).length;

  // Text search.
  await page.getByLabel("Search tickets").fill("idempotency");
  await expect.poll(async () => (await visibleKeys(page)).length).toBe(1);
  await expect(page.getByText("Idempotency key collision creates duplicate payouts")).toBeVisible();

  // Dragging is off, and the board says why.
  await expect(page.getByText(/Dragging and quick-add are off while a filter is on/)).toBeVisible();
  await expect(allCards(page).first()).toHaveAttribute("aria-label", /^Open /);
  await expect(
    column(page, "To do").getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Clear" }).click();
  await expect.poll(async () => (await visibleKeys(page)).length).toBe(totalBefore);

  // Type.
  await page.getByLabel("Filter by type").selectOption("BUG");
  const bugKeys = await visibleKeys(page);
  expect(bugKeys.length).toBeGreaterThan(0);
  expect(bugKeys.length).toBeLessThan(totalBefore);
  for (const key of bugKeys) {
    await expect(card(page, key).getByText("Bug", { exact: true })).toBeAttached();
  }

  // Priority stacks on top of type.
  await page.getByLabel("Filter by priority").selectOption("URGENT");
  const urgentBugs = await visibleKeys(page);
  expect(urgentBugs.length).toBeGreaterThan(0);
  expect(urgentBugs.length).toBeLessThanOrEqual(bugKeys.length);
  for (const key of urgentBugs) {
    await expect(card(page, key).getByText("Urgent priority", { exact: true })).toBeAttached();
  }
  await page.getByRole("button", { name: "Clear" }).click();

  // Assignee.
  await page.getByLabel("Filter by assignee").selectOption({ label: "Yogesh" });
  const yogesh = await visibleKeys(page);
  expect(yogesh.length).toBeGreaterThan(0);
  expect(yogesh.length).toBeLessThan(totalBefore);
  for (const key of yogesh) {
    await expect(card(page, key).getByRole("img", { name: "Yogesh" })).toBeVisible();
  }
  await page.getByRole("button", { name: "Clear" }).click();

  // Label.
  await page.getByLabel("Filter by label").selectOption({ label: "compliance" });
  const compliance = await visibleKeys(page);
  expect(compliance.length).toBeGreaterThan(0);
  expect(compliance.length).toBeLessThan(totalBefore);
  for (const key of compliance) {
    await expect(card(page, key).getByText("compliance", { exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: "Clear" }).click();
  await expect.poll(async () => (await visibleKeys(page)).length).toBe(totalBefore);
});

test("a filtered board ignores a drag attempt", async ({ page }) => {
  await page.getByLabel("Filter by type").selectOption("TASK");
  await expect(page.getByText(/Dragging and quick-add are off while a filter is on/)).toBeVisible();

  const key = await firstCardKey(column(page, "To do"));
  await dragCard(page, card(column(page, "To do"), key), column(page, "In progress"));

  await expect(card(column(page, "To do"), key)).toBeVisible();
  await expect(card(column(page, "In progress"), key)).toHaveCount(0);

  await page.getByRole("button", { name: "Clear" }).click();
  await page.reload();
  await expect(column(page, "To do")).toBeVisible();
  await expect(card(column(page, "To do"), key)).toBeVisible();
});

test("list view renders a sortable table whose rows open the dialog", async ({ page }) => {
  await page.getByRole("tab", { name: /^List/ }).click();

  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  for (const header of ["Key", "Title", "Type", "Status", "Assignee", "Priority", "Due"]) {
    await expect(table.getByRole("columnheader", { name: header })).toBeVisible();
  }

  const titles = () => table.locator("tbody td:nth-child(2) button").allInnerTexts();

  expect((await titles()).length).toBeGreaterThan(5);

  // Title ascending, then descending.
  await table.getByRole("button", { name: "Title" }).click();
  const asc = await titles();
  expect(asc).toEqual([...asc].sort((a, b) => a.localeCompare(b)));
  await expect(table.getByRole("columnheader", { name: "Title" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );

  await table.getByRole("button", { name: "Title" }).click();
  expect(await titles()).toEqual([...asc].reverse());
  await expect(table.getByRole("columnheader", { name: "Title" })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  // Priority sorts urgent first.
  await table.getByRole("button", { name: "Priority" }).click();
  const rank: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
  const ranks = (await table.locator("tbody td:nth-child(6)").allInnerTexts()).map(
    (p) => rank[p.trim()],
  );
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));

  // A row click opens the dialog for that ticket.
  const firstRow = table.locator("tbody tr").first();
  const firstKey = (await firstRow.locator("td").first().innerText()).trim();
  await firstRow.click();
  await expect(page.getByRole("dialog", { name: firstKey })).toBeVisible();
});
