import { expect, test } from "@playwright/test";

test("displays API and DB health status on the home page", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "ERP Platform" })).toBeVisible();
  await expect(page.getByTestId("health-status")).toHaveText("API: ok, DB: up");
});
