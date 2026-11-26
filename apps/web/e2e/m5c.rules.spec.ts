import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `m5c-admin-${runTag}@example.com`;
const password = "m5c-strong-password-123";
const appApi = `rul_${runTag.slice(-6)}`;
const modelApi = "expense";

let mainCompanyId = "";
let appId = "";
let modelId = "";

test.describe.configure({ mode: "serial" });

test.describe("M5c Live UI Conditions E2E (T39)", () => {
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
        displayName: "M5c Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(userRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M5c Rules App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Expense",
        scope: "company",
        fields: [
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "approved", label: "Approved" },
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
          { apiName: "notes", label: "Notes", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    const hideNotesRuleRes = await request.post(`${API_BASE}/meta/rules`, {
      headers: DEV_HEADERS,
      data: {
        modelId,
        name: "hide_notes_when_approved",
        label: "Hide notes when approved",
        kind: "ui_condition",
        targetField: "notes",
        uiEffect: "hidden",
        expression: 'status == "approved"',
      },
    });
    expect(hideNotesRuleRes.ok()).toBe(true);

    const lockAmountRuleRes = await request.post(`${API_BASE}/meta/rules`, {
      headers: DEV_HEADERS,
      data: {
        modelId,
        name: "lock_amount_when_approved",
        label: "Lock amount when approved",
        kind: "ui_condition",
        targetField: "amount",
        uiEffect: "readonly",
        expression: 'status == "approved"',
      },
    });
    expect(lockAmountRuleRes.ok()).toBe(true);
  });

  test("T39: live ui_condition rules hide and disable fields in Record Form with 0 axe violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await expect(page.getByTestId("widget-status")).toBeVisible();

    // Initially status is empty -> notes is visible and amount is editable
    await expect(page.getByTestId("widget-notes")).toBeVisible();
    await expect(page.getByTestId("widget-amount")).toBeEnabled();

    // Select "draft" -> notes still visible and amount still editable
    await page.getByTestId("widget-status").selectOption("draft");
    await expect(page.getByTestId("widget-notes")).toBeVisible();
    await expect(page.getByTestId("widget-amount")).toBeEnabled();

    // Select "approved" -> notes becomes hidden and amount becomes disabled (readonly)
    await page.getByTestId("widget-status").selectOption("approved");
    await expect(page.getByTestId("widget-notes")).toHaveCount(0);
    await expect(page.getByTestId("widget-amount")).toBeDisabled();

    // Accessibility check with axe-core
    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);

    // Switch back to "draft" -> notes reappears and amount becomes enabled again
    await page.getByTestId("widget-status").selectOption("draft");
    await expect(page.getByTestId("widget-notes")).toBeVisible();
    await expect(page.getByTestId("widget-amount")).toBeEnabled();
  });
});
