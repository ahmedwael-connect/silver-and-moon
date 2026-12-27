import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const password = "m25-strong-password-123";

async function loginAsAdmin(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M25 APPS_PATHS Discovery & Odoo-Style App Gallery E2E Gate (M133–M136)", () => {
  let adminEmail = "";
  let mainCompanyId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    const uniqueSuffix =
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(-8);
    adminEmail = `m25-admin-${uniqueSuffix}@example.com`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const main = companiesBody.data.find((c) => c.code === "MAIN");
    expect(main).toBeTruthy();
    mainCompanyId = main?.id ?? "";

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M25 Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    // Ensure clean starting state for sales & contacts across --repeat-each=2
    for (const appName of ["sales", "contacts"]) {
      await request.post(`${API_BASE}/meta/gallery/${appName}/uninstall`, {
        headers: DEV_HEADERS,
        data: { mode: "purge", confirmAppName: appName },
      });
    }
  });

  test("M133: Gallery discovers starter apps, installs sales with topological dependency (contacts -> sales), and passes EN LTR WCAG AA", async ({
    page,
  }) => {
    await loginAsAdmin(page, adminEmail);
    await page.goto("/builder/gallery");
    await expect(page.getByRole("heading", { name: "App Gallery" })).toBeVisible();

    await page.getByTestId("gallery-scan-btn").click();
    await expect(page.getByTestId("gallery-card-sales")).toBeVisible();

    await page.getByTestId("gallery-search-input").fill("sales");
    await expect(page.getByTestId("gallery-card-sales")).toBeVisible();

    await page.getByTestId("gallery-install-btn-sales").click();
    await expect(page.getByTestId("starter-install-modal")).toBeVisible();
    await expect(page.getByTestId("install-step-contacts")).toBeVisible();
    await expect(page.getByTestId("install-step-sales")).toBeVisible();

    await page.getByTestId("starter-install-confirm-btn").click();
    await expect(page.getByTestId("starter-install-success")).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("starter-install-close-btn").click();
    await expect(page.getByTestId("starter-install-modal")).toBeHidden({ timeout: 10_000 });

    await page.getByTestId("gallery-search-input").fill("");
    await expect(page.getByTestId("gallery-status-contacts")).toHaveText("Installed");
    await expect(page.getByTestId("gallery-status-sales")).toHaveText("Installed");

    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);
  });

  test("M134: Uninstall blocks contacts while sales depends on it, Safe Uninstall hides sales from /catalog, and Reinstall restores it", async ({
    page,
    request,
  }) => {
    await loginAsAdmin(page, adminEmail);
    await page.goto("/builder/gallery");

    // Contacts cannot be uninstalled while sales is installed
    await page.getByTestId("gallery-uninstall-btn-contacts").click();
    await expect(page.getByTestId("gallery-uninstall-dialog")).toBeVisible();
    await expect(page.getByTestId("gallery-confirm-uninstall-btn")).toBeDisabled();
    await page.keyboard.press("Escape");

    // Safe Uninstall sales
    await page.getByTestId("gallery-uninstall-btn-sales").click();
    await page.getByTestId("gallery-mode-safe-btn").click();
    await page.getByTestId("gallery-confirm-uninstall-btn").click();
    await expect(page.getByTestId("gallery-uninstall-dialog")).toBeHidden();
    await expect(page.getByTestId("gallery-status-sales")).toHaveText("Uninstalled");

    // Verify /catalog no longer includes sales
    const catRes = await request.get(`${API_BASE}/catalog`, { headers: DEV_HEADERS });
    expect(catRes.ok()).toBe(true);
    const catBody = (await catRes.json()) as { apps: Array<{ apiName: string }> };
    expect(catBody.apps.some((a) => a.apiName === "sales")).toBe(false);

    // Reinstall sales
    await page.getByTestId("gallery-install-btn-sales").click();
    await expect(page.getByTestId("gallery-plan-dialog")).toBeVisible();
    await page.getByTestId("gallery-confirm-install-btn").click();
    await expect(page.getByTestId("gallery-plan-dialog")).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId("gallery-status-sales")).toHaveText("Installed");
  });

  test("M135: Purge Uninstall requires typed app name confirmation and cleanly removes sales then contacts", async ({
    page,
  }) => {
    await loginAsAdmin(page, adminEmail);
    await page.goto("/builder/gallery");

    for (const appName of ["sales", "contacts"]) {
      await page.getByTestId(`gallery-uninstall-btn-${appName}`).click();
      await page.getByTestId("gallery-mode-purge-btn").click();
      await expect(page.getByTestId("gallery-confirm-uninstall-btn")).toBeDisabled();
      await page.getByTestId("gallery-purge-confirm-input").fill(appName);
      await expect(page.getByTestId("gallery-confirm-uninstall-btn")).toBeEnabled();
      await page.getByTestId("gallery-confirm-uninstall-btn").click();
      await expect(page.getByTestId("gallery-uninstall-dialog")).toBeHidden();
      await expect(page.getByTestId(`gallery-status-${appName}`)).toHaveText("Available");
    }
  });

  test("M136: Arabic RTL App Gallery renders cleanly and passes @axe-core/playwright WCAG AA", async ({
    page,
  }) => {
    await loginAsAdmin(page, adminEmail);
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.goto("/builder/gallery");
    await page.reload();

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("heading", { name: "معرض التطبيقات" })).toBeVisible();

    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);
  });
});
