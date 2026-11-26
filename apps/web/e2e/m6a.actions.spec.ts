import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m6a-admin-${runTag}@example.com`;
const password = "m6a-strong-password-123";
const appApi = `act_${runTag.replace(/[^a-z0-9]/g, "").slice(-8)}`;
const modelApi = "invoice";

let mainCompanyId = "";
let appId = "";
let modelId = "";
let recordId = "";

test.describe.configure({ mode: "serial" });

test.describe("M6a Custom Action Buttons & UI Effects E2E (M11–M12)", () => {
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
        displayName: "M6a Admin",
        password,
        roles: ["admin"],
        companyIds: [mainCompanyId],
      },
    });
    expect(userRes.ok()).toBe(true);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M6a Actions App" },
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
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
          },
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
        ],
      },
    });
    expect(modelRes.ok()).toBe(true);
    modelId = ((await modelRes.json()) as { id: string }).id;

    // Create action script for form approve button
    const approveScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "approve_invoice_script",
        label: "Approve Invoice",
        trigger: "action",
        sourceTs: `
          if (!ctx.confirmed) {
            ui.confirm("Approve Invoice", "Are you sure you want to approve this invoice?");
            return { needsConfirm: true };
          }
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "approved" });
          ui.toast("Invoice approved successfully", "success");
          ui.highlightField("status", "Status updated to approved");
          ui.refresh();
          return { approved: true };
        `,
      },
    });
    expect(approveScriptRes.ok()).toBe(true);
    const approveScriptId = ((await approveScriptRes.json()) as { id: string }).id;

    const approveActionRes = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        scriptId: approveScriptId,
        name: "approve",
        label: "Approve",
        placement: "form",
        variant: "default",
        requiredPermission: "update",
        visibilityExpr: 'status == "draft"',
        position: 1,
      },
    });
    expect(approveActionRes.ok()).toBe(true);

    // Create list action script that navigates to new record form
    const createViaActionScriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        name: "open_new_invoice_script",
        label: "Open New Invoice",
        trigger: "action",
        sourceTs: `
          ui.toast("Opening new invoice form", "info");
          ui.navigate("/c/MAIN/apps/${appApi}/${modelApi}/new");
          return { navigated: true };
        `,
      },
    });
    expect(createViaActionScriptRes.ok()).toBe(true);
    const listScriptId = ((await createViaActionScriptRes.json()) as { id: string }).id;

    const listActionRes = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId,
        scriptId: listScriptId,
        name: "quick_new",
        label: "Quick New",
        placement: "list",
        variant: "secondary",
        requiredPermission: "create",
        position: 1,
      },
    });
    expect(listActionRes.ok()).toBe(true);

    // Seed one draft invoice record
    const createRecRes = await request.post(`${API_BASE}/data/${appApi}/${modelApi}`, {
      headers: {
        ...DEV_HEADERS,
        "X-Company-Id": mainCompanyId,
      },
      data: { code: "INV-100", status: "draft" },
    });
    expect(createRecRes.ok()).toBe(true);
    recordId = ((await createRecRes.json()) as { data: { id: string } }).data.id;
  });

  test("M11: form action button triggers dynamic confirm, mutates record, shows toast, highlights field, refreshes, and has 0 axe violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}/${recordId}`);
    await expect(page.getByTestId("action-btn-approve")).toBeVisible();

    const a11yBefore = await new AxeBuilder({ page }).analyze();
    expect(a11yBefore.violations).toEqual([]);

    // Click Approve -> dynamic server confirm dialog appears
    await page.getByTestId("action-btn-approve").click();
    await expect(page.getByTestId("action-confirm-dialog")).toBeVisible();
    await expect(page.getByTestId("action-confirm-dialog")).toContainText("Approve Invoice");

    // Confirm -> re-submits with confirmed: true, updates status, refreshes, highlights status, hides approve button
    await page.getByTestId("action-confirm-submit-btn").click();
    await expect(page.getByText("Invoice approved successfully")).toBeVisible();
    await expect(page.getByTestId("highlight-status")).toContainText("Status updated to approved");
    await expect(page.getByTestId("action-btn-approve")).toBeHidden();
    await expect(page.locator("[data-sonner-toast]").first()).toHaveCSS("opacity", "1");

    const a11yAfter = await new AxeBuilder({ page }).analyze();
    expect(a11yAfter.violations).toEqual([]);
  });

  test("M12: list action button executes navigate effect with 0 axe violations", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/c\/MAIN/);

    await page.goto(`/c/MAIN/apps/${appApi}/${modelApi}`);
    await expect(page.getByTestId("action-btn-quick_new")).toBeVisible();

    const a11yList = await new AxeBuilder({ page }).analyze();
    expect(a11yList.violations).toEqual([]);

    await page.getByTestId("action-btn-quick_new").click();
    await page.waitForURL(`**/c/MAIN/apps/${appApi}/${modelApi}/new`);
    await expect(page.getByTestId("save-record-btn")).toBeVisible();
  });
});
