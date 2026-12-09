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
const adminPassword = "m12-e2e-password-123";
let appApiName = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M12 Relations E2E Gate (M99–M102)", () => {
  let companyId = "";
  let appId = "";
  let tagModelId = "";
  let orderModelId = "";
  let lineModelId = "";
  let tagId1 = "";
  let tagId2 = "";
  let createdOrderId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m12-e2e-${runTag}@example.com`;
    appApiName = `sales_e2e_${runTag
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
        displayName: "M12 E2E Admin",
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

    // Create app + Tag + Order models via /meta
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: `Sales ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const tagRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "tag",
        label: "Tag",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(tagRes.status()).toBe(201);
    tagModelId = ((await tagRes.json()) as { id: string }).id;

    const orderRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(orderRes.status()).toBe(201);
    orderModelId = ((await orderRes.json()) as { id: string }).id;

    const lineRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        fields: [
          { apiName: "description", label: "Description", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: true,
            config: { precision: 18, scale: 2 },
          },
        ],
      },
    });
    expect(lineRes.status()).toBe(201);
    lineModelId = ((await lineRes.json()) as { id: string }).id;

    // Seed two tags
    const t1 = await request.post(`${API_BASE}/data/${appApiName}/tag`, {
      headers: { ...DEV_HEADERS, "x-company-id": companyId },
      data: { name: "VIP" },
    });
    expect(t1.status()).toBe(201);
    tagId1 = ((await t1.json()) as { data: { id: string } }).data.id;

    const t2 = await request.post(`${API_BASE}/data/${appApiName}/tag`, {
      headers: { ...DEV_HEADERS, "x-company-id": companyId },
      data: { name: "Urgent" },
    });
    expect(t2.status()).toBe(201);
    tagId2 = ((await t2.json()) as { data: { id: string } }).data.id;
  });

  test("M99: Builder E2E creates cascade many_to_one, one_to_many (with visible & sum columns), and many_to_many", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);

    // 1. Add cascade many_to_one `order` field on Order Line via Builder UI
    await page.goto(`/builder/apps/${appApiName}/models/order_line`);
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Order");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption(orderModelId);
    await page.locator("#field-relation-on-delete").selectOption("cascade");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("structure-field-row-order")).toBeVisible();

    // 2. Add one_to_many `lines` + many_to_many `tags` on Order via Builder UI
    await page.goto(`/builder/apps/${appApiName}/models/order`);
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Lines");
    await page.locator("#field-editor-type").selectOption("one_to_many");
    await page.locator("#field-o2m-target").selectOption(lineModelId);
    // Wait for inverse field options to load
    const invSelect = page.locator("#field-o2m-inverse");
    await expect(invSelect.locator("option", { hasText: "Order" })).toBeAttached();
    const invValue = await invSelect.locator("option", { hasText: "Order" }).getAttribute("value");
    if (!invValue) throw new Error("Inverse option value missing");
    await invSelect.selectOption(invValue);
    await page.getByTestId("o2m-col-description").check();
    await page.getByTestId("o2m-col-amount").check();
    await page.getByTestId("o2m-sum-col-amount").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Tags");
    await page.locator("#field-editor-type").selectOption("many_to_many");
    await page.locator("#field-m2m-target").selectOption(tagModelId);
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("structure-field-row-lines")).toBeVisible();
    await expect(page.getByTestId("structure-field-row-tags")).toBeVisible();
  });

  test("M100: Record Form E2E creates & edits Order with inline o2m lines (exact Decimal sum) + m2m tags, and rolls back invalid child", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order/new`);

    await page.getByTestId("widget-title").fill("E2E Order #1");

    // Add 2 lines: 0.10 + 0.20 => exact 0.30
    await page.getByTestId("o2m-add-lines").click();
    await page.getByTestId("o2m-cell-lines-0-description").fill("Item A");
    await page.getByTestId("o2m-cell-lines-0-amount").fill("0.10");

    await page.getByTestId("o2m-add-lines").click();
    await page.getByTestId("o2m-cell-lines-1-description").fill("Item B");
    await page.getByTestId("o2m-cell-lines-1-amount").fill("0.20");

    await expect(page.getByTestId("o2m-sum-lines-amount")).toHaveText("0.30");

    // Add tags
    await page.getByTestId("m2m-search-tags").click();
    await page.getByTestId(`m2m-option-tags-${tagId1}`).click();
    await page.getByTestId("m2m-search-tags").click();
    await page.getByTestId(`m2m-option-tags-${tagId2}`).click();
    await expect(page.getByTestId("m2m-chips-tags")).toContainText("VIP");
    await expect(page.getByTestId("m2m-chips-tags")).toContainText("Urgent");

    await page.getByTestId("save-record-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/order/[0-9a-f-]+$`));
    const urlParts = page.url().split("/");
    createdOrderId = urlParts[urlParts.length - 1] ?? "";
    expect(createdOrderId).toBeTruthy();

    // Reload and verify hydrated lines, exact sum, and tags
    await page.reload();
    await expect(page.getByTestId("o2m-sum-lines-amount")).toHaveText("0.30");
    await expect(page.getByTestId("m2m-chips-tags")).toContainText("VIP");

    // Verify rollback on invalid child line (non-decimal amount)
    await page.getByTestId("o2m-add-lines").click();
    await page.getByTestId("o2m-cell-lines-2-description").fill("Bad Line");
    await page.getByTestId("o2m-cell-lines-2-amount").fill("not-a-number");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("form-error-banner")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("o2m-row-lines-0")).toBeVisible();
    await expect(page.getByTestId("o2m-row-lines-1")).toBeVisible();
    await expect(page.getByTestId("o2m-row-lines-2")).toHaveCount(0);
  });

  test("M101: List view displays o2m line count and m2m chips; deleting parent cascades child lines", async ({
    page,
    request,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order`);

    await expect(page.getByText("2 lines")).toBeVisible();
    await expect(page.getByText("VIP")).toBeVisible();
    await expect(page.getByText("Urgent")).toBeVisible();

    // Delete parent order via form delete button and verify order_line list is empty
    await page.goto(`/c/MAIN/apps/${appApiName}/order/${createdOrderId}`);
    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await page.getByTestId("delete-confirm-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/order$`));

    const linesRes = await request.get(`${API_BASE}/data/${appApiName}/order_line`, {
      headers: { ...DEV_HEADERS, "x-company-id": companyId },
    });
    expect(linesRes.status()).toBe(200);
    const linesBody = (await linesRes.json()) as { data: unknown[] };
    expect(linesBody.data).toHaveLength(0);
  });

  test("M102: WCAG AA Accessibility & RTL E2E passes @axe-core/playwright in EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/order/new`);
    await page.getByTestId("o2m-add-lines").click();
    await expect(page.getByTestId("o2m-row-lines-0")).toBeVisible();

    const enAxe = await new AxeBuilder({ page }).analyze();
    expect(enAxe.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      window.localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await page.getByTestId("o2m-add-lines").click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

    const arAxe = await new AxeBuilder({ page }).analyze();
    expect(arAxe.violations).toEqual([]);
  });
});
