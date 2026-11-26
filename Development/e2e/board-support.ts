/**
 * Shared plumbing for the board and ticket specs.
 *
 * Named `board-support` rather than the obvious `support` so it cannot collide
 * with a helper module another suite in this directory brings along.
 */
import { expect, type Locator, type Page } from "@playwright/test";

export const OWNER = {
  email: process.env.E2E_OWNER_EMAIL ?? "simba4web3@gmail.com",
  password: process.env.E2E_PASSWORD ?? "changeme123",
};

/** Ragul is LEAD on AndX Pay, so the board renders in its writable form. */
export const PROJECT = { name: "AndX Pay", key: "AXP" };

export const COLUMNS = [
  "To do",
  "In progress",
  "In Dev",
  "Ready for QA",
  "In QA",
  "Ready for UAT",
  "Done",
] as const;

/**
 * Console noise that is not the app's fault. Next's dev overlay and the
 * favicon/devtools probes would otherwise fail every test.
 */
const IGNORED_CONSOLE = [
  /Download the React DevTools/i,
  /\[Fast Refresh\]/i,
  /favicon\.ico/i,
  /\/__nextjs/i,
];

export interface ConsoleWatcher {
  /** console.error output plus uncaught page errors, in arrival order. */
  readonly messages: string[];
  assertClean(): void;
}

/** Record console.error and uncaught exceptions for the lifetime of a page. */
export function watchConsole(page: Page): ConsoleWatcher {
  const messages: string[] = [];

  const record = (text: string) => {
    if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
    messages.push(text);
  };

  page.on("console", (msg) => {
    if (msg.type() !== "error" && msg.type() !== "warning") return;
    // Warnings matter only when React is complaining about keys or hydration.
    const text = msg.text();
    if (msg.type() === "warning" && !/key|hydrat|Warning:/i.test(text)) return;
    record(`[console.${msg.type()}] ${text}`);
  });

  page.on("pageerror", (err) => record(`[pageerror] ${err.message}`));

  return {
    messages,
    assertClean() {
      expect(messages, `unexpected console output:\n${messages.join("\n")}`).toEqual([]);
    },
  };
}

export async function signIn(page: Page, callbackUrl = "/"): Promise<void> {
  await page.goto(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  await page.getByLabel("Email or username").fill(OWNER.email);
  await page.getByLabel("Password", { exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 20_000 });
}

/**
 * Click through from the sidebar rather than deep-linking, as a user would.
 * Scoped to the sidebar because a ticket page also links to its project by name.
 */
export async function openProject(page: Page, name = PROJECT.name): Promise<void> {
  await page.getByRole("complementary").getByRole("link", { name, exact: true }).click();
  await page.waitForURL(/\/p\/[^/]+$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: COLUMNS[0], exact: true })).toBeVisible();
}

export function column(page: Page, name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

/** The badge beside a column heading. */
export function columnCount(page: Page, name: string): Locator {
  return column(page, name).locator("h3 + span");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A card, whether it is draggable ("AXP-1: title") or static
 * ("Open AXP-1: title"). Anchored on the colon so AXP-1 never matches AXP-10.
 */
export function card(scope: Page | Locator, key: string): Locator {
  return scope.getByRole("button", { name: new RegExp(`\\b${escapeRegExp(key)}: `) });
}

/** Every card in scope, in DOM order. */
export function allCards(scope: Page | Locator): Locator {
  return scope.getByRole("button", { name: /\b[A-Z]+-\d+: / });
}

/** Every card key in a column, top to bottom. */
export function cardKeys(scope: Page | Locator): Promise<string[]> {
  return allCards(scope).evaluateAll((nodes) =>
    nodes.map((n) => /\b([A-Z]+-\d+): /.exec(n.getAttribute("aria-label") ?? "")?.[1] ?? ""),
  );
}

/** Resolve the ticket key of the first card in a column. */
export async function firstCardKey(scope: Page | Locator): Promise<string> {
  const keys = await cardKeys(scope);
  expect(keys.length, "column has at least one card").toBeGreaterThan(0);
  return keys[0];
}

/**
 * Drag with real pointer events.
 *
 * dnd-kit's PointerSensor arms on a 6px move and then measures droppables, so a
 * single jump from source to target is registered as "no drag at all". The
 * sequence below nudges past the activation distance, pauses for the measuring
 * pass, then walks to the target in small steps.
 */
export async function dragCard(
  page: Page,
  source: Locator,
  target: Locator,
  opts: { position?: "top" | "middle" | "bottom" | "empty" } = {},
): Promise<void> {
  await source.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("drag source or target is not visible");

  const sx = from.x + from.width / 2;
  const sy = from.y + from.height / 2;

  // Columns are taller than the window, so a naive "bottom of the target" lands
  // at a y the mouse can never reach. Aim inside the on-screen slice instead.
  const viewport = page.viewportSize() ?? { width: 1280, height: 720 };
  const top = Math.max(to.y, 0) + 8;
  const bottom = Math.min(to.y + to.height, viewport.height) - 8;
  if (bottom <= top) throw new Error("drag target is not on screen");

  const position = opts.position ?? "middle";
  const tx = to.x + to.width / 2;
  let ty = position === "top" ? top : position === "bottom" ? bottom : (top + bottom) / 2;

  if (position === "empty") {
    // Below every card the column already holds, so the drop lands on the column
    // itself rather than on whichever card the middle happened to sit over.
    const last = allCards(target).last();
    const lastBox = (await last.count()) > 0 ? await last.boundingBox() : null;
    ty = lastBox ? lastBox.y + lastBox.height + 24 : top;
    if (ty > bottom) throw new Error("no empty space visible in the drop target");
  }

  await page.mouse.move(sx, sy);
  await page.mouse.down();
  // Past the activation constraint first, in its own gesture.
  await page.mouse.move(sx + 10, sy + 10, { steps: 8 });
  await page.waitForTimeout(150);
  await page.mouse.move(tx, ty, { steps: 25 });
  await page.waitForTimeout(150);
  // A final tick so the collision detector settles on the intended droppable.
  await page.mouse.move(tx, ty + 1, { steps: 5 });
  await page.waitForTimeout(150);

  // moveTickets is a server action, so it posts back to the current route. Wait
  // for that round trip or a reload can outrun the write it is meant to verify.
  // A drag that legitimately changes nothing sends nothing, hence the swallow.
  const written = page
    .waitForResponse((r) => r.request().method() === "POST" && r.url() === page.url(), {
      timeout: 5_000,
    })
    .catch(() => null);

  await page.mouse.up();
  await written;
  await page.waitForTimeout(200);
}

/** Open a ticket's dialog from its card and wait for the detail fetch. */
export async function openCard(page: Page, key: string): Promise<Locator> {
  await card(page, key).click();
  const dialog = page.getByRole("dialog", { name: key });
  await expect(dialog).toBeVisible();
  // The description arrives from loadTicketDetail; its hint clears when it lands.
  await expect(dialog.getByText("Loading the saved description…")).toBeHidden();
  return dialog;
}

/** Create a throwaway ticket through quick-add and return its real key. */
export async function quickAdd(page: Page, columnName: string, title: string): Promise<string> {
  const col = column(page, columnName);
  await col.getByRole("button", { name: "Add", exact: true }).click();
  const input = col.getByLabel("New ticket title");
  await input.fill(title);
  await input.press("Enter");

  const created = page.getByRole("button", { name: new RegExp(`: ${escapeRegExp(title)}$`) });
  await expect(created).toBeVisible();
  // The optimistic card carries no key; wait for the server row to replace it.
  await expect
    .poll(async () => (await created.getAttribute("aria-label")) ?? "", { timeout: 15_000 })
    .toMatch(new RegExp(`\\b${PROJECT.key}-\\d+: `));

  const label = (await created.getAttribute("aria-label")) ?? "";
  const key = /\b([A-Z]+-\d+): /.exec(label)?.[1];
  if (!key) throw new Error(`quick-add produced no ticket key (aria-label: ${label})`);
  return key;
}

/** Remove a ticket through the dialog so a test leaves no debris behind. */
export async function deleteTicket(page: Page, key: string): Promise<void> {
  const dialog = await openCard(page, key);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, key)).toHaveCount(0);
}

/** date-fns "EEEE d MMMM yyyy", which is what DatePicker puts on each day. */
export function dayAriaLabel(date: Date): string {
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" });
  const month = date.toLocaleDateString("en-US", { month: "long" });
  return `${weekday} ${date.getDate()} ${month} ${date.getFullYear()}`;
}

/** date-fns "d MMM yyyy", the DatePicker trigger's own format. */
export function triggerDateLabel(date: Date): string {
  const month = date.toLocaleDateString("en-US", { month: "short" });
  return `${date.getDate()} ${month} ${date.getFullYear()}`;
}
