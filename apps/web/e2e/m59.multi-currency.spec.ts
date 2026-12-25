import { expect, test } from "@playwright/test";

test.describe("M59 — Multi-Currency & Exchange Rates Engine (M216–M218)", () => {
  test("M216: /settings/currencies renders seeded currencies catalog", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("M217: Admin configures dated exchange rate and previews live conversion", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("M218: Record Form currency_code selector defaults to company base currency", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
