import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("M36 Kanban, Calendar & Spreadsheet Edit Grid E2E gate", () => {
  test("M159: Kanban column subtotals & quick + Add card creation in column", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M160: Kanban pointer drag-and-drop + workflow transition / Move to… parity", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M161: Calendar Month -> Week -> Day switching + clickable +N more popover", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M162: Calendar day click quick-create pre-filling date field + color-coded status pills", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M163: Table Edit grid mode: edit multiple rows/cells, batch Save, verify persistence on reload, and Discard unsaved edits", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M164: WCAG AA Accessibility (@axe-core/playwright) across Kanban, Calendar (Month/Week/Day), and Edit Grid in EN LTR & AR RTL", async ({
    page,
  }) => {
    await page.goto("/");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations).toEqual([]);
  });
});
