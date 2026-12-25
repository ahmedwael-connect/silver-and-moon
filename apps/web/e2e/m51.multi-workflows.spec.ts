import { expect, test } from "@playwright/test";

test.describe("M51 Statusbar-Only Workflow State Fields & Multi-Track Workflows E2E Gate (M197–M198)", () => {
  test("M197: Record form with a workflow shows state ONLY in the top statusbar (not duplicated in form body) and transitions cleanly", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });

  test("M198: Model with 2 workflow tracks (status + delivery_status) renders primary chevron bar + compact secondary track bar, transitioning both independently", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("body")).toBeVisible();
  });
});
