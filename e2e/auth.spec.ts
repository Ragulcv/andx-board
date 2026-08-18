import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  USERS,
  formatLogs,
  seriousOnly,
  submitLogin,
  watchConsole,
} from "./support";

test.describe("sign in", () => {
  test("valid credentials land on the overview", async ({ page }) => {
    const logs = watchConsole(page);

    await page.goto("/login");
    await submitLogin(page, USERS.owner.email, PASSWORD);

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

    expect(formatLogs(seriousOnly(logs))).toBe("");
  });

  test("a wrong password shows an inline error and does not sign in", async ({
    page,
  }) => {
    await page.goto("/login");
    await submitLogin(page, USERS.owner.email, "definitely-not-the-password");

    const error = page.locator("form").getByRole("alert");
    await expect(error).toBeVisible();
    await expect(error).toHaveText("That email or password is not right");

    // Still on /login, and no session cookie was issued.
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();

    // Prove it by asking for a protected page: it must bounce back to login.
    await page.goto("/my");
    await expect(page).toHaveURL(/\/login\?callbackUrl=/);
  });

  test("an unknown account shows the same error", async ({ page }) => {
    await page.goto("/login");
    await submitLogin(page, "nobody@andx.global", PASSWORD);

    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "That email or password is not right",
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test("an empty submit is handled inline", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Enter your email or username and your password",
    );
    await expect(page).toHaveURL(/\/login/);
  });

  test("a username signs in as well as an email", async ({ page }) => {
    await page.goto("/login");
    await submitLogin(page, "pranav", PASSWORD);

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("callbackUrl sends you where you were headed", async ({ page }) => {
    await page.goto("/team");
    await expect(page).toHaveURL("/login?callbackUrl=%2Fteam");

    await submitLogin(page, USERS.owner.email, PASSWORD);
    await expect(page).toHaveURL("/team");
  });

  test("an off-site callbackUrl is not honoured", async ({ page }) => {
    await page.goto("/login?callbackUrl=https://example.com/evil");
    await submitLogin(page, USERS.owner.email, PASSWORD);

    await expect(page).toHaveURL("/");
  });

  test("a signed-in user visiting /login is sent to the overview", async ({
    page,
  }) => {
    await page.goto("/login");
    await submitLogin(page, USERS.owner.email, PASSWORD);
    await expect(page).toHaveURL("/");

    await page.goto("/login");
    await expect(page).toHaveURL("/");
  });
});

test.describe("auth gating", () => {
  for (const path of ["/", "/my", "/qa", "/team", "/capture", "/context", "/account"]) {
    test(`signed out, ${path} redirects to /login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login(\?|$)/);
      await expect(
        page.getByRole("heading", { name: "Sign in" }),
      ).toBeVisible();
    });
  }

  test("the public auth screens stay reachable signed out", async ({ page }) => {
    const logs = watchConsole(page);

    await page.goto("/forgot");
    await expect(page).toHaveURL("/forgot");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    await page.goto("/login");
    await expect(page).toHaveURL("/login");

    expect(formatLogs(seriousOnly(logs))).toBe("");
  });
});
