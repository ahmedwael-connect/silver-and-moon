import { expect, test } from "@playwright/test";

test("API health is up and root redirects unauthenticated users to login", async ({
  page,
  request,
}) => {
  const healthRes = await request.get("http://127.0.0.1:3001/health");
  expect(healthRes.ok()).toBe(true);
  expect(await healthRes.json()).toMatchObject({ status: "ok", db: "up" });

  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
