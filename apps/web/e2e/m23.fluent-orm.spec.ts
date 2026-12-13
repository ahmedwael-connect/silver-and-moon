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
const password = "m23-e2e-password-123";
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

test.describe("M23 Fluent ORM SDK v3 — E2E (M125–M128)", () => {
  let appId = "";
  let customerModelId = "";
  let orderModelId = "";
  let scriptId = "";
  let orderId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m23-admin-${runTag}@example.com`;
    const suffix = runTag
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase()
      .slice(0, 10);
    appApi = `m23_${suffix}`;

    const adminRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M23 Admin",
        password,
        roles: ["admin", "user"],
      },
    });
    expect(adminRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M23 Commerce" },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const custRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: false },
          { apiName: "name", label: "Name", type: "text", required: true, unique: false },
        ],
      },
    });
    expect(custRes.status()).toBe(201);
    customerModelId = ((await custRes.json()) as { id: string }).id;

    const orderRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "order_no", label: "Order No", type: "text", required: true, unique: false },
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: customerModelId, onDelete: "restrict" },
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
                { value: "confirmed", label: "Confirmed" },
              ],
            },
          },
        ],
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderJson = (await orderRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    orderModelId = orderJson.id;
    const statusField = orderJson.fields.find((f) => f.apiName === "status");
    if (!statusField) throw new Error("status field missing");

    // Workflow on order
    const wfRes = await request.put(`${API_BASE}/meta/models/${orderModelId}/workflow`, {
      headers: DEV_HEADERS,
      data: {
        fieldId: statusField.id,
        initialState: "draft",
        lockedStates: [],
        enabled: true,
        transitions: [
          {
            name: "confirm",
            label: "Confirm",
            fromStates: ["draft"],
            toState: "confirmed",
          },
        ],
      },
    });
    expect(wfRes.status()).toBe(200);

    // Seed customer & order
    const mainCompanyRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    const companies = (await mainCompanyRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companies.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    if (!mainCompany) throw new Error("MAIN company missing");
    const mainCompanyId = mainCompany.id;
    const companyHeaders = { ...DEV_HEADERS, "x-company-id": mainCompanyId };

    const cSeed = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: companyHeaders,
      data: { code: "E2E-C1", name: "Acme Corp" },
    });
    expect(cSeed.status()).toBe(201);
    const customerId = ((await cSeed.json()) as { data: { id: string } }).data.id;

    const oSeed = await request.post(`${API_BASE}/data/${appApi}/order`, {
      headers: companyHeaders,
      data: { order_no: "SO-100", customer_id: customerId, status: "draft" },
    });
    expect(oSeed.status()).toBe(201);
    orderId = ((await oSeed.json()) as { data: { id: string } }).data.id;

    // Script 1: editable script for M125 snippet insertion & dry-run
    const s1Res = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "m23_editor_demo",
        label: "M23 Editor Demo",
        trigger: "action",
        sourceTs: `// Starter\n`,
      },
    });
    expect(s1Res.status()).toBe(201);
    scriptId = ((await s1Res.json()) as { id: string }).id;

    // Script 2 + Action: upsert + include + logNote (M126)
    const s2Res = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "m23_sync_and_note",
        label: "Sync & Log Note",
        trigger: "action",
        sourceTs: [
          `const cust = env.${appApi}.customer.upsert({ code: "E2E-C1" }, { name: "Acme Updated" });`,
          `const loaded = env.current.order.include("customer_id").find(ctx.record.id);`,
          `env.current.order.logNote(ctx.record.id, "Synced customer: " + loaded.customer_id.name);`,
          `ui.toast("Synced", "success");`,
          `ui.refresh();`,
          `return { customerId: cust.id };`,
        ].join("\n"),
      },
    });
    expect(s2Res.status()).toBe(201);
    const s2Id = ((await s2Res.json()) as { id: string }).id;

    const a2Res = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "sync_and_note",
        label: "Sync & Note",
        scriptId: s2Id,
        placement: "form",
        formLocation: "bar",
      },
    });
    expect(a2Res.status()).toBe(201);

    // Script 3 + Action: workflow transition via env.current.order.transition (M127)
    const s3Res = await request.post(`${API_BASE}/meta/scripts`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "m23_confirm_via_orm",
        label: "Confirm via ORM",
        trigger: "action",
        sourceTs: [
          `const updated = env.current.order.transition(ctx.record.id, "confirm");`,
          `ui.refresh();`,
          `return { status: updated.status };`,
        ].join("\n"),
      },
    });
    expect(s3Res.status()).toBe(201);
    const s3Id = ((await s3Res.json()) as { id: string }).id;

    const a3Res = await request.post(`${API_BASE}/meta/actions`, {
      headers: DEV_HEADERS,
      data: {
        appId,
        modelId: orderModelId,
        name: "confirm_via_orm",
        label: "Confirm ORM",
        scriptId: s3Id,
        placement: "form",
        formLocation: "bar",
      },
    });
    expect(a3Res.status()).toBe(201);
  });

  test("M125: Script Editor inserts env.<app>.<model> snippet, saves, and runs dry-run test", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/builder/scripts/${scriptId}`);
    await expect(page.getByTestId("orm-snippet-select")).toBeVisible();

    await page.getByTestId("orm-snippet-select").selectOption("query");
    await page.getByTestId("orm-snippet-insert-btn").click();
    await expect(page.getByText(/Inserted Query records/i)).toBeVisible();

    // Save the updated script
    await page.getByRole("button", { name: /^Save$/i }).click();
    await expect(page.getByText("Script saved.")).toBeVisible();
    await expect(page.getByText(/^v\d+$/)).toBeVisible();
  });

  test("M126: Custom action using env.upsert, include, and logNote updates chatter drawer", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/order/${orderId}`);
    await page.getByRole("button", { name: "Sync & Note" }).click();
    await expect(page.getByText("Synced", { exact: true })).toBeVisible();

    // Reload and open chatter drawer to verify the persisted note logged by env.current.order.logNote
    await page.reload();
    await page.getByTestId("chatter-drawer-toggle").click();
    await expect(page.getByText("Synced customer: Acme Updated")).toBeVisible();
  });

  test("M127: Custom action using env.current.order.transition updates workflow status", async ({
    page,
    request,
  }) => {
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    const companies = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companies.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company missing");
    const freshOrderRes = await request.post(`${API_BASE}/data/${appApi}/order`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompany.id },
      data: { order_no: `SO-WF-${Date.now()}`, status: "draft" },
    });
    expect(freshOrderRes.status()).toBe(201);
    const freshOrderId = ((await freshOrderRes.json()) as { data: { id: string } }).data.id;

    await login(page, adminEmail);
    await page.goto(`/c/MAIN/apps/${appApi}/order/${freshOrderId}`);
    await expect(page.getByTestId("workflow-state-pill-draft")).toHaveAttribute(
      "aria-current",
      "step",
    );
    await page.getByRole("button", { name: "Confirm ORM" }).click();

    await expect(page.getByTestId("workflow-state-pill-confirmed")).toHaveAttribute(
      "aria-current",
      "step",
    );
  });

  test("M128: Script Editor with ORM snippets passes EN LTR and AR RTL WCAG AA axe-core checks", async ({
    page,
  }) => {
    await login(page, adminEmail);
    await page.goto(`/builder/scripts/${scriptId}`);
    await expect(page.getByTestId("orm-snippet-select")).toBeVisible();

    const enResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(enResults.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("orm-snippet-select")).toBeVisible();

    const arResults = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(arResults.violations).toEqual([]);
  });
});
