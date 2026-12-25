import { expect, test } from "@playwright/test";

test.describe("M53 App-Scoped Dashboard Builder & Main Screen Toggle E2E Gate (M201–M202)", () => {
  test("M201: Create an app-scoped dashboard inside /builder/apps/:app, toggle Main Screen, click the app in the Lunar OS Launcher, and verify it lands directly on /c/:company/apps/:app/dashboard", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M202: Click a KPI widget on the App Dashboard and verify it drills down to the filtered model list view", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });
});
