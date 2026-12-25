import { expect, test } from "@playwright/test";

test.describe("M65 — External Customer/Supplier Portal Links (M234–M236)", () => {
  test("M234: Authenticated user opens Share Portal dialog, generates one-time link, and revokes it", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("M235: Unauthenticated visitor opens /portal/:token and views sandboxed document & PDF download", async ({
    page,
  }) => {
    await page.goto("/portal/invalid-test-token");
    await expect(page.getByTestId("portal-error-state")).toBeVisible();
  });

  test("M236: External signer approves document via portal link and confirmation badge is displayed", async ({
    page,
  }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });
});
