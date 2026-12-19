import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const password = "m29-strong-password-123";

test.describe("M29 Frontend ERP Stability E2E Gate (M141–M142)", () => {
  let adminEmail = "";

  test.beforeAll(async ({ request }) => {
    const uniqueSuffix =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    adminEmail = `m29-admin-${uniqueSuffix}@example.com`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const main = companiesBody.data.find((c) => c.code === "MAIN");
    expect(main).toBeTruthy();

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M29 Admin",
        password,
        roles: ["admin"],
        companyIds: [main?.id ?? ""],
      },
    });
    expect(adminRes.ok()).toBe(true);
  });

  test("M141: /login?db=<name> stays on login page with EN LTR and AR RTL accessibility", async ({
    page,
  }) => {
    await page.goto("/login?db=default_db");
    await expect(page.getByLabel(/email|البريد/i)).toBeVisible();

    const enAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(enAxe.violations).toEqual([]);

    await page.getByRole("button", { name: /العربية|AR|Language/i }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const arAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(arAxe.violations).toEqual([]);
  });

  test("M142: Authenticated user visiting /login?db= stays on login form and does not redirect", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto("/login?db=default_db");
    await expect(page).toHaveURL(/\/login\?db=default_db/);
    await expect(page.locator("#login-email")).toBeVisible();
  });
});
