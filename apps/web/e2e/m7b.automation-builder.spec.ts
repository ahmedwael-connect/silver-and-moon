import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m7b-admin-${runTag}@example.com`;
const viewerEmail = `m7b-viewer-${runTag}@example.com`;
const password = "m7b-strong-password-123";
const appApi = `m7b_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "order";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let actionScriptId = "";
let createdWizardId = "";
let createdRecordId = "";

async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M7b Automation Builder E2E Gate (M25-M30)", () => {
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
        displayName: "M7b Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(adminRes.ok()).toBe(true);

    const viewerRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: viewerEmail,
        displayName: "M7b Viewer",
        password,
        roles: [],
        companyIds: [mainCompanyId],
      },
    });
    expect(viewerRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M7b E2E App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApi,
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "qty", label: "Quantity", type: "number", required: true },
          {
            apiName: "unit_price",
            label: "Unit Price",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 12, scale: 2 },
          },
          { apiName: "status", label: "Status", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "approve_order",
        label: "Approve Order Script",
        trigger: "action",
        enabled: true,
        sourceTs: [
          "if (ctx.record && ctx.record.id) {",
          `  db.update("${appApi}", "${modelApi}", ctx.record.id, { status: "approved" });`,
          "}",
          'ui.toast("Order approved via builder action", "success");',
          "ui.refresh();",
          "return { approved: true };",
        ].join("\n"),
      },
    });
    expect(scriptRes.ok()).toBe(true);
    actionScriptId = ((await scriptRes.json()) as { id: string }).id;
  });

  test("M25: Model Detail creates, edits, toggles, and deletes a computed rule with ExpressionInput and verifies runtime calculation", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();

    await expect(page.getByTestId("model-rules-card")).toBeVisible();
    await page.getByTestId("new-rule-btn").click();

    const dialog = page.getByTestId("rule-editor-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("rule-label-input").fill("Compute Total");
    await dialog.getByTestId("rule-name-input").fill("compute_total");
    await dialog.getByTestId("rule-kind-select").selectOption("computed");
    await dialog.getByTestId("rule-target-field-select").selectOption("total");

    // Live syntax validation: invalid first, then valid via field chips
    await dialog.getByTestId("rule-expression-input").fill("qty * (");
    await expect(dialog.getByTestId("rule-expression-input-invalid")).toBeVisible();

    await dialog.getByTestId("rule-expression-input").fill("");
    await dialog.getByRole("button", { name: "qty", exact: true }).first().click();
    await dialog.getByTestId("rule-expression-input").pressSequentially(" * ");
    await dialog.getByRole("button", { name: "unit_price", exact: true }).first().click();
    await expect(dialog.getByTestId("rule-expression-input-valid")).toBeVisible();

    await dialog.getByTestId("rule-save-btn").click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("rule-row-compute_total")).toBeVisible();

    // Verify runtime calculation on record creation
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await page.getByLabel("Code").fill("ORD-100");
    await page.getByLabel("Quantity").fill("3");
    await page.getByLabel("Unit Price").fill("12.50");
    await page.getByTestId("save-record-btn").click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/${modelApi}/[0-9a-f-]+`));
    createdRecordId = page.url().split("/").pop() ?? "";
    expect(createdRecordId).not.toBe("");
    await expect(page.getByLabel("Total")).toHaveValue("37.50");

    // Return to Model Detail: edit, toggle, and delete rule
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    await page.getByTestId("edit-rule-compute_total").click();
    const editDialog = page.getByTestId("rule-editor-dialog");
    await editDialog.getByTestId("rule-expression-input").fill("qty * unit_price + 1");
    await editDialog.getByTestId("rule-save-btn").click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByTestId("rule-row-compute_total")).toContainText("qty * unit_price + 1");

    await page.getByTestId("toggle-rule-compute_total").click();
    await expect(page.getByTestId("toggle-rule-compute_total")).toHaveText("Disabled");

    await page.getByTestId("delete-rule-compute_total").click();
    await page.getByTestId("confirm-delete-rule-btn").click();
    await expect(page.getByTestId("rule-row-compute_total")).toHaveCount(0);
  });

  test("M26: Model Detail creates, edits, toggles, and deletes a custom action and verifies runtime execution", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();

    await expect(page.getByTestId("model-actions-card")).toBeVisible();
    await page.getByTestId("new-action-btn").click();

    const dialog = page.getByTestId("action-editor-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("action-label-input").fill("Approve Order");
    await dialog.getByTestId("action-name-input").fill("approve_btn");
    await dialog.getByTestId("action-script-select").selectOption(actionScriptId);
    await dialog.getByTestId("action-placement-select").selectOption("form");
    await dialog.getByTestId("action-save-btn").click();
    await expect(dialog).toBeHidden();

    const actionRow = page.getByTestId("action-row-approve_btn");
    await expect(actionRow).toBeVisible();
    await expect(actionRow.getByRole("link", { name: "Open script" })).toHaveAttribute(
      "href",
      `/builder/scripts/${actionScriptId}`,
    );

    // Execute action on the runtime record form
    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${createdRecordId}`);
    await page.getByRole("button", { name: "Approve Order" }).click();
    await expect(page.getByText("Order approved via builder action")).toBeVisible();
    await expect(page.getByLabel("Status")).toHaveValue("approved");

    // Edit, toggle, and delete action
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    await page.getByTestId("edit-action-approve_btn").click();
    const editDialog = page.getByTestId("action-editor-dialog");
    await editDialog.getByTestId("action-label-input").fill("Approve Now");
    await editDialog.getByTestId("action-save-btn").click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByTestId("action-row-approve_btn")).toContainText("Approve Now");

    await page.getByTestId("toggle-action-approve_btn").click();
    await expect(page.getByTestId("toggle-action-approve_btn")).toHaveText("Disabled");

    await page.getByTestId("delete-action-approve_btn").click();
    await page.getByTestId("confirm-delete-action-btn").click();
    await expect(page.getByTestId("action-row-approve_btn")).toHaveCount(0);
  });

  test("M27: Wizards Builder creates wizard, adds & reorders transient fields, saves, and opens Live Modal Preview", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto("/builder");
    await page.getByRole("link", { name: "Wizards", exact: true }).click();
    await expect(page).toHaveURL(/\/builder\/wizards$/);

    await page.getByTestId("new-wizard-btn").click();
    const createDialog = page.getByTestId("create-wizard-dialog");
    await createDialog.getByTestId("create-wizard-app-select").selectOption(appId);
    await createDialog.getByTestId("create-wizard-title-input").fill("Quick Approve");
    await createDialog.getByTestId("create-wizard-name-input").fill("quick_approve");
    await createDialog.getByTestId("create-wizard-script-select").selectOption(actionScriptId);
    await createDialog.getByTestId("create-wizard-save-btn").click();

    await expect(page).toHaveURL(/\/builder\/wizards\/[a-z0-9]+/i);
    createdWizardId = page.url().split("/").pop() ?? "";
    expect(createdWizardId).not.toBe("");

    // Add two transient fields via FieldEditorDialog
    await page.getByTestId("add-wizard-field-btn").click();
    const fieldDialog1 = page.getByRole("dialog");
    await fieldDialog1.getByLabel("Label").fill("Note");
    await fieldDialog1.getByLabel("API name").fill("note");
    await fieldDialog1.getByLabel("Required").check();
    await fieldDialog1.getByRole("button", { name: "Save field" }).click();
    await expect(page.getByTestId("wizard-field-row-note")).toBeVisible();

    await page.getByTestId("add-wizard-field-btn").click();
    const fieldDialog2 = page.getByRole("dialog");
    await fieldDialog2.getByLabel("Label").fill("Amount");
    await fieldDialog2.getByLabel("API name").fill("amount");
    await fieldDialog2.getByLabel("Type").selectOption("decimal");
    await fieldDialog2.getByRole("button", { name: "Save field" }).click();
    await expect(page.getByTestId("wizard-field-row-amount")).toBeVisible();

    // Reorder: move Amount up to row 0
    await page.getByTestId("move-up-wizard-field-amount").click();
    const firstRow = page.locator('[data-testid="wizard-fields-card"] tbody tr').first();
    await expect(firstRow).toHaveAttribute("data-testid", "wizard-field-row-amount");

    await page.getByTestId("save-wizard-btn").click();
    await expect(page.getByText("v2", { exact: true })).toBeVisible();

    // Open Live Modal Preview and verify validation + non-submitting toast
    await page.getByTestId("preview-wizard-btn").click();
    const previewModal = page.getByTestId("wizard-preview-modal");
    await expect(previewModal).toBeVisible();
    await expect(previewModal.getByText("Live preview")).toBeVisible();

    await previewModal.getByTestId("wizard-preview-submit-btn").click();
    await expect(previewModal.getByRole("alert")).toBeVisible();

    await previewModal.getByLabel("Note").fill("Approved by finance");
    await previewModal.getByTestId("wizard-preview-submit-btn").click();
    await expect(page.getByText("Preview validated locally (no script executed).")).toBeVisible();
  });

  test("M28: Non-admin user receives 403 on /builder/wizards", async ({ page }) => {
    await loginAs(page, viewerEmail);
    await page.goto("/builder/wizards");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
  });

  test("M29: English (LTR) WCAG AA accessibility audit on Model Detail & Wizard Editor + Preview", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();
    await expect(page.getByTestId("model-rules-card")).toBeVisible();

    const modelResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(modelResults.violations).toEqual([]);

    await page.goto(`/builder/wizards/${createdWizardId}`);
    await expect(page.getByTestId("wizard-fields-card")).toBeVisible();

    const wizardResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(wizardResults.violations).toEqual([]);
  });

  test("M30: Arabic (RTL) WCAG AA accessibility audit on Model Detail & Wizard Editor with dir=ltr ExpressionInput", async ({
    page,
  }) => {
    await loginAs(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/${modelApi}`);
    await page.getByTestId("model-workbench-tab-automation").click();

    await page.getByTestId("language-switcher").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("new-rule-btn").click();
    await expect(page.getByTestId("rule-expression-input")).toHaveAttribute("dir", "ltr");

    const rtlModelResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(rtlModelResults.violations).toEqual([]);

    await page.keyboard.press("Escape");
    await page.goto(`/builder/wizards/${createdWizardId}`);
    await expect(page.getByTestId("wizard-fields-card")).toBeVisible();

    const rtlWizardResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    expect(rtlWizardResults.violations).toEqual([]);
  });
});
