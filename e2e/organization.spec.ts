import { expect, test } from "@playwright/test";
import {
  ALL_PROJECTS,
  PASSWORD,
  USERS,
  formatLogs,
  seriousOnly,
  submitLogin,
  watchConsole,
} from "./support";

test("the organisation map connects leadership, projects and delivery roles", async ({
  page,
}) => {
  const logs = watchConsole(page);

  await page.goto("/login");
  await submitLogin(page, USERS.owner.email, PASSWORD);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  await page.getByRole("link", { name: "Organisation" }).click();
  await expect(page).toHaveURL("/organization");
  await expect(page.getByRole("heading", { name: "AndX Global" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Organisation leadership" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Operating tree" })).toBeVisible();

  const operatingTree = page.getByLabel("Operating tree");
  for (const project of ALL_PROJECTS) {
    await expect(
      operatingTree.getByRole("link", { name: project, exact: true }),
    ).toBeVisible();
  }

  await expect(page.getByText("Lead", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Developer", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("QA", { exact: true }).first()).toBeVisible();
  expect(formatLogs(seriousOnly(logs))).toBe("");
});
