import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75k-admin-${runTag}@example.com`;
const password = "m75k-strong-password-123";
const appApi = `m75k_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "invoice";
const dashApi = `sales_dash_${runTag.replace(/[^a-z0-9]/g, "").slice(-6)}`;
const dashLabel = `Executive Sales ${runTag}`;

let mainCompanyId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5k User-Defined Indexes & Dashboards E2E Gate (M71-M74)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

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
        displayName: "M7.5k Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5k Sales" },
    });
    expect(appRes.ok()).toBe(true);
    const appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "paid", label: "Paid" },
                { value: "draft", label: "Draft" },
              ],
            },
          },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);

    // Seed invoice records
    const rows = [
      { code: "INV-101", status: "paid", amount: "450.00" },
      { code: "INV-102", status: "paid", amount: "550.00" },
      { code: "INV-103", status: "draft", amount: "200.00" },
    ];
    for (const row of rows) {
      const r = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
        headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
        data: row,
      });
      expect(r.ok()).toBe(true);
    }
  });

  test("M71: Builder creates composite unique index on model without exposing ixu_ physical name", async ({
    page,
  }) => {
    const idxName = `idx_sc_${Date.now().toString(36)}`;
    await loginAsAdmin(page);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-security").click();

    await expect(page.getByText("Database Indexes")).toBeVisible();
    await page.getByRole("button", { name: "Add index" }).click();

    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Index API name").fill(idxName);
    await dialog.getByLabel(/Status/).check();
    await dialog.getByLabel(/Code/).check();
    await dialog.getByLabel(/Enforce unique values/).check();
    await dialog.getByRole("button", { name: "Create index" }).click();

    await expect(page.getByText(idxName)).toBeVisible();
    await expect(page.getByText("Fields: status, code")).toBeVisible();
    await expect(page.locator("span").filter({ hasText: /^Unique$/ })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("ixu_");
  });

  test("M72: Builder creates dashboard with KPI, Bar, Donut & Table widgets and previews it", async ({
    page,
  }) => {
    const uniqueDashApi = `${dashApi}_${Date.now().toString(36)}`;
    await loginAsAdmin(page);
    await page.goto("/builder/dashboards");

    await page.getByRole("button", { name: "New dashboard" }).click();
    const createDialog = page.getByRole("dialog");
    await createDialog.getByLabel("Dashboard label").fill(dashLabel);
    await createDialog.getByLabel("Dashboard API name").fill(uniqueDashApi);
    await createDialog.getByRole("button", { name: "Create dashboard" }).click();

    await expect(page).toHaveURL(/\/builder\/dashboards\/.+/);
    await expect(page.getByRole("heading", { level: 1, name: dashLabel })).toBeVisible();

    // 1. Add KPI widget
    await page.getByRole("button", { name: "Add widget" }).click();
    let wDialog = page.getByRole("dialog");
    await wDialog.getByLabel("Widget type").selectOption("kpi");
    await wDialog.getByLabel("Title").fill("Total Revenue");
    await wDialog.getByLabel("App").selectOption(appApi);
    await wDialog.getByLabel("Model").selectOption(modelApi);
    await wDialog.getByLabel("Metric function").selectOption("sum");
    await wDialog.getByLabel("Metric field").fill("amount");
    await wDialog.getByLabel("Metric alias").fill("total_revenue");
    await wDialog.getByRole("button", { name: "Save widget" }).click();

    // 2. Add Bar Chart widget
    await page.getByRole("button", { name: "Add widget" }).click();
    wDialog = page.getByRole("dialog");
    await wDialog.getByLabel("Widget type").selectOption("bar");
    await wDialog.getByLabel("Title").fill("Revenue by Status");
    await wDialog.getByLabel("App").selectOption(appApi);
    await wDialog.getByLabel("Model").selectOption(modelApi);
    await wDialog.getByLabel("Group by field").fill("status");
    await wDialog.getByLabel("Metric function").selectOption("sum");
    await wDialog.getByLabel("Metric field").fill("amount");
    await wDialog.getByLabel("Metric alias").fill("sum_amount");
    await wDialog.getByRole("button", { name: "Save widget" }).click();

    // 3. Add Donut Chart widget
    await page.getByRole("button", { name: "Add widget" }).click();
    wDialog = page.getByRole("dialog");
    await wDialog.getByLabel("Widget type").selectOption("donut");
    await wDialog.getByLabel("Title").fill("Invoices by Status");
    await wDialog.getByLabel("App").selectOption(appApi);
    await wDialog.getByLabel("Model").selectOption(modelApi);
    await wDialog.getByLabel("Group by field").fill("status");
    await wDialog.getByLabel("Metric function").selectOption("count");
    await wDialog.getByLabel("Metric alias").fill("cnt");
    await wDialog.getByRole("button", { name: "Save widget" }).click();

    // 4. Add Table widget
    await page.getByRole("button", { name: "Add widget" }).click();
    wDialog = page.getByRole("dialog");
    await wDialog.getByLabel("Widget type").selectOption("table");
    await wDialog.getByLabel("Title").fill("Status Summary");
    await wDialog.getByLabel("App").selectOption(appApi);
    await wDialog.getByLabel("Model").selectOption(modelApi);
    await wDialog.getByLabel("Group by field").fill("status");
    await wDialog.getByLabel("Metric function").selectOption("sum");
    await wDialog.getByLabel("Metric field").fill("amount");
    await wDialog.getByLabel("Metric alias").fill("total");
    await wDialog.getByRole("button", { name: "Save widget" }).click();

    await expect(page.getByText("Live preview")).toBeVisible();
    await page.getByRole("button", { name: "Save dashboard" }).click();
    await expect(page.getByText("Dashboard saved.")).toBeVisible();
  });

  test("M73: Runtime user opens /c/MAIN/dashboards, views live aggregated charts, and toggles View data table", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/c/MAIN/dashboards");

    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();
    const dashTab = page.getByRole("button", { name: dashLabel }).first();
    if (await dashTab.isVisible()) {
      await dashTab.click();
    }
    await expect(page.getByText("1,200.00").first()).toBeVisible();

    await expect(page.getByRole("img", { name: "Revenue by Status" })).toBeVisible();
    await expect(page.getByRole("img", { name: "Invoices by Status" })).toBeVisible();

    const viewTableButtons = page.getByRole("button", { name: "View data table" });
    await expect(viewTableButtons.first()).toBeVisible();
    await viewTableButtons.first().click();

    await expect(page.getByRole("img", { name: "Revenue by Status" })).not.toBeVisible();
    await expect(page.getByText("1,000.00").first()).toBeVisible();
  });

  test("M74: @axe-core/playwright WCAG AA passes on Builder & Runtime Dashboards in EN LTR & AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // 1. Builder Dashboards (EN LTR)
    await page.goto("/builder/dashboards");
    await expect(page.getByRole("heading", { name: "Dashboards" })).toBeVisible();
    const axeBuilderEn = await new AxeBuilder({ page }).analyze();
    expect(axeBuilderEn.violations).toEqual([]);

    // 2. Runtime Dashboards (EN LTR)
    await page.goto("/c/MAIN/dashboards");
    const dashTabEn = page.getByRole("button", { name: dashLabel }).first();
    if (await dashTabEn.isVisible()) {
      await dashTabEn.click();
    }
    await expect(page.getByRole("img", { name: "Revenue by Status" })).toBeVisible();
    const axeRuntimeEn = await new AxeBuilder({ page }).analyze();
    expect(axeRuntimeEn.violations).toEqual([]);

    // 3. Switch to Arabic RTL and audit Runtime Dashboards
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const dashTabAr = page.getByRole("button", { name: dashLabel }).first();
    if (await dashTabAr.isVisible()) {
      await dashTabAr.click();
    }
    await expect(page.getByRole("img", { name: "Revenue by Status" })).toBeVisible();
    const axeRuntimeAr = await new AxeBuilder({ page }).analyze();
    expect(axeRuntimeAr.violations).toEqual([]);

    // Reset to English
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "en");
    });
  });
});
