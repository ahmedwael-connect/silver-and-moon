import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m7a-admin-${runTag}@example.com`;
const password = "m7a-strong-password-123";
const appApi = `m7a_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "invoice";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let createdScriptId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7a Script Editor E2E Gate (T44-T49)", () => {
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

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M7a Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(userRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7a E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "qty", label: "Quantity", type: "number", required: true },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;
  });

  test("T44: Builder Scripts list filters and creates a new script navigating to editor", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto("/builder/scripts");

    await expect(page.getByRole("heading", { name: "Scripts", exact: true })).toBeVisible();

    // Filter by our app
    await page.getByLabel("App").selectOption(appId);
    await page.getByLabel("Model").selectOption(modelId);

    const uniqueScriptName = `calc_${Date.now().toString(36)}`;
    await page.getByRole("button", { name: "New script" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("App")).toHaveValue(appId);
    await expect(dialog.getByLabel("Model")).toHaveValue(modelId);
    await dialog.getByLabel("Label").fill("Calc Invoice E2E");
    await dialog.getByLabel("API name").fill(uniqueScriptName);
    await dialog.getByRole("button", { name: "Create script" }).click();

    await expect(page).toHaveURL(/\/builder\/scripts\/[a-z0-9]+/i);
    const urlParts = page.url().split("/");
    createdScriptId = urlParts[urlParts.length - 1] ?? "";
    expect(createdScriptId).not.toBe("");

    await expect(page.getByText("v1", { exact: true })).toBeVisible();
    await expect(
      page.locator('[data-testid="monaco-editor-container"] .monaco-editor'),
    ).toBeVisible({
      timeout: 15_000,
    });
  });

  test("T45: Script Editor edits code in Monaco, tests unsaved code, saves persistence, and guards dirty navigation", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/builder/scripts/${createdScriptId}`);

    const monacoEditor = page.locator('[data-testid="monaco-editor-container"] .monaco-editor');
    await expect(monacoEditor).toBeVisible({ timeout: 15_000 });

    // Focus Monaco editor and replace content cleanly
    await monacoEditor.locator(".view-lines").click();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText(
      'log.info("e2e-unsaved"); return { doubled: Number(ctx.record.qty) * 2 };',
    );

    await expect(page.getByText("Unsaved changes")).toBeVisible();

    // Run Test Runner on unsaved code
    const recordBox = page.getByLabel("Sample record (JSON)");
    await recordBox.fill('{"qty": 7}');
    await page.getByRole("button", { name: "Run test" }).click();

    const resultPanel = page.getByTestId("script-test-result");
    await expect(resultPanel).toBeVisible({ timeout: 15_000 });
    await expect(resultPanel).toContainText("e2e-unsaved");
    await expect(resultPanel).toContainText("14");

    // Verify dirty-navigation guard blocks leaving
    await page.getByRole("link", { name: "Back to scripts" }).click();
    await expect(page.getByRole("heading", { name: "Unsaved script changes" })).toBeVisible();
    await page.getByRole("button", { name: "Stay" }).click();

    // Save and verify revision bumps to v2 and persists across reload
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("v2", { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Unsaved changes")).toHaveCount(0);

    await page.reload();
    await expect(page.getByText("v2", { exact: true })).toBeVisible();
  });

  test("T46: Versions & Diff tab renders Monaco DiffEditor and restores older version via Load into editor", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/builder/scripts/${createdScriptId}`);

    await page.getByRole("tab", { name: "Versions & Diff" }).click();
    await expect(
      page.locator('[data-testid="monaco-diff-container"] .monaco-diff-editor'),
    ).toBeVisible({ timeout: 15_000 });

    // Select v1 as base and load into editor
    await page.getByLabel("Original (Base)").selectOption("1");
    await page.getByRole("button", { name: "Load into editor" }).click();

    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("v3", { exact: true })).toBeVisible({ timeout: 10_000 });
  });

  test("T47: Execution Logs tab shows runs and Model Detail page shows Scripts shortcut card", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/builder/scripts/${createdScriptId}`);

    await page.getByRole("tab", { name: "Execution Logs" }).click();
    await expect(page.getByText("e2e-unsaved")).toBeVisible({ timeout: 10_000 });

    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    const scriptsCard = page.getByTestId("model-scripts-card");
    await expect(scriptsCard).toBeVisible();
    await expect(scriptsCard).toContainText("Calc Invoice E2E");

    await scriptsCard.getByRole("button", { name: "New script" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByLabel("App", { exact: true })).toHaveValue(appId);
    await expect(page.getByLabel("Model", { exact: true })).toHaveValue(modelId);
  });

  test("T48: Accessibility (axe-core 0 violations) and zero external CDN requests during Monaco load", async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    page.on("request", (req) => {
      const url = req.url();
      if (
        !url.startsWith("http://127.0.0.1:") &&
        !url.startsWith("http://localhost:") &&
        !url.startsWith("https://fonts.googleapis.com/") &&
        !url.startsWith("https://fonts.gstatic.com/") &&
        !url.startsWith("data:") &&
        !url.startsWith("blob:")
      ) {
        externalRequests.push(url);
      }
    });

    await loginAsAdmin(page);
    await page.goto("/builder/scripts");
    await expect(page.getByRole("heading", { name: "Scripts", exact: true })).toBeVisible();

    const listAxe = await new AxeBuilder({ page }).analyze();
    expect(listAxe.violations).toEqual([]);

    await page.goto(`/builder/scripts/${createdScriptId}`);
    await expect(
      page.locator('[data-testid="monaco-editor-container"] .monaco-editor'),
    ).toBeVisible({
      timeout: 15_000,
    });

    const editorAxe = await new AxeBuilder({ page }).analyze();
    expect(editorAxe.violations).toEqual([]);
    expect(externalRequests).toEqual([]);
  });

  test("T49: Arabic RTL mode keeps shell RTL while Monaco code canvas remains dir=ltr with 0 axe violations", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.goto(`/builder/scripts/${createdScriptId}`);

    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    const monacoContainer = page.getByTestId("monaco-editor-container");
    await expect(monacoContainer).toHaveAttribute("dir", "ltr");
    await expect(monacoContainer.locator(".monaco-editor")).toBeVisible({ timeout: 15_000 });

    const rtlAxe = await new AxeBuilder({ page }).analyze();
    expect(rtlAxe.violations).toEqual([]);

    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "en");
    });
  });
});
