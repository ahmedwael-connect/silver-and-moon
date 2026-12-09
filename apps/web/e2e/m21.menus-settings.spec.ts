import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let runTag = "";
let adminEmail = "";
let salesEmail = "";
const password = "m21-e2e-password-123";
let nestedAppApi = "";
let flatAppApi = "";
const modelApiName = "order";

async function login(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M21 Nested App Menus & App/Model Settings — E2E (M117–M120)", () => {
  let nestedAppId = "";
  let nestedModelId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m21-admin-${runTag}@example.com`;
    salesEmail = `m21-sales-${runTag}@example.com`;
    const suffix = runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 10);
    nestedAppApi = `m21n_${suffix}`;
    flatAppApi = `m21f_${suffix}`;

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M21 Admin",
        password,
        roles: ["admin", "user"],
      },
    });
    expect(adminRes.status()).toBe(201);

    const salesRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: salesEmail,
        displayName: "M21 Sales",
        password,
        roles: ["user"],
      },
    });
    expect(salesRes.status()).toBe(201);

    // Create nested app + model
    const app1Res = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: nestedAppApi, label: "M21 Nested Sales" },
    });
    expect(app1Res.status()).toBe(201);
    nestedAppId = ((await app1Res.json()) as { id: string }).id;

    const mod1Res = await request.post(`${API_BASE}/meta/apps/${nestedAppId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApiName,
        label: "Orders",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(mod1Res.status()).toBe(201);
    nestedModelId = ((await mod1Res.json()) as { id: string }).id;

    // Grant `user` role read permission on `order`
    const permRes = await request.put(`${API_BASE}/admin/roles/user/permissions`, {
      headers: DEV_HEADERS,
      data: {
        permissions: [
          {
            modelId: nestedModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(permRes.status()).toBe(200);

    // Create flat app (no menus, no settings)
    const app2Res = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: flatAppApi, label: "M21 Flat App" },
    });
    expect(app2Res.status()).toBe(201);
    const flatAppId = ((await app2Res.json()) as { id: string }).id;

    await request.post(`${API_BASE}/meta/apps/${flatAppId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "note",
        label: "Notes",
        scope: "company",
        fields: [{ apiName: "body", label: "Body", type: "text", required: true }],
      },
    });
  });

  test("M117: Builder configures 3-level nested menus and top bar falls back to flat links when unconfigured", async ({
    page,
  }) => {
    await login(page, adminEmail);

    // 1. Flat app without custom menus shows flat model links
    await page.goto(`/c/MAIN/apps/${flatAppApi}/note`);
    await expect(page.getByTestId("app-flat-menus")).toBeVisible();
    await expect(page.getByTestId("submenu-model-note")).toBeVisible();

    // 2. Open Builder for nestedAppApi and configure 3-level menu: Sales -> Reports -> Orders
    await page.goto(`/builder/apps/${nestedAppApi}`);
    await expect(page.getByTestId("app-menu-tree-editor")).toBeVisible();

    // Add level 1 folder: Sales
    await page.getByTestId("builder-menus-kind-select").selectOption("folder");
    await page.getByTestId("builder-menus-label-input").fill("Sales");
    await page.getByTestId("builder-menus-label-ar-input").fill("المبيعات");
    await page.getByTestId("builder-menus-add-btn").click();

    // Add level 2 folder: Reports under Sales
    await page.getByTestId("builder-menus-kind-select").selectOption("folder");
    await page.getByTestId("builder-menus-parent-select").selectOption({ label: "Sales" });
    await page.getByTestId("builder-menus-label-input").fill("Reports");
    await page.getByTestId("builder-menus-add-btn").click();

    // Add level 3 model: Orders under Reports
    await page.getByTestId("builder-menus-kind-select").selectOption("model");
    await page.getByTestId("builder-menus-parent-select").selectOption({ label: "Reports" });
    await page.getByTestId("builder-menus-label-input").fill("Orders");
    await page.getByTestId("builder-menus-model-select").selectOption(nestedModelId);
    await page.getByTestId("builder-menus-add-btn").click();

    await page.getByTestId("builder-menus-save-btn").click();
    await expect(page.getByText("App menus saved.")).toBeVisible();

    // 3. Navigate to runtime app and verify nested dropdown
    await page.goto(`/c/MAIN/apps/${nestedAppApi}/${modelApiName}`);
    await expect(page.getByTestId("app-nested-menus")).toBeVisible();
    const folderTrigger = page.getByRole("button", { name: "Sales" });
    await expect(folderTrigger).toBeVisible();
    await folderTrigger.click();
    const reportsTrigger = page.getByRole("menuitem", { name: "Reports" });
    await expect(reportsTrigger).toBeVisible();
    await reportsTrigger.hover();
    await expect(page.getByRole("menuitem", { name: "Orders" })).toBeVisible();
  });

  test("M118: Settings Gear is hidden when hasSettings=false and opens unified settings page when hasSettings=true", async ({
    page,
    request,
  }) => {
    await login(page, adminEmail);

    // Hidden on flatAppApi (hasSettings=false)
    await page.goto(`/c/MAIN/apps/${flatAppApi}/note`);
    await expect(page.getByTestId("app-submenu-bar")).toBeVisible();
    await expect(page.getByTestId("app-settings-gear-btn")).toHaveCount(0);

    // Add app-level and model-level setting definitions to nestedAppId
    const appDefRes = await request.post(
      `${API_BASE}/meta/apps/${nestedAppId}/settings/definitions`,
      {
        headers: DEV_HEADERS,
        data: {
          key: "default_currency",
          label: "Default Currency",
          labelAr: "العملة الافتراضية",
          fieldType: "select",
          options: [
            { value: "USD", label: "USD" },
            { value: "EGP", label: "EGP" },
          ],
          defaultValue: "USD",
        },
      },
    );
    expect(appDefRes.status()).toBe(201);

    const modelDefRes = await request.post(
      `${API_BASE}/meta/apps/${nestedAppId}/settings/definitions`,
      {
        headers: DEV_HEADERS,
        data: {
          modelId: nestedModelId,
          key: "auto_approve",
          label: "Auto Approve Orders",
          fieldType: "boolean",
          defaultValue: false,
        },
      },
    );
    expect(modelDefRes.status()).toBe(201);

    // Reload runtime page and click gear
    await page.goto(`/c/MAIN/apps/${nestedAppApi}/${modelApiName}`);
    const gearBtn = page.getByTestId("app-settings-gear-btn");
    await expect(gearBtn).toBeVisible();
    await gearBtn.click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${nestedAppApi}/settings`));
    await expect(page.getByTestId("app-settings-page")).toBeVisible();
    await expect(page.getByTestId("app-setting-row-default_currency")).toBeVisible();
    await expect(page.getByTestId("app-settings-model-group-order")).toBeVisible();
  });

  test("M119: Admin saves and resets app/model settings while non-builder user sees read-only view", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${nestedAppApi}/settings`);

    await page.getByTestId("app-setting-control-default_currency").selectOption("EGP");
    await page.getByTestId("app-setting-control-auto_approve").check();
    await page.getByTestId("app-settings-save-btn").click();
    await expect(page.getByText("Settings saved.")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("app-setting-control-default_currency")).toHaveValue("EGP");
    await expect(page.getByTestId("app-setting-control-auto_approve")).toBeChecked();

    // Reset default_currency to default
    await page.getByTestId("app-setting-reset-default_currency").click();
    await expect(page.getByTestId("app-setting-control-default_currency")).toHaveValue("USD");

    // Non-builder user sees read-only banner and disabled controls
    await login(page, salesEmail);
    await page.goto(`/c/MAIN/apps/${nestedAppApi}/settings`);
    await expect(page.getByTestId("app-settings-readonly-banner")).toBeVisible();
    await expect(page.getByTestId("app-setting-control-default_currency")).toBeDisabled();
    await expect(page.getByTestId("app-settings-save-btn")).toHaveCount(0);
  });

  test("M120: EN LTR and AR RTL @axe-core/playwright WCAG AA scan passes with 0 violations", async ({
    page,
  }) => {
    await login(page, adminEmail);

    // EN LTR
    await page.goto(`/c/MAIN/apps/${nestedAppApi}/settings`);
    await expect(page.getByTestId("app-settings-page")).toBeVisible();
    const enScan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(enScan.violations).toEqual([]);

    // Switch to AR RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("app-settings-page")).toBeVisible();
    const arScan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(arScan.violations).toEqual([]);
  });
});
