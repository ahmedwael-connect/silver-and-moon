import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75g-admin-${runTag}@example.com`;
const password = "m75g-strong-password-123";
const appApi = `m75g_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "print_invoice";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let recordId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5g Print Templates & PDF Generation E2E Gate (M55-M58)", () => {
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
        displayName: "M7.5g Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5g E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Print Invoice",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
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

    const recRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "X-Company-Id": mainCompanyId,
      },
      data: { title: "فاتورة مبيعات #501", amount: "1990.00" },
    });
    expect(recRes.ok()).toBe(true);
    recordId = ((await recRes.json()) as { data: { id: string } }).data.id;
    expect(recordId).not.toBe("");
  });

  test("M55: Builder creates an Arabic/RTL-ready print template and previews it in the dialog", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-documents").click();

    await expect(page.getByTestId("model-print-templates-card")).toBeVisible();
    await page.getByTestId("add-print-template-btn").click();
    await expect(page.getByTestId("print-template-editor-dialog")).toBeVisible();

    await page.getByTestId("pt-name-input").fill("arabic_invoice");
    await page.getByTestId("pt-label-input").fill("Arabic Invoice");
    await page.getByTestId("pt-preview-lang-ar").click();

    const previewIframe = page.getByTestId("pt-live-preview-iframe");
    await expect(previewIframe).toHaveAttribute("sandbox", "");
    const srcdoc = await previewIframe.getAttribute("srcdoc");
    expect(srcdoc).toContain('dir="rtl"');

    await page.getByTestId("pt-save-btn").click();
    await expect(page.getByTestId("print-template-row-arabic_invoice")).toBeVisible();
  });

  test("M56: Runtime record form downloads real PDF (%PDF- magic bytes) via Print / PDF menu", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);

    await expect(page.getByTestId("record-print-menu-btn")).toBeVisible();
    await page.getByTestId("record-print-menu-btn").click();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("print-download-pdf-arabic_invoice").click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".pdf");

    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const bytes = fs.readFileSync(filePath as string);
    expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  test("M57: Runtime record form opens Arabic HTML Print Preview with dir=rtl", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("record-print-menu-btn").click();
    await page.getByTestId("print-preview-html-arabic_invoice").click();

    await expect(page.getByTestId("record-print-preview-dialog")).toBeVisible();
    const iframe = page.getByTestId("record-print-preview-iframe");
    await expect(iframe).toHaveAttribute("sandbox", "");
    const srcdoc = await iframe.getAttribute("srcdoc");
    expect(srcdoc).toContain('<html lang="ar" dir="rtl">');
    expect(srcdoc).toContain("فاتورة مبيعات #501");
  });

  test("M58: @axe-core/playwright WCAG AA passes on Builder Print Templates & Record Form Print Preview in EN LTR & AR RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // 1. Builder Print Templates in EN LTR
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "en");
    });
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-documents").click();
    await expect(page.getByTestId("print-template-row-arabic_invoice")).toBeVisible();
    const builderEnAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(builderEnAxe.violations).toEqual([]);

    // 2. Record Form Print Preview in AR RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId("record-print-menu-btn").click();
    await page.getByTestId("print-preview-html-arabic_invoice").click();
    await expect(page.getByTestId("record-print-preview-dialog")).toBeVisible();

    const recordArAxe = await new AxeBuilder({ page })
      .exclude("iframe")
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(recordArAxe.violations).toEqual([]);
  });
});
