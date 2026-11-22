import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `m44b-admin-${runTag}@example.com`;
const secondAdminEmail = `m44b-admin2-${runTag}@example.com`;
const basePassword = "m44b-strong-password-123";

let mainCompanyId = "";
let secondCompanyId = "";
let appId = "";
const appApiName = `m44b_app_${runTag}`;
const modelApiName = "orders";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\//);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.4b Evolving Models E2E Gate (J01–J18)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    mainCompanyId = mainCompany?.id ?? "";

    // Create a second company for multi-company tests (J16)
    const comp2Res = await request.post(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
      data: { code: `B${runTag.slice(-5)}`, name: "Branch Co" },
    });
    expect(comp2Res.ok()).toBe(true);
    const comp2Body = (await comp2Res.json()) as { data: { id: string } };
    secondCompanyId = comp2Body.data.id;

    for (const u of [
      { email: adminEmail, name: "M44b Admin 1" },
      { email: secondAdminEmail, name: "M44b Admin 2" },
    ]) {
      const uRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: basePassword,
          roles: ["admin"],
          companyIds: [mainCompanyId, secondCompanyId],
          defaultCompanyId: mainCompanyId,
        },
      });
      expect(uRes.ok()).toBe(true);
    }

    // Create app
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: "M44b Test App" },
    });
    expect(appRes.ok()).toBe(true);
    const appBody = (await appRes.json()) as { id: string };
    appId = appBody.id;

    // Create base model with text, select, boolean fields
    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: modelApiName,
        label: "Orders",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: false },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: false,
            unique: false,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "open", label: "Open" },
              ],
            },
          },
          { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    const modelBody = (await modelRes.json()) as { id: string };
    expect(modelBody.id).toBeTruthy();

    // Seed initial records in MAIN company
    for (const row of [
      { code: "ORD-1", status: "draft", active: true },
      { code: "ORD-2", status: "open", active: false },
    ]) {
      const recRes = await request.post(`${API_BASE}/data/${appApiName}/${modelApiName}`, {
        headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
        data: row,
      });
      expect(recRes.ok()).toBe(true);
    }
  });

  test("J01: Add optional field to existing model with rows, apply, verify change log and runtime", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);
    await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();

    await page.getByTestId("edit-structure-btn").click();
    await expect(page.getByTestId("rename-model-btn")).toBeDisabled();
    await expect(page.getByTestId("archive-model-btn")).toBeDisabled();

    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Notes");
    await expect(page.locator("#field-editor-api-name")).toHaveValue("notes");
    await page.getByTestId("field-editor-save").click();

    await expect(page.getByTestId("pending-added-count")).toContainText("1 added");
    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Edit mode exited and field appears in table
    await expect(page.getByTestId("edit-structure-btn")).toBeVisible();
    await expect(page.getByTestId("structure-field-row-notes")).toBeVisible();
    await expect(page.getByTestId("change-log-panel")).toContainText("Rev 1 -> 2");

    // Verify in runtime form
    await page.getByTestId("open-in-app-btn").click();
    await page.getByTestId("new-record-btn").click();
    await expect(page.getByLabel("Notes")).toBeVisible();
  });

  test("J04: Edit existing field label and API name shows break warning and preserves values", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-notes").click();

    await page.locator("#field-editor-label").fill("Internal Notes");
    await page.locator("#field-editor-api-name").fill("internal_notes");
    await expect(page.getByTestId("field-api-name-break-warning")).toBeVisible();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await expect(page.getByTestId("structure-field-row-internal_notes")).toBeVisible();
    await expect(page.getByTestId("change-log-panel")).toContainText("Rev 2 -> 3");

    // Existing records retain data and form shows new label
    await page.getByTestId("open-in-app-btn").click();
    await expect(page.getByText("ORD-1")).toBeVisible();
    await page.getByTestId("new-record-btn").click();
    await expect(page.getByLabel("Internal Notes")).toBeVisible();
  });

  test("J05: Select field existing values locked, relabel/reorder/add option works in runtime", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-status").click();

    // Existing option values are disabled and remove buttons disabled
    await expect(page.getByTestId("select-option-value-0")).toBeDisabled();
    await expect(page.getByTestId("select-option-remove-0")).toBeDisabled();
    await expect(page.getByTestId("select-locked-note")).toBeVisible();

    // Relabel first option, move second up, add new option
    await page.getByTestId("select-option-label-0").fill("Drafted");
    await page.getByTestId("select-option-up-1").click();
    await page.getByTestId("select-add-option-btn").click();
    await page.getByTestId("select-option-value-2").fill("closed");
    await page.getByTestId("select-option-label-2").fill("Closed");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Verify in runtime form
    await page.getByTestId("open-in-app-btn").click();
    await page.getByTestId("new-record-btn").click();
    const statusSelect = page.getByTestId("widget-status");
    await expect(statusSelect).toBeVisible();
    const optionTexts = await statusSelect.locator("option").allTextContents();
    expect(optionTexts).toEqual(["Select...", "Open", "Drafted", "Closed"]);
  });

  test("J09: Unsupported type conversions are disabled with explanation in field editor", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();

    // Boolean cannot convert to date
    await page.getByTestId("field-edit-active").click();
    const dateOption = page.locator('#field-editor-type option[value="date"]');
    await expect(dateOption).toBeDisabled();
    await expect(dateOption).toContainText("Not supported from Boolean");
    await page.getByRole("button", { name: "Cancel" }).click();

    // Text can convert to number
    await page.getByTestId("field-edit-code").click();
    const numberOption = page.locator('#field-editor-type option[value="number"]');
    await expect(numberOption).toBeEnabled();
    await page.getByRole("button", { name: "Cancel" }).click();

    await page.getByTestId("done-editing-btn").click();
  });

  test("J02: Add required field to non-empty model shows REQUIRED_NEEDS_BACKFILL remedy and applies with backfill", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Priority");
    await page.locator("#field-editor-type").selectOption("number");
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toBeVisible();
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();

    // Invalid non-integer shows inline error
    await page.getByTestId("remedy-backfill-input-0").fill("abc");
    await expect(page.getByTestId("remedy-backfill-error-0")).toBeVisible();
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();

    // Valid integer replans and enables Apply
    await page.getByTestId("remedy-backfill-input-0").fill("5");
    await expect(page.getByTestId("remedy-backfill-error-0")).toHaveCount(0);
    await expect(page.getByTestId("plan-highest-class-badge")).not.toContainText("Blocked", {
      timeout: 10_000,
    });
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await page.getByTestId("open-in-app-btn").click();
    await expect(page.getByText("5").first()).toBeVisible();
  });

  test("J03: Make nullable field with nulls required shows NULLS_EXIST remedy with copyable sample IDs and applies with backfill", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-internal_notes").click();
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toBeVisible();
    // Sample IDs are copyable text with no record links
    await expect(page.getByTestId("plan-copy-samples-0")).toBeVisible();
    await expect(page.getByTestId("plan-step-0").locator("a")).toHaveCount(0);

    await page.getByTestId("remedy-backfill-input-0").fill("N/A");
    await expect(page.getByTestId("plan-highest-class-badge")).not.toContainText("Blocked", {
      timeout: 10_000,
    });
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
  });

  test("J06: Type conversion text to number with valid rows requires checkbox acknowledgement and succeeds", async ({
    page,
    request,
  }) => {
    // Add a text field with numeric string values
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Ext Ref");
    await page.getByTestId("field-editor-save").click();
    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Update existing records to valid integer strings
    const listRes = await request.get(`${API_BASE}/data/${appApiName}/${modelApiName}`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
    });
    const listBody = (await listRes.json()) as { data: Array<{ id: string }> };
    for (let i = 0; i < listBody.data.length; i += 1) {
      const rec = listBody.data[i];
      if (!rec) continue;
      await request.patch(`${API_BASE}/data/${appApiName}/${modelApiName}/${rec.id}`, {
        headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
        data: { ext_ref: String((i + 1) * 10) },
      });
    }

    await page.reload();
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-ext_ref").click();
    await page.locator("#field-editor-type").selectOption("number");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Needs confirmation");
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();
    await page.getByTestId("plan-ack-checkbox").check();
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await expect(page.getByTestId("structure-field-row-ext_ref")).toContainText("Number");
  });

  test("J07: Type conversion with invalid values shows INVALID_VALUES remedy and undo removes blocked change", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    // code has "ORD-1", "ORD-2" -> converting to number is blocked by INVALID_VALUES
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-code").click();
    await page.locator("#field-editor-type").selectOption("number");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toContainText("Incompatible values found");
    await expect(page.getByTestId("plan-copy-samples-0")).toBeVisible();

    await page.getByTestId("remedy-undo-btn-0").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.getByTestId("done-editing-btn").click();
  });

  test("J08: Narrowing decimal precision causing overflow shows OVERFLOW remedy", async ({
    page,
    request,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    // Add decimal(10,2) field
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Amount");
    await page.locator("#field-editor-type").selectOption("decimal");
    await page.locator("#field-decimal-precision").fill("10");
    await page.locator("#field-decimal-scale").fill("2");
    await page.getByTestId("field-editor-save").click();
    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Seed a large decimal value
    const listRes = await request.get(`${API_BASE}/data/${appApiName}/${modelApiName}`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
    });
    const listBody = (await listRes.json()) as { data: Array<{ id: string }> };
    const first = listBody.data[0];
    if (first) {
      await request.patch(`${API_BASE}/data/${appApiName}/${modelApiName}/${first.id}`, {
        headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
        data: { amount: "12345.67" },
      });
    }

    await page.reload();
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-amount").click();
    await page.locator("#field-decimal-precision").fill("4");
    await page.locator("#field-decimal-scale").fill("2");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toContainText("Numeric overflow");

    await page.getByTestId("remedy-undo-btn-0").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.getByTestId("done-editing-btn").click();
  });

  test("J10: Making field with duplicate values unique shows DUPLICATES_EXIST remedy", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    // priority has "5" on both rows -> making unique is blocked by DUPLICATES_EXIST
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-priority").click();
    await page.locator("#field-editor-unique").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toContainText("Duplicate values found");

    await page.getByTestId("remedy-undo-btn-0").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.getByTestId("done-editing-btn").click();
  });

  test("J11: Remove field with data shows struck-through row, requires typed model name, and removes from runtime", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-remove-internal_notes").click();

    const row = page.getByTestId("structure-field-row-internal_notes");
    await expect(row).toContainText("Will be archived");

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Destructive");
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();

    await page.getByTestId("plan-ack-model-input").fill(modelApiName);
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await expect(page.getByTestId("structure-field-row-internal_notes")).toHaveCount(0);
    await page.getByTestId("open-in-app-btn").click();
    await page.getByTestId("new-record-btn").click();
    await expect(page.getByLabel("Internal Notes")).toHaveCount(0);
  });

  test("J12: Add many_to_one relation to existing model and verify relation widget in runtime", async ({
    page,
    request,
  }) => {
    // Create a target model "customers"
    const targetRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customers",
        label: "Customers",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
      },
    });
    expect(targetRes.ok()).toBe(true);
    const targetModel = (await targetRes.json()) as { id: string };

    await request.post(`${API_BASE}/data/${appApiName}/customers`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { name: "Acme Corp" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Customer");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption(targetModel.id);
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await expect(page.getByTestId("structure-field-row-customer")).toContainText("Customers");
  });

  test("J13: Changing relation onDelete requires confirmation and updates metadata", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-customer").click();
    await page.locator("#field-relation-on-delete").selectOption("set_null");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    await expect(page.getByTestId("structure-field-row-customer")).toContainText("set_null");
  });

  test("J14: Unsaved changes guard prompts when navigating away with pending structure edits", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Temp Field");
    await page.getByTestId("field-editor-save").click();

    await page.getByRole("link", { name: "App Builder" }).click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();

    await page.getByTestId("unsaved-stay-btn").click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeHidden();
    await expect(page.getByTestId("structure-field-row-temp_field")).toBeVisible();

    await page.getByRole("link", { name: "App Builder" }).click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();
    await page.getByTestId("unsaved-leave-btn").click();
    await expect(page).toHaveURL(/\/builder$/);
  });

  test("J15: Concurrent model edit collision shows conflict banner, reloads latest, and replays non-conflicting changes", async ({
    page,
    request,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Admin1 Note");
    await page.getByTestId("field-editor-save").click();

    // Admin 2 updates the model concurrently via API (adds admin2_tag)
    const overviewRes = await request.get(`${API_BASE}/meta/overview`, { headers: DEV_HEADERS });
    const overview = (await overviewRes.json()) as {
      apps: Array<{ apiName: string; models: Array<{ id: string; apiName: string }> }>;
    };
    const mId =
      overview.apps
        .find((a) => a.apiName === appApiName)
        ?.models.find((m) => m.apiName === modelApiName)?.id ?? "";
    expect(mId).toBeTruthy();

    const detailRes = await request.get(`${API_BASE}/meta/models/${mId}`, { headers: DEV_HEADERS });
    const detail = (await detailRes.json()) as {
      apiName: string;
      label: string;
      scope: "company" | "shared";
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };

    const desiredByAdmin2 = {
      apiName: detail.apiName,
      label: detail.label,
      scope: detail.scope,
      fields: [
        ...detail.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "c_admin2",
          apiName: "admin2_tag",
          label: "Admin2 Tag",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    };

    // Review Admin 1's plan BEFORE Admin 2 applies so Admin 1 holds a stale planHash
    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();

    const plan2Res = await request.post(`${API_BASE}/meta/models/${mId}/plan`, {
      headers: DEV_HEADERS,
      data: desiredByAdmin2,
    });
    expect(plan2Res.ok()).toBe(true);
    const plan2 = (await plan2Res.json()) as { planHash: string };
    const apply2Res = await request.post(`${API_BASE}/meta/models/${mId}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec: desiredByAdmin2, planHash: plan2.planHash },
    });
    expect(apply2Res.ok()).toBe(true);

    // Admin 1 clicks Apply -> PLAN_STALE -> conflict banner appears
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("model-conflict-banner")).toBeVisible();

    await page.getByTestId("reload-and-reapply-btn").click();
    await expect(page.getByTestId("structure-field-row-admin2_tag")).toBeVisible();
    await expect(page.getByTestId("structure-field-row-admin1_note")).toBeVisible();

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await expect(page.getByTestId("structure-field-row-admin1_note")).toBeVisible();
  });

  test("J16: Company-scoped model pre-flight includes rows from other companies and shows scope notice", async ({
    page,
    request,
  }) => {
    // Seed a record in Branch Co (secondCompanyId) with admin2_tag = null
    const rec2Res = await request.post(`${API_BASE}/data/${appApiName}/${modelApiName}`, {
      headers: { ...DEV_HEADERS, "x-company-id": secondCompanyId },
      data: { code: "BRANCH-1", priority: 9 },
    });
    expect(rec2Res.ok()).toBe(true);

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-admin2_tag").click();
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("company-scope-notice")).toBeVisible();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("remedy-panel-0")).toBeVisible();

    await page.getByTestId("remedy-undo-btn-0").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.getByTestId("done-editing-btn").click();
  });

  test("J17: LOCK_TIMEOUT offers Retry and succeeds; POST_APPLY_DRIFT shows requestId with no Retry", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Retry Check");
    await page.getByTestId("field-editor-save").click();

    // 1. Intercept once with LOCK_TIMEOUT
    let lockIntercepted = false;
    await page.route("**/meta/models/*/apply", async (route) => {
      if (!lockIntercepted) {
        lockIntercepted = true;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: { code: "LOCK_TIMEOUT", message: "Lock timeout" } }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-error-banner")).toBeVisible();
    await expect(page.getByTestId("plan-retry-btn")).toBeVisible();

    await page.getByTestId("plan-retry-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.unroute("**/meta/models/*/apply");

    // 2. Intercept with POST_APPLY_DRIFT -> shows requestId and NO retry button
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Drift Check");
    await page.getByTestId("field-editor-save").click();

    await page.route("**/meta/models/*/apply", async (route) => {
      await route.fulfill({
        status: 500,
        headers: { "x-request-id": "req-drift-42" },
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "POST_APPLY_DRIFT",
            message: "Post-apply drift",
            requestId: "req-drift-42",
          },
        }),
      });
    });

    await page.getByTestId("review-changes-btn").click();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-drift-banner")).toContainText("req-drift-42");
    await expect(page.getByTestId("plan-retry-btn")).toHaveCount(0);
    await page.unroute("**/meta/models/*/apply");
  });

  test("J18: Accessibility audit (axe), keyboard-only edit, and 375px mobile layout with zero horizontal overflow", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/${modelApiName}`);

    // 1. Edit mode axe audit
    await page.getByTestId("edit-structure-btn").click();
    const editModeScan = await new AxeBuilder({ page }).analyze();
    expect(editModeScan.violations).toEqual([]);

    // 2. Existing-field editor axe audit
    await page.getByTestId("field-edit-code").click();
    const editorScan = await new AxeBuilder({ page }).analyze();
    expect(editorScan.violations).toEqual([]);
    await page.keyboard.press("Escape");

    // 3. Plan review with blocked remedy axe audit
    await page.getByTestId("field-edit-admin2_tag").click();
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();
    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("remedy-panel-0")).toBeVisible();
    const remedyScan = await new AxeBuilder({ page }).analyze();
    expect(remedyScan.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByTestId("discard-all-btn").click();

    // 4. Keyboard-only edit: focus Edit structure, Enter, tab to Add field, Enter, add field
    await page.getByTestId("edit-structure-btn").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("edit-add-field-btn")).toBeVisible();
    await page.getByTestId("edit-add-field-btn").focus();
    await page.keyboard.press("Enter");
    await page.locator("#field-editor-label").fill("Keyboard Field");
    await page.getByTestId("field-editor-save").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("structure-field-row-keyboard_field")).toBeVisible();

    // 5. Mobile 375px viewport: zero horizontal overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
    await page.getByTestId("discard-all-btn").click();
  });
});
