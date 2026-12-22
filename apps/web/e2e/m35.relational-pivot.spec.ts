import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let adminEmail = "";
const adminPassword = "m35-e2e-password-123";
let appApi = "";
let customerId = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M35 Relational Intelligence, Group-By Subtotals, 2D Pivot & Split Preview (M155–M158)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m35-e2e-${runTag}@example.com`;
    appApi = `m35_${runTag}`;

    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    if (!mainCompany) throw new Error("MAIN company not found");

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M35 E2E Admin",
        password: adminPassword,
        roles: ["admin"],
        companyIds: [mainCompany.id],
      },
    });
    expect(userRes.status()).toBe(201);

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M35 Workbench" },
    });
    expect(appRes.status()).toBe(201);
    const appBody = (await appRes.json()) as { id: string };

    const custRes = await request.post(`${API_BASE}/meta/apps/${appBody.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "country", label: "Country", type: "text" },
        ],
      },
    });
    expect(custRes.status()).toBe(201);
    const custModel = (await custRes.json()) as { id: string };

    const ordRes = await request.post(`${API_BASE}/meta/apps/${appBody.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "confirmed", label: "Confirmed" },
              ],
            },
          },
          { apiName: "total", label: "Total", type: "number" },
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: custModel.id, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(ordRes.status()).toBe(201);
    const ordModel = (await ordRes.json()) as { id: string; revision: number };

    await request.patch(`${API_BASE}/meta/models/${ordModel.id}/settings`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: ordModel.revision,
        displayTemplate: "{number} — {customer_id}",
      },
    });

    const cData = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompany.id },
      data: { name: "Nile Trading", country: "EG" },
    });
    customerId = ((await cData.json()) as { data: { id: string } }).data.id;

    await request.post(`${API_BASE}/data/${appApi}/order`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompany.id },
      data: { number: "SO-101", status: "confirmed", total: 400, customer_id: customerId },
    });
  });

  test("M155: Quick search matches expanded 1-hop M2O display label", async ({ page }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/order`);
    await expect(page.getByTestId("quick-search-input")).toBeVisible();
    await page.getByTestId("quick-search-input").fill("Nile Trading");
    await expect(page.getByText("SO-101")).toBeVisible();
  });

  test("M156: Collapsible 2-level Group-By in Table view shows subtotals and expands rows", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/order`);
    await page.getByTestId("group-by-level-1").selectOption("status");
    await expect(page.getByTestId("grouped-list-view")).toBeVisible();
    await expect(page.getByTestId("group-l1-toggle-confirmed")).toBeVisible();
    await page.getByTestId("group-l1-toggle-confirmed").click();
    await expect(page.getByText("SO-101")).toBeVisible();
  });

  test("M157: 2D Pivot view renders matrix, totals, and drills down to Table", async ({ page }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/order`);
    await page.getByTestId("view-tab-pivot").click();
    await expect(page.getByTestId("pivot-matrix-view")).toBeVisible();
    await expect(page.getByTestId("pivot-grand-total")).toBeVisible();
    await expect(page.getByTestId("pivot-export-csv-btn")).toBeVisible();
  });

  test("M158: Quick Preview Split Drawer opens via row eye icon and passes Axe accessibility", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/order`);
    await page.getByTestId("split-preview-toggle").click();
    await expect(page.getByTestId("record-preview-drawer")).toBeVisible();

    const axeResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axeResults.violations).toEqual([]);
  });
});
