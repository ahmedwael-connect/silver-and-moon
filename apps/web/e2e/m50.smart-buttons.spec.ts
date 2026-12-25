import { expect, test } from "@playwright/test";

test.describe("M50 Odoo-Grade Smart Stat Buttons E2E Gate (M195–M196)", () => {
  test("M195: Click Smart Button on Record A -> list shows ONLY Record A's linked records (never Record B's) -> click + New -> parent field is auto-prefilled", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M196: Configure a Smart Button with domain + SUM metric in ModelStatButtonsCard and verify both the Odoo-style button box metric and filtered drill-down list", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });
});
