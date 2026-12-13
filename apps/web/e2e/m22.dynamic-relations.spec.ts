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
const password = "m22-e2e-password-123";
let appApi = "";

async function login(page: Page, email: string): Promise<void> {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M22 Dynamic Relations (O2M Record Picker & Domain Filters) — E2E (M121–M124)", () => {
  let appId = "";
  let customerModelId = "";
  let orderModelId = "";
  let taskModelId = "";

  let goldActiveCustomerId = "";
  let silverActiveCustomerId = "";
  let inactiveCustomerId = "";

  let orphanActiveTaskId = "";
  let orphanInactiveTaskId = "";
  let assignedTaskId = "";
  let orderId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m22-admin-${runTag}@example.com`;
    const suffix = runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 10);
    appApi = `m22_${suffix}`;

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M22 Admin",
        password,
        roles: ["admin", "user"],
      },
    });
    expect(adminRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M22 Sales" },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    // Customer model
    const custRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true, unique: false },
          { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
          { apiName: "tier", label: "Tier", type: "text", required: false, unique: false },
        ],
      },
    });
    expect(custRes.status()).toBe(201);
    customerModelId = ((await custRes.json()) as { id: string }).id;

    // Order model with M2O customer (static domain active=true)
    const ordModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: false },
          {
            apiName: "customer",
            label: "Customer",
            type: "many_to_one",
            required: false,
            unique: false,
            config: {
              targetModelId: customerModelId,
              onDelete: "set_null",
              domain: { field: "active", op: "eq", value: true },
            },
          },
        ],
      },
    });
    expect(ordModelRes.status()).toBe(201);
    const ordModelBody = (await ordModelRes.json()) as {
      id: string;
      revision: number;
    };
    orderModelId = ordModelBody.id;

    // Task model with nullable M2O order
    const taskModelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "task",
        label: "Task",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true, unique: false },
          { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
          {
            apiName: "order",
            label: "Order",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: orderModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    expect(taskModelRes.status()).toBe(201);
    const taskModelBody = (await taskModelRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    taskModelId = taskModelBody.id;
    const taskOrderFieldId = taskModelBody.fields.find((f) => f.apiName === "order")?.id;
    if (!taskOrderFieldId) throw new Error("Missing task.order field");

    // Add O2M tasks on order with static domain active=true via /plan + /apply
    const ordModelGet = await request.get(`${API_BASE}/meta/models/${orderModelId}`, {
      headers: DEV_HEADERS,
    });
    expect(ordModelGet.status()).toBe(200);
    const ordFull = (await ordModelGet.json()) as {
      label: string;
      apiName: string;
      scope: string;
      revision: number;
      fields: Array<Record<string, unknown>>;
    };

    const desiredSpec = {
      label: ordFull.label,
      apiName: ordFull.apiName,
      scope: ordFull.scope,
      fields: [
        ...ordFull.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "new-tasks",
          apiName: "tasks",
          label: "Tasks",
          type: "one_to_many",
          required: false,
          unique: false,
          config: {
            targetModelId: taskModelId,
            inverseFieldId: taskOrderFieldId,
            columns: ["title", "active"],
            domain: { field: "active", op: "eq", value: true },
            allowLinkExisting: true,
            allowCreateNew: true,
            allowReassign: false,
          },
        },
      ],
    };

    const planRes = await request.post(`${API_BASE}/meta/models/${orderModelId}/plan`, {
      headers: DEV_HEADERS,
      data: desiredSpec,
    });
    expect(planRes.status()).toBe(200);
    const planHash = ((await planRes.json()) as { planHash: string }).planHash;

    const applyRes = await request.post(`${API_BASE}/meta/models/${orderModelId}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec, planHash },
    });
    expect(applyRes.status()).toBe(200);

    // Seed customers
    const c1 = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: DEV_HEADERS,
      data: { name: "Gold Active Co", active: true, tier: "gold" },
    });
    goldActiveCustomerId = ((await c1.json()) as { data: { id: string } }).data.id;

    const c2 = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: DEV_HEADERS,
      data: { name: "Silver Active Co", active: true, tier: "silver" },
    });
    silverActiveCustomerId = ((await c2.json()) as { data: { id: string } }).data.id;

    const c3 = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: DEV_HEADERS,
      data: { name: "Inactive Co", active: false, tier: "gold" },
    });
    inactiveCustomerId = ((await c3.json()) as { data: { id: string } }).data.id;

    // Seed orders & tasks
    const otherOrd = await request.post(`${API_BASE}/data/${appApi}/order`, {
      headers: DEV_HEADERS,
      data: { code: "ORD-OTHER", customer: goldActiveCustomerId },
    });
    const otherOrdId = ((await otherOrd.json()) as { data: { id: string } }).data.id;

    const mainOrd = await request.post(`${API_BASE}/data/${appApi}/order`, {
      headers: DEV_HEADERS,
      data: { code: "ORD-MAIN", customer: goldActiveCustomerId },
    });
    orderId = ((await mainOrd.json()) as { data: { id: string } }).data.id;

    const t1 = await request.post(`${API_BASE}/data/${appApi}/task`, {
      headers: DEV_HEADERS,
      data: { title: "Orphan Active Task", active: true },
    });
    orphanActiveTaskId = ((await t1.json()) as { data: { id: string } }).data.id;

    const t2 = await request.post(`${API_BASE}/data/${appApi}/task`, {
      headers: DEV_HEADERS,
      data: { title: "Orphan Inactive Task", active: false },
    });
    orphanInactiveTaskId = ((await t2.json()) as { data: { id: string } }).data.id;

    const t3 = await request.post(`${API_BASE}/data/${appApi}/task`, {
      headers: DEV_HEADERS,
      data: { title: "Assigned Task", active: true, order: otherOrdId },
    });
    assignedTaskId = ((await t3.json()) as { data: { id: string } }).data.id;

    // Add on_load script for M123 dynamic domain override
    const scriptRes = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "m22_e2e_onload_domain",
        label: "M22 E2E OnLoad Domain",
        trigger: "on_load",
        sourceTs: `
          ui.setFieldOverride("customer", {
            domain: { field: "tier", op: "eq", value: "gold" },
          });
          return {};
        `,
      },
    });
    expect(scriptRes.status()).toBe(201);
  });

  test("M121: O2M Select Existing picker links orphan records, respects static domain, and supports Unlink", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/${orderModelId ? "order" : "order"}/${orderId}`);
    await expect(page.getByTestId("o2m-select-existing-btn")).toBeVisible();

    await page.getByTestId("o2m-select-existing-btn").click();
    await expect(page.getByTestId("relation-picker-modal")).toBeVisible();

    // Only orphan active task should be listed (inactive & assigned excluded)
    await expect(page.getByTestId(`relation-picker-row-${orphanActiveTaskId}`)).toBeVisible();
    await expect(page.getByTestId(`relation-picker-row-${orphanInactiveTaskId}`)).toHaveCount(0);
    await expect(page.getByTestId(`relation-picker-row-${assignedTaskId}`)).toHaveCount(0);

    await page.getByTestId(`relation-picker-checkbox-${orphanActiveTaskId}`).check();
    await page.getByTestId("relation-picker-confirm").click();
    await expect(page.getByTestId("relation-picker-modal")).toHaveCount(0);

    // Linked row appears in O2M table immediately
    await expect(page.getByTestId("o2m-cell-tasks-0-title")).toHaveValue("Orphan Active Task");

    // Save record
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("o2m-cell-tasks-0-title")).toHaveValue("Orphan Active Task");

    // Reload and verify persisted
    await page.reload();
    await expect(page.getByTestId("o2m-cell-tasks-0-title")).toHaveValue("Orphan Active Task");

    // Unlink and save
    await page.getByTestId("o2m-remove-tasks-0").click();
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("o2m-row-tasks-0")).toHaveCount(0);
  });

  test("M122: Builder shows O2M behavior toggles and structured Domain Filter editor", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/builder/apps/${appApi}/models/order`);
    await page.getByTestId("edit-structure-btn").click();
    await expect(page.getByTestId("structure-field-row-tasks")).toBeVisible();

    await page.getByTestId("field-edit-tasks").click();
    await expect(page.getByTestId("o2m-allow-link-existing")).toBeChecked();
    await expect(page.getByTestId("o2m-allow-create-new")).toBeChecked();
    await expect(page.getByTestId("o2m-allow-reassign")).not.toBeChecked();
    await expect(page.getByTestId("relation-domain-editor")).toBeVisible();
    await expect(page.getByTestId("relation-domain-row-0")).toBeVisible();
  });

  test("M123: on_load dynamic domain composes with static domain on M2O picker", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/order/new`);
    const customerInput = page.locator("#field-customer");
    await expect(customerInput).toBeVisible();
    await customerInput.click();

    await expect(page.getByTestId(`relation-option-${goldActiveCustomerId}`)).toBeVisible();
    await expect(page.getByTestId(`relation-option-${silverActiveCustomerId}`)).toHaveCount(0);
    await expect(page.getByTestId(`relation-option-${inactiveCustomerId}`)).toHaveCount(0);
  });

  test("M124: RelationPickerModal passes WCAG AA axe-core in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/order/${orderId}`);
    await page.getByTestId("o2m-select-existing-btn").click();
    await expect(page.getByTestId("relation-picker-modal")).toBeVisible();

    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
    const enAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(enAxe.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    await page.getByTestId("o2m-select-existing-btn").click();
    await expect(page.getByTestId("relation-picker-modal")).toBeVisible();

    const arAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(arAxe.violations).toEqual([]);
  });
});
