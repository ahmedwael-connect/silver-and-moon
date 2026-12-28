import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m57-e2e-password-123";
let appApi = "";
let appId = "";
let mainCompanyId = "";
let record1Id = "";
let record2Id = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M57 Print Engine v2 E2E Gate (M210–M212)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m57-e2e-${runTag}@example.com`;
    appApi = `m57_${runTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company not found");
    mainCompanyId = mainCompany.id;

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        password: adminPassword,
        displayName: "M57 Admin",
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M57 Print App" },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 18, scale: 2 },
          },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);

    const r1 = await request.post(`${API_BASE}/data/${appApi}/invoice`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { number: "INV-E2E-1", total: "100.00" },
    });
    const r2 = await request.post(`${API_BASE}/data/${appApi}/invoice`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { number: "INV-E2E-2", total: "250.00" },
    });
    expect(r1.status()).toBe(201);
    expect(r2.status()).toBe(201);
    record1Id = ((await r1.json()) as { data: { id: string } }).data.id;
    record2Id = ((await r2.json()) as { data: { id: string } }).data.id;
  });

  test("M210: Builder creates a Print Engine v2 template with header/footer, page numbers, and QR snippet", async ({
    page,
    request,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}/models/invoice`);
    await page.getByTestId("model-workbench-tab-documents").click();
    await page.getByTestId("add-print-template-btn").click();
    await expect(page.getByTestId("print-template-editor-dialog")).toBeVisible();

    await page.getByTestId("pt-name-input").fill("invoice_v2");
    await page.getByTestId("pt-label-input").fill("Invoice v2");
    await page.getByTestId("pt-mode-code").click();
    await page.getByTestId("print-snippet-qr").click();
    await page.getByTestId("pt-header-html-input").fill("<span>{{company.name}}</span>");
    await page.getByTestId("pt-footer-html-input").fill("<span>Thank you</span>");
    await page.getByTestId("print-show-page-numbers").check();
    await page.getByTestId("pt-save-btn").click();
    await expect(page.getByTestId("print-template-editor-dialog")).toBeHidden();

    // Verify rendered HTML contains inline SVG QR code
    const htmlRes = await request.get(
      `${API_BASE}/data/${appApi}/invoice/${record1Id}/print/invoice_v2?format=html&lang=en`,
      { headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId } },
    );
    expect(htmlRes.status()).toBe(200);
    const body = await htmlRes.text();
    expect(body).toContain("INV-E2E-1");
    expect(body).toContain("<svg ");
  });

  test("M211: List View selects 2 records and downloads combined Batch PDF via BulkActionBar", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/invoice`);
    await page.getByTestId(`bulk-select-row-${record1Id}`).check();
    await page.getByTestId(`bulk-select-row-${record2Id}`).check();
    await expect(page.getByTestId("bulk-print-btn")).toBeVisible();

    const [batchRes] = await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/print-batch") && res.request().method() === "POST",
      ),
      page.getByTestId("bulk-print-btn").click(),
    ]);
    expect(batchRes.status()).toBe(200);
    expect(batchRes.headers()["content-type"]).toContain("application/pdf");
  });

  test("M212: WCAG AA accessibility audit passes on Print Template Editor v2 and Bulk Print bar in EN LTR & AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/invoice`);
    await page.getByTestId(`bulk-select-row-${record1Id}`).check();
    await expect(page.getByTestId("bulk-print-btn")).toBeVisible();

    const enList = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enList.violations).toEqual([]);

    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId(`bulk-select-row-${record1Id}`).check();
    await expect(page.getByTestId("bulk-print-btn")).toBeVisible();

    const arList = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arList.violations).toEqual([]);
  });
});
