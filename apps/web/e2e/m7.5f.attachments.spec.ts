import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75f-admin-${runTag}@example.com`;
const password = "m75f-strong-password-123";
const appApi = `m75f_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "expense_doc";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let recordId = "";

async function ensureChatterOpen(page: Page): Promise<void> {
  const toggle = page.getByTestId("chatter-drawer-toggle");
  const tab = page.getByTestId("chatter-tab-attachments");
  await toggle.or(tab).locator("visible=true").first().waitFor({ timeout: 15_000 });
  if (await toggle.isVisible()) {
    await toggle.click();
  }
}

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7.5f Record Attachments E2E Gate (M51-M54)", () => {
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
        displayName: "M7.5f Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5f E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Expense Doc",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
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
      data: { title: "Travel Receipt" },
    });
    expect(recRes.ok()).toBe(true);
    recordId = ((await recRes.json()) as { data: { id: string } }).data.id;
  });

  test("M51: upload PDF attachment on record form, reload page, verify persisted in list and download succeeds", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();

    await expect(page.getByRole("heading", { name: "Attachments" })).toBeVisible();
    await expect(page.getByText("No attachments yet.")).toBeVisible();

    const fileInput = page.getByTestId("attachment-file-input");
    await fileInput.setInputFiles({
      name: "receipt-e2e.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%M7.5f E2E\n", "utf8"),
    });

    await expect(page.getByText("receipt-e2e.pdf")).toBeVisible();

    await page.reload();
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();
    await expect(page.getByText("receipt-e2e.pdf")).toBeVisible();

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download receipt-e2e.pdf" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("receipt-e2e.pdf");
  });

  test("M52: delete attachment with confirmation dialog removes item from list and storage", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();

    await expect(page.getByText("receipt-e2e.pdf")).toBeVisible();
    await page.getByRole("button", { name: "Delete receipt-e2e.pdf" }).click();

    await expect(page.getByRole("heading", { name: "Delete attachment" })).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(page.getByText("No attachments yet.")).toBeVisible();
    await page.reload();
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();
    await expect(page.getByText("No attachments yet.")).toBeVisible();
  });

  test("M53: disallowed file type validation shows inline error without uploading", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();

    let postCalls = 0;
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().includes("/attachments")) {
        postCalls += 1;
      }
    });

    const fileInput = page.getByTestId("attachment-file-input");
    await fileInput.setInputFiles({
      name: "unsafe.html",
      mimeType: "text/html",
      buffer: Buffer.from("<script>alert(1)</script>", "utf8"),
    });

    await expect(page.getByRole("alert")).toContainText("This file type is not allowed.");
    expect(postCalls).toBe(0);
  });

  test("M54: RecordAttachmentsPanel passes axe-core WCAG AA in English LTR and Arabic RTL", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();

    const fileInput = page.getByTestId("attachment-file-input");
    await fileInput.setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: Buffer.from("png-bytes", "utf8"),
    });
    await expect(page.getByText("sample.png")).toBeVisible();

    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const ltrAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(ltrAxe.violations).toEqual([]);

    await page.getByTestId("chatter-drawer-close").click();
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await ensureChatterOpen(page);
    await page.getByTestId("chatter-tab-attachments").click();
    await expect(page.getByText("sample.png")).toBeVisible();

    const rtlAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(rtlAxe.violations).toEqual([]);

    // Switch back to English LTR
    await page.getByTestId("chatter-drawer-close").click();
    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });
});
