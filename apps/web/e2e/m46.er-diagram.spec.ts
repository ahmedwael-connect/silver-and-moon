import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m46-e2e-password-123";
let appId = "";
let appApi = "";
let parentModelApi = "";
let childModelId = "";
let childModelApi = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M46 Live Interactive App ER Relationship Diagram (M186–M189)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m46-e2e-${runTag}@example.com`;
    appApi = `m46_${runTag}`;
    parentModelApi = `order_${runTag}`;
    childModelApi = `item_${runTag}`;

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
        displayName: "M46 Admin",
        roles: ["admin"],
        companyIds: mainCompany ? [mainCompany.id] : [],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: `M46 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    const appBody = (await appRes.json()) as { data: { id: string } };
    appId = appBody.data.id;

    const parentRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: parentModelApi,
        label: "Sales Order",
        scope: "company",
        fields: [
          {
            apiName: "reference",
            label: "Reference",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(parentRes.status()).toBe(201);

    const childRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: childModelApi,
        label: "Order Item",
        scope: "company",
        fields: [
          {
            apiName: "description",
            label: "Description",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(childRes.status()).toBe(201);
    const childBody = (await childRes.json()) as { data: { id: string } };
    childModelId = childBody.data.id;
  });

  test("M186: Switch /builder/apps/:app from Models Grid to ER Diagram, verify model cards and relation edges render", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}`);

    await expect(page.getByTestId(`model-card-${parentModelApi}`)).toBeVisible();
    await page.getByTestId("app-view-diagram-btn").click();

    await expect(page.getByTestId("app-er-diagram")).toBeVisible();
    await expect(page.getByTestId(`er-node-${parentModelApi}`)).toBeVisible();
    await expect(page.getByTestId(`er-node-${childModelApi}`)).toBeVisible();
  });

  test("M187: Drag a model card, reload page, verify position persisted in localStorage, then click Auto-arrange to reset", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}`);
    await page.getByTestId("app-view-diagram-btn").click();

    const handle = page.getByTestId(`er-node-handle-${parentModelApi}`);
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 6 });
    await page.mouse.up();

    const storedAfterDrag = await page.evaluate((id) => {
      return window.localStorage.getItem(`erp:erLayout:${id}`);
    }, appId);
    expect(storedAfterDrag).not.toBeNull();

    await page.reload();
    await page.getByTestId("app-view-diagram-btn").click();
    const storedAfterReload = await page.evaluate((id) => {
      return window.localStorage.getItem(`erp:erLayout:${id}`);
    }, appId);
    expect(storedAfterReload).toBe(storedAfterDrag);

    await page.getByTestId("er-auto-arrange-btn").click();
    const storedAfterReset = await page.evaluate((id) => {
      return window.localStorage.getItem(`erp:erLayout:${id}`);
    }, appId);
    expect(storedAfterReset).toBeNull();
  });

  test("M188: Click + Add Relation from the ER Diagram toolbar, create a relation via OneToManyWizardDialog, and verify edge renders live", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}`);
    await page.getByTestId("app-view-diagram-btn").click();

    await page.getByTestId("er-add-relation-btn").click();
    await expect(page.getByTestId("o2m-wizard-dialog")).toBeVisible();

    await page.getByTestId("o2m-wizard-tab-existing").click();
    await page.getByTestId("o2m-wizard-target-select").selectOption(childModelId);
    await page.getByTestId("o2m-wizard-field-label").fill("Order Items");
    await page.getByTestId("o2m-wizard-field-api").fill("items");
    await page.getByTestId("o2m-wizard-auto-inverse-label").fill("Parent Order");
    await page.getByTestId("o2m-wizard-auto-inverse-api").fill("parent_order");
    await page.getByTestId("o2m-wizard-submit").click();

    await expect(page.getByTestId("o2m-wizard-dialog")).toHaveCount(0);
    await expect(page.getByTestId("er-edge-items")).toBeVisible();
    await page.getByTestId("er-edge-items").click();
    await expect(page.getByTestId("er-edge-details")).toBeVisible();
    await expect(page.getByTestId("er-edge-details")).toContainText("1:N");
  });

  test("M189: WCAG AA Accessibility (@axe-core/playwright) for the ER Diagram view in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApi}`);
    await page.getByTestId("app-view-diagram-btn").click();
    await expect(page.getByTestId("app-er-diagram")).toBeVisible();

    const enResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(enResults.violations).toEqual([]);

    await page.evaluate(() => {
      window.localStorage.setItem("erp.lang", "ar");
    });
    await page.reload();
    await page.getByTestId("app-view-diagram-btn").click();
    await expect(page.getByTestId("app-er-diagram")).toBeVisible();

    const arResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(arResults.violations).toEqual([]);
  });
});
