import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let runTag = "";
let adminEmail = "";
const adminPassword = "m15-e2e-password-123";
let appApiName = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M15 Bulk List Actions & Saved Views E2E (L16–L21)", () => {
  let companyId = "";
  let appId = "";
  let orderModelId = "";
  let statusFieldId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m15-e2e-${runTag}@example.com`;
    appApiName = `m15_e2e_${runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 12)}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company not found");
    companyId = mainCompany.id;

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M15 E2E Admin",
        password: adminPassword,
        roles: ["admin", "user"],
      },
    });
    expect(userRes.status()).toBe(201);
    const userId = ((await userRes.json()) as { data: { id: string } }).data.id;

    const memberRes = await request.put(`${API_BASE}/admin/users/${userId}/companies`, {
      headers: DEV_HEADERS,
      data: { companyIds: [companyId] },
    });
    expect(memberRes.status()).toBe(200);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: `M15 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Order",
        scope: "company",
        settings: {
          softDelete: true,
          displayField: "title",
          defaultColumns: ["title", "amount", "status"],
        },
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "amount", label: "Amount", type: "number", required: false },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "posted", label: "Posted" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
    const modelBody = (await modelRes.json()) as {
      id: string;
      revision: number;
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
    orderModelId = modelBody.id;
    const statusField = modelBody.fields.find((f) => f.apiName === "status");
    if (!statusField) throw new Error("status field missing");
    statusFieldId = statusField.id;

    const settingsRes = await request.put(`${API_BASE}/meta/models/${orderModelId}/settings`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: modelBody.revision,
        softDelete: true,
      },
    });
    expect(settingsRes.status()).toBe(200);

    // Workflow locking "posted"
    const wfRes = await request.put(`${API_BASE}/meta/models/${orderModelId}/workflow`, {
      headers: DEV_HEADERS,
      data: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["posted"],
        enabled: true,
        transitions: [
          {
            name: "post",
            label: "Post",
            fromStates: ["draft"],
            toState: "posted",
            variant: "default",
            allowedRoles: ["admin"],
          },
        ],
      },
    });
    expect(wfRes.status()).toBe(200);

    // Custom action: bump_amount
    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "bump_amount_e2e",
        label: "Bump Amount",
        trigger: "action",
        sourceTs: `
          const nextAmount = Number(ctx.record?.amount ?? 0) + 10;
          if (ctx.record?.id) {
            db.update("${appApiName}", "order", ctx.record.id, { amount: nextAmount });
          }
          return { bumped: nextAmount };
        `,
      },
    });
    expect(scriptRes.status()).toBe(201);
    const scriptId = ((await scriptRes.json()) as { id: string }).id;

    const actionRes = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        scriptId,
        name: "bump_amount",
        label: "Bump Amount",
        placement: "both",
        variant: "secondary",
        requiredPermission: "update",
      },
    });
    expect(actionRes.status()).toBe(201);
  });

  async function seedRecord(
    request: Parameters<typeof test>[2] extends never
      ? never
      : import("@playwright/test").APIRequestContext,
    title: string,
    amount: number,
  ): Promise<string> {
    const res = await request.post(`${API_BASE}/data/${appApiName}/order`, {
      headers: { ...DEV_HEADERS, "x-company-id": companyId },
      data: { title, amount },
    });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { data: { id: string } }).data.id;
  }

  test("L16: Multi-row selection & Bulk Edit E2E updates multiple records atomically", async ({
    page,
    request,
  }) => {
    const id1 = await seedRecord(request, "L16 Order A", 10);
    const id2 = await seedRecord(request, "L16 Order B", 20);

    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);

    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await page.getByTestId(`bulk-select-row-${id2}`).check();
    await expect(page.getByTestId("bulk-selected-count")).toContainText("2");

    await page.getByTestId("bulk-edit-btn").click();
    await page.getByTestId("bulk-edit-field-select").selectOption("title");
    await page.getByTestId("bulk-edit-value-input").fill("L16 Updated Batch");
    await page.getByTestId("bulk-edit-submit-btn").click();

    await expect(page.getByTestId("bulk-action-bar")).toHaveCount(0);
    await expect(page.locator(`[data-record-id="${id1}"]`)).toContainText("L16 Updated Batch");
    await expect(page.locator(`[data-record-id="${id2}"]`)).toContainText("L16 Updated Batch");
  });

  test("L17: Atomic rollback UX E2E: selecting a locked/invalid record rolls back the batch and shows the failed-record error banner", async ({
    page,
    request,
  }) => {
    const validId = await seedRecord(request, "L17 Valid Stay", 100);
    const lockedId = await seedRecord(request, "L17 Locked", 200);

    const transRes = await request.post(
      `${API_BASE}/data/${appApiName}/order/${lockedId}/transitions/post`,
      {
        headers: { ...DEV_HEADERS, "x-company-id": companyId },
        data: {},
      },
    );
    expect(transRes.status()).toBe(200);

    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);

    await page.getByTestId(`bulk-select-row-${validId}`).check();
    await page.getByTestId(`bulk-select-row-${lockedId}`).check();

    await page.getByTestId("bulk-edit-btn").click();
    await page.getByTestId("bulk-edit-field-select").selectOption("title");
    await page.getByTestId("bulk-edit-value-input").fill("L17 Should Rollback");
    await page.getByTestId("bulk-edit-submit-btn").click();

    await expect(page.getByTestId("bulk-error-banner")).toBeVisible();
    await expect(page.getByTestId("bulk-error-record-id")).toContainText(lockedId);

    // Confirm validId was rolled back
    await page.reload();
    await expect(page.locator(`[data-record-id="${validId}"]`)).toContainText("L17 Valid Stay");
  });

  test("L18: Bulk Archive, Restore, Delete & Custom Action E2E", async ({ page, request }) => {
    const id1 = await seedRecord(request, "L18 Item 1", 30);
    const id2 = await seedRecord(request, "L18 Item 2", 40);

    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);

    // 1. Bulk Custom Action (bump_amount: 30 -> 40, 40 -> 50)
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await page.getByTestId(`bulk-select-row-${id2}`).check();
    await page.getByTestId("bulk-action-btn-bump_amount").click();
    await expect(page.locator(`[data-record-id="${id1}"]`)).toContainText("40");
    await expect(page.locator(`[data-record-id="${id2}"]`)).toContainText("50");

    // 2. Bulk Archive
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await page.getByTestId(`bulk-select-row-${id2}`).check();
    await page.getByTestId("bulk-archive-btn").click();
    await expect(page.locator(`[data-record-id="${id1}"]`)).toHaveCount(0);

    // 3. Switch archived filter to "only" and Bulk Restore
    await page.goto(`/c/MAIN/apps/${appApiName}/order?archived=only`);
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await page.getByTestId(`bulk-select-row-${id2}`).check();
    await page.getByTestId("bulk-restore-btn").click();
    await expect(page.locator(`[data-record-id="${id1}"]`)).toHaveCount(0);

    // 4. Back to active and Bulk Delete
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await page.getByTestId("bulk-delete-btn").click();
    await page.getByTestId("bulk-delete-confirm-btn").click();
    await expect(page.locator(`[data-record-id="${id1}"]`)).toHaveCount(0);
  });

  test("L19: Personal & Admin Shared/Role Saved Views E2E: save, switch, set default, and delete views", async ({
    page,
    request,
  }) => {
    await seedRecord(request, "L19 Alpha", 10);
    await seedRecord(request, "L19 Beta", 20);

    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order?q=Alpha`);

    // Save personal view
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await page.getByTestId("save-view-btn").click();
    await page.getByTestId("save-view-name-input").fill("Only Alpha");
    await page.getByTestId("save-view-submit-btn").click();

    await page.getByTestId("omnibar-dropdown-trigger").click();
    await expect(page.getByTestId("saved-views-bar")).toContainText("Only Alpha");

    // Switch to All records, then back to Only Alpha
    await page.getByTestId("saved-view-all-btn").click();
    await expect(page).not.toHaveURL(/q=Alpha/);

    await page.getByTestId("omnibar-dropdown-trigger").click();
    const alphaPill = page.getByRole("button", { name: /^Only Alpha/ });
    await alphaPill.click();
    await expect(page).toHaveURL(/q=Alpha/);

    // Save a company view and set it as default, then delete Only Alpha
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await page.getByTestId("saved-view-all-btn").click();
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await page.getByTestId("save-view-btn").click();
    await page.getByTestId("save-view-name-input").fill("Company Shared");
    await page.getByTestId("save-view-scope-select").selectOption("company");
    await page.getByTestId("save-view-default-checkbox").check();
    await page.getByTestId("save-view-submit-btn").click();
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await expect(page.getByTestId("saved-views-bar")).toContainText("Company Shared");

    await page.getByRole("button", { name: "Delete view Only Alpha" }).click();
    await expect(page.getByTestId("saved-views-bar")).not.toContainText("Only Alpha");
  });

  test("L20: Default Saved View precedence E2E: bare list route loads personal default over company/role default, while explicit URL params override", async ({
    page,
    request,
  }) => {
    await seedRecord(request, "L20 PersonalTarget", 99);
    await seedRecord(request, "L20 ExplicitTarget", 55);

    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order?q=PersonalTarget`);
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await page.getByTestId("save-view-btn").click();
    await page.getByTestId("save-view-name-input").fill("User Personal Default");
    await page.getByTestId("save-view-default-checkbox").check();
    await page.getByTestId("save-view-submit-btn").click();
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await expect(page.getByTestId("saved-views-bar")).toContainText("User Personal Default");

    // 1. Bare list route loads personal default (q=PersonalTarget)
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);
    await expect(page).toHaveURL(/q=PersonalTarget/);

    // 2. Explicit URL params override default view
    await page.goto(`/c/MAIN/apps/${appApiName}/order?q=ExplicitTarget`);
    await expect(page).toHaveURL(/q=ExplicitTarget/);
    await expect(page.getByTestId("table-scroll-region")).toContainText("L20 ExplicitTarget");
  });

  test("L21: WCAG AA Accessibility & RTL E2E: Bulk Action Bar, Selection Checkboxes, and Saved Views Bar pass @axe-core/playwright in EN LTR and AR RTL", async ({
    page,
    request,
  }) => {
    const id1 = await seedRecord(request, "L21 A11y Row", 15);
    await login(page, adminEmail, adminPassword);

    // EN LTR check
    await page.goto(`/c/MAIN/apps/${appApiName}/order?q=L21`);
    await expect(page.getByTestId(`bulk-select-row-${id1}`)).toBeVisible();
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await expect(page.getByTestId("bulk-action-bar")).toBeVisible();
    await page.getByTestId("omnibar-dropdown-trigger").click();
    await expect(page.getByTestId("saved-views-bar")).toBeVisible();
    await page.keyboard.press("Escape");

    const axeEn = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axeEn.violations).toEqual([]);

    // Switch to AR RTL via localStorage + reload
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await page.getByTestId(`bulk-select-row-${id1}`).check();
    await expect(page.getByTestId("bulk-action-bar")).toBeVisible();

    const axeAr = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axeAr.violations).toEqual([]);
  });
});
