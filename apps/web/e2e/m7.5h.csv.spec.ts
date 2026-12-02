import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { CSV_UTF8_BOM, parseCsv } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75h-admin-${runTag}@example.com`;
const password = "m75h-strong-password-123";
const appApi = `m75h_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "csv_order";

let mainCompanyId = "";
let appId = "";
let modelId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5h CSV Import & Export E2E Gate (M59-M62)", () => {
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
        displayName: "M7.5h Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5h E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "CSV Order",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: true },
          { apiName: "customer_name", label: "Customer Name", type: "text", required: true },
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
    modelId = ((await modelRes.json()) as { id: string }).id;
    expect(modelId).not.toBe("");

    // Seed two records (one Arabic, one English)
    for (const rec of [
      { code: "E2E-AR-01", customer_name: "شركة النيل للتجارة", amount: "1250.50" },
      { code: "E2E-EN-02", customer_name: "Other Customer", amount: "400.00" },
    ]) {
      const recRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
        headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
        data: rec,
      });
      expect(recRes.ok()).toBe(true);
    }
  });

  test("M59: Export CSV from Record List downloads UTF-8 BOM CSV with Arabic text and active filter applied", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await expect(page.getByText("E2E-AR-01")).toBeVisible();
    await expect(page.getByText("E2E-EN-02")).toBeVisible();

    // Apply quick search filter for E2E-AR-01
    await page.getByTestId("quick-search-input").fill("E2E-AR-01");
    await expect(page.getByText("E2E-EN-02")).not.toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("export-csv-btn").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`${modelApi}-export.csv`);

    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    if (!filePath) throw new Error("Expected downloaded CSV path");
    const text = fs.readFileSync(filePath, "utf8");
    expect(text.startsWith(CSV_UTF8_BOM)).toBe(true);
    const rows = parseCsv(text);
    expect(rows.length).toBe(2);
    expect(rows[1]).toContain("E2E-AR-01");
    expect(rows[1]).toContain("شركة النيل للتجارة");
  });

  test("M60: Import CSV dry-run shows row-level validation errors without creating records", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await expect(page.getByTestId("import-csv-btn")).toBeVisible();

    await page.getByTestId("import-csv-btn").click();
    await expect(page.getByTestId("csv-import-dialog")).toBeVisible();

    const badCsv = [
      "code,customer_name,amount",
      "E2E-DRY-OK,Valid Name,100.00",
      "E2E-DRY-BAD,Bad Decimal,not_a_number",
    ].join("\r\n");

    await page.getByTestId("csv-file-input").setInputFiles({
      name: "dry-run-bad.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(badCsv, "utf8"),
    });

    await page.getByTestId("csv-dry-run-btn").click();
    await expect(page.getByTestId("csv-errors-table")).toBeVisible();
    await expect(page.getByTestId("csv-errors-table")).toContainText("3");
    await expect(page.getByTestId("csv-errors-table")).toContainText("amount");
    await expect(page.getByTestId("csv-import-commit-btn")).toBeDisabled();

    // Close dialog and confirm E2E-DRY-OK was not created
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("csv-import-dialog")).not.toBeVisible();
    await expect(page.getByText("E2E-DRY-OK")).not.toBeVisible();
  });

  test("M61: Import CSV commits valid rows and refreshes Record List", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);

    await page.getByTestId("import-csv-btn").click();
    await expect(page.getByTestId("csv-import-dialog")).toBeVisible();

    const goodCsv = [
      `${CSV_UTF8_BOM}code,customer_name,amount`,
      "E2E-IMP-01,مؤسسة السلام,750.25",
      "E2E-IMP-02,Sunrise LLC,320.00",
    ].join("\r\n");

    await page.getByTestId("csv-file-input").setInputFiles({
      name: "valid-import.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(goodCsv, "utf8"),
    });

    await page.getByTestId("csv-dry-run-btn").click();
    await expect(page.getByTestId("csv-import-commit-btn")).toBeEnabled();

    await page.getByTestId("csv-import-commit-btn").click();
    await expect(page.getByTestId("csv-import-dialog")).not.toBeVisible();

    await expect(page.getByText("E2E-IMP-01")).toBeVisible();
    await expect(page.getByText("مؤسسة السلام")).toBeVisible();
    await expect(page.getByText("E2E-IMP-02")).toBeVisible();
  });

  test("M62: axe-core WCAG AA passes on Record List & CSV Import Dialog in EN LTR & AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await expect(page.getByTestId("import-csv-btn")).toBeVisible();

    // EN LTR on Record List
    const enListResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enListResults.violations).toEqual([]);

    // EN LTR on CSV Import Dialog
    await page.getByTestId("import-csv-btn").click();
    await expect(page.getByTestId("csv-import-dialog")).toBeVisible();
    const enDialogResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(enDialogResults.violations).toEqual([]);
    await page.keyboard.press("Escape");

    // Switch to Arabic RTL
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const arListResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arListResults.violations).toEqual([]);

    await page.getByTestId("import-csv-btn").click();
    await expect(page.getByTestId("csv-import-dialog")).toBeVisible();
    const arDialogResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(arDialogResults.violations).toEqual([]);
  });
});
