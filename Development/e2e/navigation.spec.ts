import { expect, test, type Page } from "@playwright/test";
import {
  ALL_PROJECTS,
  PASSWORD,
  USERS,
  formatLogs,
  seriousOnly,
  sidebar,
  submitLogin,
  watchConsole,
} from "./support";

/**
 * Sign in and end up inside the shell. Seeded members have not taken the tour,
 * so skip it — what this file is about is the shell, not onboarding.
 */
async function enterApp(page: Page, email: string) {
  await page.goto("/login");
  await submitLogin(page, email, PASSWORD);

  // Sign-in redirects client side and the shell may bounce again into the tour,
  // so wait for whichever screen actually settles rather than reading the URL.
  const shell = page.getByRole("navigation", { name: "Main" });
  const skip = page.getByRole("button", { name: "Skip", exact: true });
  await expect(shell.or(skip).first()).toBeVisible();

  if (await skip.isVisible()) await skip.click();
  await expect(shell).toBeVisible();
}

function nav(page: Page) {
  return page.getByRole("navigation", { name: "Main" });
}

function userMenu(page: Page) {
  return sidebar(page).getByRole("button", { name: "Open menu" });
}

test.describe("the shell", () => {
  test("the sidebar renders the org, the nav and the project tree", async ({
    page,
  }) => {
    await enterApp(page, USERS.owner.email);
    const aside = sidebar(page);

    await expect(aside.getByRole("link", { name: "AndX Global" }).first()).toBeVisible();
    // Two things in the sidebar say "Projects" now — the nav link to project
    // management and the heading above the tree. This asserts the heading.
    await expect(aside.locator("p", { hasText: /^Projects$/ })).toBeVisible();

    for (const label of [
      "Overview",
      "Delivery pulse",
      "Projects",
      "Organisation",
      "My work",
      "Capture",
      "QA",
      "Context",
    ]) {
      await expect(nav(page).getByRole("link", { name: label })).toBeVisible();
    }

    // An owner sees the whole tree.
    for (const project of ALL_PROJECTS) {
      await expect(
        aside.getByRole("link", { name: project, exact: true }),
      ).toBeVisible();
    }
  });

  test("every nav link navigates", async ({ page }) => {
    const logs = watchConsole(page);
    await enterApp(page, USERS.owner.email);

    const routes = [
      { label: "Delivery pulse", path: "/pulse" },
      { label: "Organisation", path: "/organization" },
      { label: "My work", path: "/my" },
      { label: "Capture", path: "/capture" },
      { label: "QA", path: "/qa" },
      { label: "Context", path: "/context" },
      { label: "Overview", path: "/" },
    ];

    for (const { label, path } of routes) {
      await nav(page).getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(path);
      await expect(nav(page)).toBeVisible();
    }

    expect(formatLogs(seriousOnly(logs))).toBe("");
  });

  test("a project in the tree opens its board", async ({ page }) => {
    const logs = watchConsole(page);
    await enterApp(page, USERS.owner.email);

    await sidebar(page).getByRole("link", { name: "AXIA", exact: true }).click();
    await expect(page).toHaveURL(/\/p\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "AXIA" }).first()).toBeVisible();

    expect(formatLogs(seriousOnly(logs))).toBe("");
  });

  test("nested projects appear and collapse", async ({ page }) => {
    await enterApp(page, USERS.owner.email);
    const aside = sidebar(page);

    const child = aside.getByRole("link", { name: "Tap Trading", exact: true });
    await expect(child).toBeVisible();

    // DeFi Sensei is the parent of Tap Trading, Prediction Market and Meme Terminal.
    const collapse = aside.getByRole("button", { name: "Collapse DeFi Sensei" });
    await expect(collapse).toHaveAttribute("aria-expanded", "true");

    await collapse.click();
    await expect(child).toBeHidden();
    await expect(
      aside.getByRole("link", { name: "Prediction Market", exact: true }),
    ).toBeHidden();
    // The parent survives its own collapse.
    await expect(
      aside.getByRole("link", { name: "DeFi Sensei", exact: true }),
    ).toBeVisible();

    const expand = aside.getByRole("button", { name: "Expand DeFi Sensei" });
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    await expand.click();
    await expect(child).toBeVisible();
  });

  test("the theme toggle switches to dark and survives a reload", async ({
    page,
  }) => {
    await enterApp(page, USERS.owner.email);
    const html = page.locator("html");

    await expect(html).not.toHaveClass(/dark/);
    await sidebar(page).getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(html).toHaveClass(/dark/);

    await page.reload();
    await expect(html).toHaveClass(/dark/);
    await expect(
      sidebar(page).getByRole("button", { name: "Switch to light theme" }),
    ).toBeVisible();

    // And it survives a navigation, not just a reload.
    await nav(page).getByRole("link", { name: "My work" }).click();
    await expect(page).toHaveURL("/my");
    await expect(html).toHaveClass(/dark/);

    // Back to light so the stored preference does not leak into the next test.
    await sidebar(page).getByRole("button", { name: "Switch to light theme" }).click();
    await expect(html).not.toHaveClass(/dark/);
  });

  test("the user menu opens and reaches account settings", async ({ page }) => {
    await enterApp(page, USERS.owner.email);

    await userMenu(page).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Account settings" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Team & invites" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();

    await menu.getByRole("menuitem", { name: "Account settings" }).click();
    await expect(page).toHaveURL("/account");
    // Wait for the destination to actually render before touching the shell
    // again — the sidebar re-renders under it as the route resolves.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Escape closes it rather than trapping focus.
    await userMenu(page).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("signing out ends the session", async ({ page }) => {
    await enterApp(page, USERS.owner.email);

    await userMenu(page).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();

    // Same origin, not wherever AUTH_URL happens to point.
    await expect(page).toHaveURL("/login");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    // The session really is gone, not just the screen.
    await page.goto("/my");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
  });
});

test.describe("role visibility", () => {
  test("a member sees only their own projects", async ({ page }) => {
    const logs = watchConsole(page);
    await enterApp(page, USERS.dev.email);
    const aside = sidebar(page);

    // Ritik is a DEVELOPER on AXIA and AndX Pay, and nothing else.
    await expect(aside.getByRole("link", { name: "AXIA", exact: true })).toBeVisible();
    await expect(
      aside.getByRole("link", { name: "AndX Pay", exact: true }),
    ).toBeVisible();

    for (const hidden of [
      "Perpetuals",
      "Prediction Market",
      "Tap Trading",
      "Meme Terminal",
      "DeFi Sensei",
    ]) {
      await expect(
        aside.getByRole("link", { name: hidden, exact: true }),
      ).toHaveCount(0);
    }

    expect(formatLogs(seriousOnly(logs))).toBe("");
  });

  test("a member has no route into team administration", async ({ page }) => {
    await enterApp(page, USERS.dev.email);

    await userMenu(page).click();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem", { name: "Account settings" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "Team & invites" })).toHaveCount(0);
  });

  test("an org admin sees the whole tree", async ({ page }) => {
    await enterApp(page, USERS.admin.email);
    const aside = sidebar(page);

    for (const project of ALL_PROJECTS) {
      await expect(
        aside.getByRole("link", { name: project, exact: true }),
      ).toBeVisible();
    }
  });
});

test.describe("console health", () => {
  test("no page errors across the signed-in routes", async ({ page }) => {
    const logs = watchConsole(page);
    await enterApp(page, USERS.owner.email);

    for (const path of ["/", "/my", "/capture", "/qa", "/context", "/account", "/team"]) {
      await page.goto(path);
      await expect(page).toHaveURL(path);
      await expect(nav(page)).toBeVisible();
    }

    // Reported rather than swallowed: a hydration mismatch or a missing key is a
    // real defect even when the page looks right.
    expect(formatLogs(seriousOnly(logs))).toBe("");
  });
});
