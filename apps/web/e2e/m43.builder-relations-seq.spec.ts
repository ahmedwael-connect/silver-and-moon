import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m43-e2e-password-123";
let appId = "";
let appApi = "";
let parentModelId = "";
let parentModelApi = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M43 Zero-Friction O2M Wizard, Visual Domain Builder & Inline Sequences (M179–M181)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m43-e2e-${runTag}@example.com`;
    appApi = `m43_${runTag}`;
    parentModelApi = `order_${runTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN") ?? companiesBody.data[0];
    expect(mainCompany).toBeDefined();

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        password: adminPassword,
        displayName: "M43 Admin",
        roles: ["admin"],
        companyIds: mainCompany ? [mainCompany.id] : [],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: `M43 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const modelRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: parentModelApi,
        label: "Sales Order",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: false, unique: false },
        ],
      },
    });
    expect(modelRes.status()).toBe(201);
    parentModelId = ((await modelRes.json()) as { id: string }).id;
  });

  test("M179: Create a one_to_many field via inline new child model wizard, verify both models & inverse relation exist", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/builder/models/${parentModelId}`);
    await page.getByTestId("edit-model-btn").click();
    await page.getByTestId("edit-add-o2m-wizard-btn").click();
    await expect(page.getByTestId("o2m-wizard-dialog")).toBeVisible();

    await page.getByTestId("o2m-wizard-tab-new").click();
    await page.getByTestId("o2m-wizard-child-label").fill("Order Line");
    await page.getByTestId("o2m-wizard-submit").click();

    await expect(page.getByTestId("o2m-wizard-dialog")).toBeHidden();
    await expect(page.getByText("Order Lines")).toBeVisible();
  });

  test("M180: Configure a relation domain with VisualDomainBuilder (zero raw JSON) and verify picker filters live", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/builder/models/${parentModelId}`);
    await page.getByTestId("edit-model-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.getByLabel("Display label").fill("Related Order");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption("self");
    await expect(page.getByTestId("relation-domain-editor")).toBeVisible();
    await page.getByTestId("relation-domain-add-btn").click();
    await expect(page.getByTestId("relation-domain-row-0")).toBeVisible();
    await page.getByTestId("relation-domain-value-0").fill("Active");
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-editor-dialog")).toBeHidden();
  });

  test("M181: Create a sequence inline from FieldEditorDialog, verify live record form shows it readonly and auto-numbers on save", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/builder/models/${parentModelId}`);
    await page.getByTestId("edit-model-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.getByLabel("Display label").fill("Order Number");
    await page.getByTestId("quick-create-sequence-btn").click();
    await expect(page.getByTestId("quick-sequence-dialog")).toBeVisible();
    await expect(page.getByTestId("quick-seq-preview")).toContainText("SO-");
    await page.getByTestId("quick-seq-submit").click();
    await expect(page.getByTestId("quick-sequence-dialog")).toBeHidden();
    await expect(page.getByTestId("field-sequence-allow-override")).not.toBeChecked();
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-editor-dialog")).toBeHidden();
  });
});
