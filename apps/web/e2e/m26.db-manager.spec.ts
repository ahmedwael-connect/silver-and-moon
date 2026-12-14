import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const MASTER_PASSWORD = process.env.DB_MASTER_PASSWORD ?? "e2e-db-master-password-1234";
const TEMP_DB = "m26_e2e_tenant";
const TENANT_ADMIN_EMAIL = "admin@m26-e2e.test";
const TENANT_ADMIN_PASSWORD = "M26E2eStrongPassword123!";

test.describe.configure({ mode: "serial" });

test.describe("M26 Database Manager & Login DB Selector E2E Gate (M137–M140)", () => {
  test.beforeAll(async ({ request }) => {
    await request.post(`${API_BASE}/db/manager/delete`, {
      data: {
        masterPassword: MASTER_PASSWORD,
        dbName: TEMP_DB,
        confirmDbName: TEMP_DB,
      },
    });
  });

  test.afterAll(async ({ request }) => {
    await request.post(`${API_BASE}/db/manager/delete`, {
      data: {
        masterPassword: MASTER_PASSWORD,
        dbName: TEMP_DB,
        confirmDbName: TEMP_DB,
      },
    });
  });

  test("M137: /db/manager unlock with Master Password (not persisted in storage) and EN LTR / AR RTL a11y", async ({
    page,
  }) => {
    await page.goto("/db/manager");
    await expect(page.getByTestId("db-manager-master-password")).toBeVisible();

    const enUnlockAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(enUnlockAxe.violations).toEqual([]);

    await page.getByTestId("db-manager-master-password").fill(MASTER_PASSWORD);
    await page.getByTestId("db-manager-unlock-btn").click();

    await expect(page.getByTestId("db-manager-create-btn")).toBeVisible();

    const lsDump = await page.evaluate(() => JSON.stringify(localStorage));
    const ssDump = await page.evaluate(() => JSON.stringify(sessionStorage));
    expect(lsDump).not.toContain(MASTER_PASSWORD);
    expect(ssDump).not.toContain(MASTER_PASSWORD);

    const enListAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(enListAxe.violations).toEqual([]);

    // Switch to Arabic RTL and verify WCAG AA on /db/manager
    await page.getByRole("button", { name: /العربية|AR|Language/i }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const arListAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(arListAxe.violations).toEqual([]);

    // Switch back to English LTR
    await page.getByRole("button", { name: /English|EN|اللغة/i }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });

  test("M138: create isolated tenant DB from /db/manager", async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto("/db/manager");
    await page.getByTestId("db-manager-master-password").fill(MASTER_PASSWORD);
    await page.getByTestId("db-manager-unlock-btn").click();
    await expect(page.getByTestId("db-manager-create-btn")).toBeVisible();

    await page.getByTestId("db-manager-create-btn").click();
    await page.getByTestId("create-db-name").fill(TEMP_DB);
    await page.getByTestId("create-company-name").fill("M26 E2E Corp");
    await page.getByTestId("create-company-code").fill("m26e2e");
    await page.getByTestId("create-admin-email").fill(TENANT_ADMIN_EMAIL);
    await page.getByTestId("create-admin-display-name").fill("M26 Tenant Admin");
    await page.getByTestId("create-admin-password").fill(TENANT_ADMIN_PASSWORD);
    await page.getByTestId("create-db-submit-btn").click();

    await expect(page.getByTestId(`db-card-${TEMP_DB}`)).toBeVisible({ timeout: 45_000 });
  });

  test("M139: /login shows DB selector when >1 DB exists and signs into tenant DB", async ({
    page,
  }) => {
    await page.goto("/login");
    const dbSelect = page.getByTestId("login-db-select");
    await expect(dbSelect).toBeVisible();
    await expect(page.getByTestId("login-manage-databases-link")).toBeVisible();

    const loginAxe = await new AxeBuilder({ page }).include("main").analyze();
    expect(loginAxe.violations).toEqual([]);

    await dbSelect.selectOption(TEMP_DB);
    await page.getByLabel("Email").fill(TENANT_ADMIN_EMAIL);
    await page.getByLabel("Password").fill(TENANT_ADMIN_PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/c\/m26e2e/i);
  });

  test("M140: delete tenant DB from /db/manager with typed confirmation and verify removal", async ({
    page,
  }) => {
    await page.goto("/db/manager");
    await page.getByTestId("db-manager-master-password").fill(MASTER_PASSWORD);
    await page.getByTestId("db-manager-unlock-btn").click();

    await expect(page.getByTestId(`db-card-${TEMP_DB}`)).toBeVisible();
    await page.getByTestId(`db-delete-${TEMP_DB}`).click();
    await page.getByTestId("delete-confirm-db-name").fill(TEMP_DB);
    await page.getByTestId("delete-db-submit-btn").click();

    await expect(page.getByTestId(`db-card-${TEMP_DB}`)).toHaveCount(0);
  });
});
