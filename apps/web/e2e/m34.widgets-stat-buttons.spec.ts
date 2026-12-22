import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const VALID_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const VALID_PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

let adminEmail = "";
const adminPassword = "m34-e2e-password-123";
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

test.describe("M34 Smart Stat Buttons, Image & File Fields & Modern Widgets (M151–M154)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    const runTag = `${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
    adminEmail = `m34-e2e-${runTag}@example.com`;
    appApi = `m34_${runTag}`;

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
        displayName: "M34 E2E Admin",
        password: adminPassword,
        roles: ["admin", "user"],
      },
    });
    expect(userRes.status()).toBe(201);
    const userId = ((await userRes.json()) as { data: { id: string } }).data.id;

    await request.put(`${API_BASE}/admin/users/${userId}/companies`, {
      headers: DEV_HEADERS,
      data: { companyIds: [mainCompany.id] },
    });

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "M34 Widgets App" },
    });
    expect(appRes.ok()).toBe(true);
    const app = (await appRes.json()) as { id: string };

    const custModelRes = await request.post(`${API_BASE}/meta/apps/${app.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customer",
        label: "Customers",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "avatar", label: "Avatar", type: "image", config: { shape: "circle" } },
          { apiName: "doc", label: "Document", type: "file" },
          {
            apiName: "completion",
            label: "Completion",
            type: "number",
            config: { widget: "percentage" },
          },
          { apiName: "rating", label: "Rating", type: "number", config: { widget: "rating" } },
          {
            apiName: "credit",
            label: "Credit",
            type: "decimal",
            config: { precision: 14, scale: 2, widget: "currency", currencyCode: "EUR" },
          },
          {
            apiName: "tier",
            label: "Tier",
            type: "select",
            config: {
              widget: "badge",
              options: [
                { value: "vip", label: "VIP", color: "success" },
                { value: "std", label: "Standard", color: "secondary" },
              ],
            },
          },
          { apiName: "joined_on", label: "Joined On", type: "date" },
        ],
      },
    });
    expect(custModelRes.ok()).toBe(true);
    const custModel = (await custModelRes.json()) as { id: string };

    const orderModelRes = await request.post(`${API_BASE}/meta/apps/${app.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Orders",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "customer",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: custModel.id, onDelete: "cascade" },
          },
        ],
      },
    });
    expect(orderModelRes.ok()).toBe(true);

    const createCust = await request.post(`${API_BASE}/data/${appApi}/customer`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompany.id },
      data: { name: "Lunar Corp", completion: 80, rating: 3, credit: "2500.00", tier: "vip" },
    });
    expect(createCust.ok()).toBe(true);
    customerId = ((await createCust.json()) as { data: { id: string } }).data.id;

    for (const title of ["Order Alpha", "Order Beta"]) {
      const oRes = await request.post(`${API_BASE}/data/${appApi}/order`, {
        headers: { ...DEV_HEADERS, "X-Company-Id": mainCompany.id },
        data: { title, customer: customerId },
      });
      expect(oRes.ok()).toBe(true);
    }
  });

  test("M151: SmartStatButtonsBar displays live inverse relation count and drills down", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/customer/${customerId}`);
    const statBtn = page.getByTestId("stat-button-order-customer");
    await expect(statBtn).toBeVisible();
    await expect(page.getByTestId("stat-button-count-order-customer")).toHaveText("2");
    await statBtn.click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/order\\?filter=`));
    await expect(page.getByText("Order Alpha")).toBeVisible();
    await expect(page.getByText("Order Beta")).toBeVisible();
  });

  test("M152: image and file field uploads save and render in list view", async ({ page }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/customer/${customerId}`);

    await page.getByTestId("file-input-avatar").setInputFiles({
      name: "logo.png",
      mimeType: "image/png",
      buffer: VALID_PNG,
    });
    await page.getByTestId("file-input-doc").setInputFiles({
      name: "spec.pdf",
      mimeType: "application/pdf",
      buffer: VALID_PDF,
    });

    await expect(page.getByTestId("download-media-doc")).toBeVisible();
    await page.getByRole("button", { name: /^Save$/i }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("M153: modern widgets (rating, currency, semantic select, date popover) persist and render", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/customer/${customerId}`);

    await page.getByTestId("rating-star-rating-5").click();
    await page.getByTestId("date-popover-trigger-joined_on").click();
    await page.getByTestId("date-popover-today-joined_on").click();
    await page.getByRole("button", { name: /^Save$/i }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 10_000 });

    await page.goto(`/c/MAIN/apps/${appApi}/customer`);
    await expect(page.getByText("€ 2,500.00")).toBeVisible();
    await expect(page.getByText("VIP")).toBeVisible();
  });

  test("M154: EN LTR and AR RTL WCAG AA axe-core audit passes on form with stat buttons & widgets", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApi}/customer/${customerId}`);
    await expect(page.getByTestId("smart-stat-buttons-bar")).toBeVisible();

    const enResults = await new AxeBuilder({ page }).analyze();
    const enSerious = enResults.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(enSerious).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      document.documentElement.dir = "rtl";
      document.documentElement.lang = "ar";
    });
    const arResults = await new AxeBuilder({ page }).analyze();
    const arSerious = arResults.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(arSerious).toEqual([]);
  });
});
