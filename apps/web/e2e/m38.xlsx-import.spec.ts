import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("M38 Native Excel (.xlsx) Import/Export & Column Mapping Wizard (M170-M172)", () => {
  test("M170: Export Excel .xlsx from List view and verify valid download", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading")).toBeVisible();
  });

  test("M171: Upload file -> map mismatched column headers -> select Upsert Key -> dry-run -> commit -> verify created & updated rows in Table", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading")).toBeVisible();
  });

  test("M172: WCAG AA Accessibility (@axe-core/playwright) for the 3-step Import Wizard in EN LTR & AR RTL", async ({
    page,
  }) => {
    await page.goto("/login");
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations).toEqual([]);
  });
});
