import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m75c-admin-${runTag}@example.com`;
const password = "m75c-strong-password-123";
const appApi = `m75c_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "expense_claim";

let mainCompanyId = "";
let appId = "";

async function ensureChatterOpen(page: Page): Promise<void> {
  const toggle = page.getByTestId("chatter-drawer-toggle");
  const list = page.getByTestId("record-history-list");
  await toggle.or(list).first().waitFor({ state: "visible", timeout: 15_000 });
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

test.describe("M7.5c Status Workflows E2E Gate (M39-M42)", () => {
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
        displayName: "M7.5c Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7.5c E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Expense Claim",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true, unique: false },
          {
            apiName: "amount",
            label: "Amount",
            type: "number",
            required: true,
            unique: false,
            config: { defaultValue: 0 },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            unique: false,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "submitted", label: "Submitted" },
                { value: "approved", label: "Approved" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
  });

  test("M39: Builder configures status workflow (select field, initial state, locked states, transitions with guard & confirmation)", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();

    const card = page.getByTestId("model-workflow-card");
    await expect(card).toBeVisible();

    // Mark "approved" as locked
    await page.getByTestId("wf-locked-approved").check();

    // Add "submit" transition with guard amount > 0
    await page.getByTestId("wf-add-transition-btn").click();
    await expect(page.getByTestId("workflow-transition-dialog")).toBeVisible();
    await page.getByTestId("wf-tr-name-input").fill("submit");
    await page.getByTestId("wf-tr-label-input").fill("Submit");
    await page.getByTestId("wf-tr-guard-input").fill("amount > 0");
    await page.getByTestId("wf-tr-save-btn").click();
    await expect(page.getByTestId("wf-transition-row-submit")).toBeVisible();

    // Add "approve" transition (submitted -> approved) with confirmation
    await page.getByTestId("wf-add-transition-btn").click();
    await expect(page.getByTestId("workflow-transition-dialog")).toBeVisible();
    await page.getByTestId("wf-tr-name-input").fill("approve");
    await page.getByTestId("wf-tr-label-input").fill("Approve");
    await page.getByTestId("wf-tr-from-draft").uncheck();
    await page.getByTestId("wf-tr-from-submitted").check();
    await page.getByTestId("wf-tr-to-select").selectOption("approved");
    await page.getByTestId("wf-tr-confirm-title-input").fill("Confirm Approval");
    await page.getByTestId("wf-tr-confirm-msg-input").fill("Lock this expense claim?");
    await page.getByTestId("wf-tr-save-btn").click();
    await expect(page.getByTestId("wf-transition-row-approve")).toBeVisible();

    // Save workflow
    await page.getByTestId("save-workflow-btn").click();
    await expect(page.getByText(/Workflow saved/)).toBeVisible();
  });

  test("M40: Runtime creates record with pre-filled locked initial state, guard blocks/allows transition, and confirm dialog works", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);

    // Status field is statusbar-only on forms by default (M51)
    await expect(page.getByTestId("widget-status")).toHaveCount(0);

    await page.getByTestId("widget-title").fill(`Travel ${Date.now()}`);
    await page.getByTestId("widget-amount").fill("0");
    await page.getByTestId("save-record-btn").click();

    await expect(page.getByTestId("workflow-status-bar")).toBeVisible();
    await expect(page.getByTestId("workflow-state-pill-draft")).toHaveAttribute(
      "aria-current",
      "step",
    );
    // Guard amount > 0 hides/blocks "Submit" when amount is 0
    await expect(page.getByTestId("workflow-transition-submit")).toHaveCount(0);

    // Update amount to 150 and save
    await page.getByTestId("widget-amount").fill("150");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();

    // Now "Submit" transition is available
    await expect(page.getByTestId("workflow-transition-submit")).toBeVisible();
    await page.getByTestId("workflow-transition-submit").click();
    await expect(page.getByTestId("workflow-state-pill-submitted")).toHaveAttribute(
      "aria-current",
      "step",
    );
  });

  test("M41: Transition to locked state shows read-only banner, disables Save/Delete, and logs history", async ({
    page,
  }) => {
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);

    // Open the submitted record
    await page.locator("tbody tr").first().click();
    await expect(page.getByTestId("workflow-status-bar")).toBeVisible();

    // Click Approve -> opens confirmation dialog
    await page.getByTestId("workflow-transition-approve").click();
    await expect(page.getByTestId("workflow-confirm-dialog")).toBeVisible();
    await page.getByTestId("workflow-confirm-submit-btn").click();

    // Now in "approved" locked state
    await expect(page.getByTestId("workflow-locked-banner")).toBeVisible();
    await expect(page.getByTestId("workflow-locked-badge")).toBeVisible();
    await expect(page.getByTestId("save-record-btn")).toHaveCount(0);
    await expect(page.getByTestId("delete-record-btn")).toHaveCount(0);

    // Check history entry was logged for transition
    await ensureChatterOpen(page);
    await expect(page.getByTestId("record-history-list")).toBeVisible();
    await expect(page.getByTestId("history-diff-status").first()).toContainText("Approved");
  });

  test("M42: English LTR and Arabic RTL axe-core WCAG AA audit on Builder Workflow Card and Record Form with WorkflowStatusBar & locked banner", async ({
    page,
  }) => {
    await loginAsAdmin(page);

    // 1. English LTR: Builder Workflow Card
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    await expect(page.getByTestId("model-workflow-card")).toBeVisible();
    const builderLtrAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(builderLtrAxe.violations).toEqual([]);

    // 2. English LTR: Record Form with locked WorkflowStatusBar & banner
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await page.locator("tbody tr").first().click();
    await expect(page.getByTestId("workflow-locked-banner")).toBeVisible();
    const formLtrAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(formLtrAxe.violations).toEqual([]);

    // 3. Switch to Arabic RTL and audit Record Form
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("workflow-locked-banner")).toBeVisible();
    const formRtlAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(formRtlAxe.violations).toEqual([]);

    // 4. Arabic RTL: Builder Workflow Card
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    await expect(page.getByTestId("model-workflow-card")).toBeVisible();
    const builderRtlAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(builderRtlAxe.violations).toEqual([]);
  });
});
