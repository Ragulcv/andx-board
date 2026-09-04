import { expect, test, type Page } from "@playwright/test";
import { andxPayProjectId, login } from "./_qa-capture-utils";

const PHONE = { width: 390, height: 844 };

async function expectDocumentFits(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator("main")).toBeVisible();
  const width = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
  }));
  expect(width.document, `${path} must not create page-level horizontal scrolling`).toBeLessThanOrEqual(
    width.viewport,
  );
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE);
  await login(page);
});

test("primary organisation surfaces fit a phone browser", async ({ page }) => {
  for (const path of [
    "/",
    "/pulse",
    "/projects",
    "/organization",
    "/my",
    "/capture",
    "/qa",
    "/context",
    "/team",
    "/account",
  ]) {
    await expectDocumentFits(page, path);
  }
});

test("the project board uses a contained, phone-width horizontal lane", async ({ page }) => {
  const projectId = await andxPayProjectId(page);
  await expectDocumentFits(page, `/p/${projectId}`);

  const firstColumn = page.locator("main section").filter({ has: page.getByRole("heading", { name: "To do" }) });
  await expect(firstColumn).toBeVisible();
  const column = await firstColumn.boundingBox();
  expect(column?.width).toBeLessThanOrEqual(PHONE.width - 24);
});

test("quick capture is a usable mobile sheet with phone-sized controls", async ({ page }) => {
  await page.goto("/qa");
  await page.keyboard.press("ControlOrMeta+k");

  const dialog = page.getByRole("dialog").filter({ hasText: "Quick capture" });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds?.width).toBeLessThanOrEqual(PHONE.width);
  expect((bounds?.y ?? -1) + (bounds?.height ?? 0)).toBeLessThanOrEqual(PHONE.height + 1);

  const textarea = dialog.getByLabel("What needs doing");
  await expect(textarea).toBeVisible();
  const continueButton = dialog.getByRole("button", { name: "Continue" });
  expect((await continueButton.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

