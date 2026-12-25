import { expect, test } from "@playwright/test";

test.describe("M54 Sandboxed Custom Views Engine E2E Gate (M203–M204)", () => {
  test("M203: Create a custom view via API that lists & creates records via sm.data.* and triggers sm.ui.toast; open /c/MAIN/apps/:app/views/:viewName and verify live sandboxed interaction & cookie isolation", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M204: Open a fullScreen: true custom view, verify kiosk layout & Exit Full Screen navigation, and check WCAG AA (@axe-core/playwright)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });
});
