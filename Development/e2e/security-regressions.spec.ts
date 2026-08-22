import { expect, test } from "@playwright/test";
import { BASE } from "./helpers";
import { PASSWORD, USERS } from "./support";

test("backslash callback URLs cannot leave the application origin", async ({ page }) => {
  await page.goto("/login?callbackUrl=%2F%5Cexample.com");
  await page.getByLabel("Email or username").fill(USERS.owner.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => url.pathname === "/");

  expect(new URL(page.url()).origin).toBe(new URL(BASE).origin);
});

test("spoofed forwarded hosts never control authentication redirects", async ({ request }) => {
  const response = await request.get("/team", {
    headers: {
      Host: "evil.example",
      "X-Forwarded-Host": "evil.example",
      "X-Forwarded-Proto": "https",
    },
    maxRedirects: 0,
  });

  expect(response.status()).toBe(307);
  const location = response.headers()["location"];
  expect(new URL(location).origin).toBe(new URL(BASE).origin);
});

test("baseline browser hardening headers are present", async ({ request }) => {
  const response = await request.get("/login");
  const headers = response.headers();
  expect(headers["x-powered-by"]).toBeUndefined();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
});
