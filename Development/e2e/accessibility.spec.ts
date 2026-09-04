import { expect, test } from "@playwright/test";
import { andxPayProjectId, login } from "./_qa-capture-utils";

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("mobile QA stays within the viewport and navigation behaves as a modal", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/qa");

  const sizes = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(sizes.content).toBeLessThanOrEqual(sizes.viewport);

  const trigger = page.getByRole("button", { name: "Open navigation" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Navigation" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Close navigation" })).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("Home and End move both tab selection and keyboard focus", async ({ page }) => {
  const projectId = await andxPayProjectId(page);
  await page.goto(`/qa/${projectId}`);

  const overview = page.getByRole("tab", { name: /^Overview/ });
  const runs = page.getByRole("tab", { name: /^Runs/ });
  await overview.focus();
  await page.keyboard.press("End");
  await expect(runs).toHaveAttribute("aria-selected", "true");
  await expect(runs).toBeFocused();

  await page.keyboard.press("Home");
  await expect(overview).toHaveAttribute("aria-selected", "true");
  await expect(overview).toBeFocused();
});

test("mobile navigation controls meet the primary touch-target size", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/capture");
  const trigger = page.getByRole("button", { name: "Open navigation" });
  const box = await trigger.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);

  await trigger.click();
  const captureLink = page.getByRole("dialog", { name: "Navigation" }).getByRole("link", { name: "Capture" });
  expect((await captureLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

test("overview and context expose unique document titles", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Overview — AndX Board");
  await page.goto("/context");
  await expect(page).toHaveTitle("Project context — AndX Board");
});
