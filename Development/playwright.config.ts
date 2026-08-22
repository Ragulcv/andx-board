import { defineConfig, devices } from "@playwright/test";

// Specs that inspect the database directly must use the same isolated target as
// the browser-facing app. A caller only needs to provide one E2E database URL.
if (process.env.E2E_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
}

/**
 * Smoke/E2E config. Assumes a dev server is already running on 3100 and the
 * database has been seeded — the suite asserts against real seeded data
 * (AndX Global, its project tree and the seeded people).
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false, // shared database; parallel writes would fight
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
