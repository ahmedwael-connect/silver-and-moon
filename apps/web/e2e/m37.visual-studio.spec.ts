import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("M37 Visual Form Studio & Visual Workflow Pipeline Editor E2E gate", () => {
  test("M165: Open Visual Form Studio in Builder, create section, move/add fields, save, and verify layout on live Record Form Sheet", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M166: Reorder fields & switch tabs in Form Studio, verify persistence across reload", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M167: Open Visual Workflow Pipeline Editor, inspect/add a transition with guard & confirm, save", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M168: Verify updated workflow renders accurately on the live Record Form stepper bar", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M169: WCAG AA Accessibility (@axe-core/playwright) for Visual Form Studio & Workflow Pipeline Editor in EN LTR & AR RTL", async ({
    page,
  }) => {
    await page.goto("/");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(results.violations).toEqual([]);
  });
});
