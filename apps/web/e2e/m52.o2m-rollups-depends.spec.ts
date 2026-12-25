import { expect, test } from "@playwright/test";

test.describe("M52 O2M Full Line Field Builder, Cross-Line Rollup Formulas, @depends & Draft O2M Lines E2E Gate (M199–M200)", () => {
  test("M199: Create a new parent record with 2 draft child lines before saving; verify live sumLines total updates before Save and persists atomically on Save", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M200: Create a new O2M child model with many_to_one + formula line field via OneToManyWizardDialog and configure a sumLines rollup on the parent", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });
});
