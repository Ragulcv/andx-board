import { expect, test, type Page } from "@playwright/test";
import {
  RUN_TAG,
  andxPayProjectId,
  collectConsole,
  formatLogs,
  login,
  type ConsoleLog,
} from "./_qa-capture-utils";

/**
 * Capture pipeline smoke suite.
 *
 * No OPENROUTER_API_KEY and no GROQ_API_KEY are configured here, which is the
 * point: capture is supposed to degrade to the heuristic parser and to text-only
 * input rather than break, and it must say so instead of failing silently.
 */
test.describe.configure({ mode: "serial" });

// Chromium needs a synthetic microphone before MediaRecorder will produce audio.
test.use({
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

const BUG_NOTE = `the KYC upload is failing on iOS for AndX Pay, users see a blank screen (${RUN_TAG})`;
const DISCARD_NOTE = `rename the settlement CSV header before the next partner drop (${RUN_TAG})`;
const MEETING_HEADING = `Standup ${RUN_TAG}.`;
const MEETING_NOTES = [
  MEETING_HEADING,
  "Ragul will ship the corridor limit fix on AndX Pay before Friday.",
  "Divya to re-run the payout webhook suite once the retry queue lands.",
  "We talked about the design review but did not decide anything.",
].join("\n");

let page: Page;
let logs: ConsoleLog[];
let projectId: string;
/** Key of the ticket the confirmed draft produced. */
let ticketKey: string;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({ permissions: ["microphone"] });
  page = await context.newPage();
  logs = collectConsole(page);
  await login(page);
  projectId = await andxPayProjectId(page);
});

test.afterAll(async () => {
  await page.context().close();
});

/**
 * Select a capture tab, retrying until it takes — a click that lands before
 * React hydrates does nothing at all.
 */
async function openTab(name: string) {
  const tab = page.getByRole("tab", { name });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
}

/** Type into the one-thing box and submit it for parsing. */
async function submitNote(text: string) {
  await openTab("One thing");
  const box = page.getByLabel("What needs doing");
  await box.fill(text);
  await page.getByRole("button", { name: "Continue" }).click();
}

// ---------------------------------------------------------------------------
// 9. A draft, not a ticket
// ---------------------------------------------------------------------------

test("a typed note becomes a draft for confirmation, never a blind ticket", async () => {
  await page.goto("/capture");
  await expect(page.getByRole("heading", { name: "Capture", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: "One thing" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "From a meeting" })).toBeVisible();

  await submitNote(BUG_NOTE);

  await expect(page.getByText("Check this before it is filed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create ticket" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Discard" })).toBeVisible();

  // With no LLM key the heuristic parser reports confidence 0.3, so the card has
  // to say out loud that it is guessing.
  await expect(page.getByText("Please check this one.", { exact: false })).toBeVisible();

  // "failing" made it a bug, which is what brings severity into the form.
  await expect(page.getByLabel("Type")).toHaveValue("BUG");
  await expect(page.getByLabel("Severity")).toBeVisible();
  await expect(page.getByLabel("Title")).toHaveValue(BUG_NOTE);

  // Nothing is filed yet. A second tab on the board must not see this title.
  const board = await page.context().newPage();
  await board.goto(`/p/${projectId}`);
  await expect(board.getByText(BUG_NOTE, { exact: true })).toHaveCount(0);
  await board.close();
});

// ---------------------------------------------------------------------------
// 10. Editing the draft, then filing it
// ---------------------------------------------------------------------------

test("edits to the draft are what get filed, and the ticket lands on the board", async () => {
  // Severity belongs to bugs only — flipping the type has to take it away.
  await page.getByLabel("Type").selectOption("TASK");
  await expect(page.getByLabel("Severity")).toHaveCount(0);
  await page.getByLabel("Type").selectOption("BUG");
  await expect(page.getByLabel("Severity")).toBeVisible();

  await page.getByLabel("Priority").selectOption("HIGH");
  await page.getByLabel("Severity").selectOption("CRITICAL");
  await page.getByLabel("Project").selectOption(projectId);

  await page.getByRole("button", { name: "Create ticket" }).click();

  const toast = page.getByRole("status").filter({ hasText: /created$/ });
  await expect(toast).toBeVisible();
  ticketKey = (await toast.innerText()).match(/([A-Z]+-\d+)/)?.[1] ?? "";
  expect(ticketKey, "the toast should name the new ticket").toMatch(/^[A-Z]+-\d+$/);

  // The box is empty again, ready for the next thought.
  await expect(page.getByLabel("What needs doing")).toHaveValue("");

  await page.goto(`/p/${projectId}`);
  await expect(page.getByText(BUG_NOTE, { exact: true })).toHaveCount(1);
  await expect(page.getByText(ticketKey, { exact: true }).first()).toBeVisible();
});

// ---------------------------------------------------------------------------
// 11. Discarding a draft
// ---------------------------------------------------------------------------

test("discarding a draft files nothing", async () => {
  await page.goto("/capture");
  await submitNote(DISCARD_NOTE);
  await expect(page.getByText("Check this before it is filed")).toBeVisible();

  await page.getByRole("button", { name: "Discard" }).click();

  // Back to the empty box, with no ticket anywhere.
  await expect(page.getByLabel("What needs doing")).toBeVisible();
  await expect(page.getByText("Check this before it is filed")).toHaveCount(0);

  await page.goto(`/p/${projectId}`);
  await expect(page.getByText(DISCARD_NOTE, { exact: true })).toHaveCount(0);
});

// ---------------------------------------------------------------------------
// 12. The mic degrades honestly
// ---------------------------------------------------------------------------

test("the mic says transcription is not configured instead of failing silently", async () => {
  await page.goto("/capture");
  const mic = page.getByRole("button", { name: "Record a voice note" });
  await expect(mic).toBeVisible();

  // Record a short clip. GROQ_API_KEY is unset, so the upload must come back
  // with an explanation the user can act on.
  await mic.click();
  await expect(page.getByRole("button", { name: "Stop recording" })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Stop recording" }).click();

  await expect(
    page.getByText("Voice transcription is not configured", { exact: false }).first(),
  ).toBeVisible();
  // And the mic stops pretending it will work for the rest of the session.
  await expect(page.getByRole("button", { name: "Record a voice note" })).toBeDisabled();
});

// ---------------------------------------------------------------------------
// 13. Cmd/Ctrl+K quick capture
// ---------------------------------------------------------------------------

test("quick capture opens on Cmd/Ctrl+K, but never while typing", async () => {
  await page.goto("/qa");
  await expect(page.getByRole("heading", { name: "Quality", level: 1 })).toBeVisible();

  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Quick capture")).toBeVisible();
  await expect(dialog.getByLabel("What needs doing")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Inside a text field the shortcut belongs to the browser, not to us.
  await page.goto("/capture");
  const box = page.getByLabel("What needs doing");
  await box.click();
  await box.fill("mid sentence");
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(box).toHaveValue("mid sentence");
});

// ---------------------------------------------------------------------------
// 14. Meeting notes
// ---------------------------------------------------------------------------

test("meeting notes explain the empty result rather than showing a blank list", async () => {
  await page.goto("/capture");
  await openTab("From a meeting");

  await page.getByLabel("Meeting notes").fill(MEETING_NOTES);
  await page.getByRole("button", { name: "Find action items" }).click();

  // extractActions returns nothing without an LLM key. That is allowed; going
  // quiet about it is not.
  const found = page.getByText(/action items? found/);
  const empty = page.getByText("No action items found");
  await expect(found.or(empty).first()).toBeVisible();

  if (await empty.count()) {
    await expect(page.getByText("needs an LLM key", { exact: false })).toBeVisible();
  } else {
    // With a key configured the checklist has to be reviewable before filing.
    await expect(page.getByRole("button", { name: /^File \d+ ticket/ })).toBeVisible();
  }
});

// ---------------------------------------------------------------------------
// 15. History
// ---------------------------------------------------------------------------

test("recent captures list every submission with its status", async () => {
  await page.goto("/capture");
  const recent = page.getByRole("heading", { name: "Recent" }).locator("..");
  await expect(recent).toBeVisible();

  const filed = recent.locator("li").filter({ hasText: BUG_NOTE });
  await expect(filed).toBeVisible();
  await expect(filed).toContainText("Filed");
  await expect(filed.getByRole("link", { name: ticketKey })).toBeVisible();

  const discarded = recent.locator("li").filter({ hasText: DISCARD_NOTE });
  await expect(discarded).toBeVisible();
  await expect(discarded).toContainText("Discarded");
  await expect(discarded.getByRole("link")).toHaveCount(0);

  // The pasted meeting notes are in the same pipeline, tagged as a meeting.
  const meeting = recent.locator("li").filter({ hasText: MEETING_HEADING });
  await expect(meeting).toBeVisible();
});

// ---------------------------------------------------------------------------
// 16. Console hygiene
// ---------------------------------------------------------------------------

test("no console errors or uncaught exceptions on the capture surfaces", async () => {
  expect(logs, `console findings:\n${formatLogs(logs)}`).toEqual([]);
});
