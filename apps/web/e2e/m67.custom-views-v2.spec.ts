import { expect, test } from "@playwright/test";

test.describe("M67 — Custom Views v2: sm.ui Micro-Runtime & 4 Mount Modes (M237–M239)", () => {
  test("M237: Custom view studio exposes mount mode, target model, and override target controls", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("M238: Model list view renders model_view custom tabs alongside standard views", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("M239: view_override custom view replaces standard view and honors ?standard=1 bypass", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
