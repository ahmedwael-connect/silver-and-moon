import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m6b-admin-${runTag}@example.com`;
const password = "m6b-strong-password-123";
const appApi = `wiz_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "invoice";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let recordId = "";

test.describe.configure({ mode: "serial" });

test.describe("M6b Wizard Modals & Server field_change E2E (M23–M24)", () => {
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
        displayName: "M6b Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(userRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M6b Wizards App" },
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
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    // 1. Action script + button that opens the wizard
    const openWizScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "open_discount_wizard",
        label: "Open Discount Wizard",
        trigger: "action",
        sourceTs: `
          ui.openWizard("apply_discount", { discount: "10.00" });
          return { opened: true };
        `,
      },
    });
    expect(openWizScriptRes.ok()).toBe(true);
    const openWizScriptId = ((await openWizScriptRes.json()) as { id: string }).id;

    const actionRes = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        scriptId: openWizScriptId,
        name: "discount",
        label: "Apply Discount",
        placement: "form",
        variant: "default",
        requiredPermission: "update",
        position: 1,
      },
    });
    expect(actionRes.ok()).toBe(true);

    // 2. Wizard handler script + wizard definition
    const submitWizScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: null,
        name: "submit_discount_wizard",
        label: "Submit Discount Wizard",
        trigger: "action",
        sourceTs: `
          const inv = db.get(ctx.app, "invoice", ctx.recordId);
          const nextTotal = new Decimal(inv.total || "0").sub(new Decimal(ctx.wizard.discount));
          db.update(ctx.app, "invoice", ctx.recordId, { total: nextTotal.toFixed(2) });
          ui.toast("Discount applied: " + ctx.wizard.reason, "success");
          ui.refresh();
          return { applied: true };
        `,
      },
    });
    expect(submitWizScriptRes.ok()).toBe(true);
    const submitWizScriptId = ((await submitWizScriptRes.json()) as { id: string }).id;

    const wizardRes = await request.post(`${API_BASE}/meta/wizards`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        scriptId: submitWizScriptId,
        name: "apply_discount",
        title: "Apply Discount",
        description: "Subtract a discount from the invoice total.",
        submitLabel: "Apply Now",
        fields: [
          {
            apiName: "discount",
            label: "Discount Amount",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
          {
            apiName: "reason",
            label: "Reason",
            type: "text",
            required: true,
            config: {},
          },
        ],
      },
    });
    expect(wizardRes.ok()).toBe(true);

    // 3. Server field_change script watching qty & unit_price
    const fcScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "recalc_invoice_total",
        label: "Recalculate Total",
        trigger: "field_change",
        watchFields: ["qty", "unit_price"],
        sourceTs: `
          const q = ctx.record.qty || 0;
          const p = ctx.record.unit_price || "0";
          const total = new Decimal(String(q)).mul(new Decimal(String(p))).toFixed(2);
          ui.toast("Total recalculated", "info");
          ui.highlightField("total", "Auto-calculated");
          return { total };
        `,
      },
    });
    expect(fcScriptRes.ok()).toBe(true);

    // 4. Seed initial invoice record
    const recRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "X-Company-Id": mainCompanyId,
      },
      data: {
        code: "INV-2001",
        qty: 2,
        unit_price: "50.00",
        total: "100.00",
      },
    });
    expect(recRes.ok()).toBe(true);
    const recBody = (await recRes.json()) as { data: { id: string } };
    recordId = recBody.data.id;
  });

  test("M23: Action button opens WizardModal, validates fields, submits, and refreshes record with 0 a11y violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await expect(page.getByTestId("action-btn-discount")).toBeVisible();

    await page.getByTestId("action-btn-discount").click();
    await expect(page.getByTestId("wizard-modal")).toBeVisible();
    await expect(page.getByTestId("widget-discount")).toHaveValue("10.00");

    // Accessibility check while wizard modal is open
    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);

    // Submit with missing required reason -> client validation error
    await page.getByTestId("wizard-submit-btn").click();
    await expect(page.getByTestId("wizard-field-error-reason")).toBeVisible();

    // Fill reason and submit
    await page.getByTestId("widget-reason").fill("Loyalty");
    await page.getByTestId("wizard-submit-btn").click();

    await expect(page.getByTestId("wizard-modal")).toHaveCount(0);
    await expect(page.getByText("Discount applied: Loyalty")).toBeVisible();
    await expect(page.getByTestId("widget-total")).toHaveValue("90.00");
  });

  test("M24: Debounced field_change auto-calculates dependent field and applies UI effects with 0 a11y violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await expect(page.getByTestId("widget-qty")).toBeVisible();

    await page.getByTestId("widget-qty").fill("4");

    // Wait for 300ms debounce + server field_change response
    await expect(page.getByTestId("widget-total")).toHaveValue("200.00", { timeout: 10_000 });
    await expect(page.getByText("Total recalculated")).toBeVisible();
    await expect(page.getByTestId("highlight-total")).toHaveText("Auto-calculated");

    const axeResults = await new AxeBuilder({ page }).analyze();
    expect(axeResults.violations).toEqual([]);
  });
});
