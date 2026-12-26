import AxeBuilder from "@axe-core/playwright";
import { PLATFORM_VERSION } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const adminEmail = `m9a-admin-${runTag}@example.com`;
const password = "m9a-strong-password-123";

let mainCompanyId = "";
let createdOrderNumber = "";
let createdOrderId = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M9a Official Dogfood Apps (Contacts + Sales) & Starter Gallery E2E Gate (M87-M90)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.status()).toBe(200);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    if (!mainCompany) throw new Error("MAIN company not found");
    mainCompanyId = mainCompany.id;

    const userRes = await request.post(`${API_BASE}/admin/users`, {
      headers: DEV_HEADERS,
      data: {
        email: adminEmail,
        displayName: "M9a Dogfood Admin",
        password,
        roles: ["admin"],
      },
    });
    expect(userRes.status()).toBe(201);
    const userId = ((await userRes.json()) as { data: { id: string } }).data.id;

    const memberRes = await request.put(`${API_BASE}/admin/users/${userId}/companies`, {
      headers: DEV_HEADERS,
      data: { companyIds: [mainCompanyId] },
    });
    expect(memberRes.status()).toBe(200);
  });

  test("M87: Admin installs Contacts and Sales in 1-click from the Starter Gallery on /builder/packages", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    await expect(page.getByTestId("starter-apps-card")).toBeVisible();
    await expect(page.getByTestId("starter-app-contacts")).toBeVisible();
    await expect(page.getByTestId("starter-app-sales")).toBeVisible();

    // Install or re-sync Contacts first
    await page.getByTestId("starter-install-contacts").click();
    const applyBtn = page.getByTestId("package-apply-btn");
    await expect(applyBtn).toBeVisible({ timeout: 20_000 });
    const confirmCheckbox = page
      .locator("label", { hasText: /acknowledge the warnings/i })
      .locator("input[type='checkbox']");
    if (await confirmCheckbox.isVisible()) {
      await confirmCheckbox.check();
    }
    await expect(applyBtn).toBeEnabled({ timeout: 20_000 });
    await applyBtn.click();
    await expect(applyBtn).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId("starter-app-contacts")).toContainText(
      new RegExp(`Installed v${PLATFORM_VERSION.replace(/\./g, "\\.")}`),
      {
        timeout: 20_000,
      },
    );

    // Install or re-sync Products before Sales (Sales depends on Contacts & Products)
    await expect(page.getByTestId("starter-install-products")).toBeEnabled();
    await page.getByTestId("starter-install-products").click();
    await expect(applyBtn).toBeVisible({ timeout: 20_000 });
    if (await confirmCheckbox.isVisible()) {
      await confirmCheckbox.check();
    }
    await expect(applyBtn).toBeEnabled({ timeout: 20_000 });
    await applyBtn.click();
    await expect(applyBtn).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId("starter-app-products")).toContainText(
      new RegExp(`Installed v${PLATFORM_VERSION.replace(/\./g, "\\.")}`),
      {
        timeout: 20_000,
      },
    );

    // Install or re-sync Sales
    await expect(page.getByTestId("starter-install-sales")).toBeEnabled();
    await page.getByTestId("starter-install-sales").click();
    await expect(applyBtn).toBeVisible({ timeout: 20_000 });
    if (await confirmCheckbox.isVisible()) {
      await confirmCheckbox.check();
    }
    await expect(applyBtn).toBeEnabled({ timeout: 20_000 });
    await applyBtn.click();
    await expect(applyBtn).toBeHidden({ timeout: 20_000 });
    await expect(page.getByTestId("starter-app-sales")).toContainText(
      new RegExp(`Installed v${PLATFORM_VERSION.replace(/\./g, "\\.")}`),
      {
        timeout: 20_000,
      },
    );
  });

  test("M88: CRM -> Sales Order -> live field_change VAT -> Workflow -> Apply Discount Wizard -> Kanban & Calendar", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const uniqueSuffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    // Seed Account, Contact, and Product via API for clean deterministic E2E relations
    const accRes = await request.post(`${API_BASE}/data/contacts/company_account`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        name: `Cairo Tech ${uniqueSuffix}`,
        industry: "technology",
        tier: "enterprise",
        tax_registration_number: `TRN-${uniqueSuffix}`,
        city: "Cairo",
      },
    });
    expect(accRes.status()).toBe(201);
    const accountId = ((await accRes.json()) as { data: { id: string } }).data.id;

    const contactRes = await request.post(`${API_BASE}/data/contacts/contact`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        full_name: `Omar Nabil ${uniqueSuffix}`,
        email: `omar-${uniqueSuffix}@cairotech.eg`,
        account_id: accountId,
        lead_source: "website",
      },
    });
    expect(contactRes.status()).toBe(201);
    const contactId = ((await contactRes.json()) as { data: { id: string } }).data.id;
    const contactName = `Omar Nabil ${uniqueSuffix}`;

    const prodRes = await request.post(`${API_BASE}/data/sales/product`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        sku: `SKU-${uniqueSuffix}`,
        name: `Cloud ERP ${uniqueSuffix}`,
        category: "software",
        unit_price: "1000.00",
        tax_rate: "14.00",
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;
    const productName = `Cloud ERP ${uniqueSuffix}`;

    await loginAsAdmin(page);
    await page.goto("/c/MAIN/apps/sales/sales_order/new");

    await page.locator("#field-title").fill(`Q4 Renewal ${uniqueSuffix}`);

    // Pick Customer via RelationPicker
    await page.locator("#field-customer_id").fill(contactName);
    await expect(page.getByTestId(`relation-option-${contactId}`)).toBeVisible({
      timeout: 10_000,
    });
    await page.getByTestId(`relation-option-${contactId}`).click();

    // Pick Product via RelationPicker -> triggers live field_change VAT calculation
    await page.locator("#field-product_id").fill(productName);
    await expect(page.getByTestId(`relation-option-${productId}`)).toBeVisible({
      timeout: 10_000,
    });
    await page.getByTestId(`relation-option-${productId}`).click();

    await expect(page.locator("#field-unit_price")).toHaveValue("1000.00", { timeout: 10_000 });
    await expect(page.locator("#field-total")).toHaveValue("1140.00", { timeout: 10_000 });

    await page.locator("#field-order_date").fill("2026-12-03");
    await page.getByTestId("save-record-btn").click();

    await expect(page).toHaveURL(/\/c\/MAIN\/apps\/sales\/sales_order\/(?!new)[0-9a-f-]+/, {
      timeout: 15_000,
    });
    createdOrderId = page.url().split("/").pop() ?? "";
    await expect(page.locator("#field-order_number")).toHaveValue(/^SO-\d{4}-\d{4}$/, {
      timeout: 10_000,
    });
    createdOrderNumber = await page.locator("#field-order_number").inputValue();

    // Workflow transition: draft -> quoted
    await page.getByRole("button", { name: "Send Quote" }).click();
    await expect(page.getByRole("button", { name: "Confirm Order" })).toBeVisible({
      timeout: 10_000,
    });

    // Apply Discount wizard
    await page.getByRole("button", { name: "Apply Discount" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Discount \(%\)/i).fill("10.00");
    await dialog.getByLabel(/Approval Reason/i).fill("E2E partner discount");
    await dialog.getByRole("button", { name: "Apply Discount" }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    // 1000 * 0.9 = 900 + 14% VAT (126) = 1026.00
    await expect(page.locator("#field-total")).toHaveValue("1026.00", { timeout: 10_000 });

    // Confirm Order (confirmation dialog)
    await page.getByTestId("workflow-transition-confirm_order").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Confirm/i })
      .click();
    await expect(page.getByRole("button", { name: "Issue Invoice" })).toBeVisible({
      timeout: 10_000,
    });

    // Kanban & Calendar views
    await page.goto("/c/MAIN/apps/sales/sales_order?view=kanban");
    await expect(page.getByText(createdOrderNumber)).toBeVisible({ timeout: 10_000 });

    await page.goto("/c/MAIN/apps/sales/sales_order?view=calendar");
    await expect(page.getByText(createdOrderNumber)).toBeVisible({ timeout: 10_000 });
  });

  test("M89: Print Preview (sales_order_invoice) and Sales Overview Dashboard render accurate totals", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);
    await page.goto(`/c/MAIN/apps/sales/sales_order/${createdOrderId}`);

    await page.getByTestId("record-print-menu-btn").click();
    await page.getByTestId("print-preview-html-sales_order_invoice").click();

    const frame = page.frameLocator('[data-testid="record-print-preview-iframe"]');
    await expect(frame.locator("body")).toContainText(createdOrderNumber, { timeout: 10_000 });
    await expect(frame.locator("body")).toContainText("فاتورة ضريبية");
    await expect(frame.locator("body")).toContainText("1026.00");

    await page.getByRole("button", { name: "Close" }).first().click();

    await page.goto("/c/MAIN/dashboards");
    const salesDashBtn = page.getByRole("button", { name: "Sales Overview" });
    const kpiHeading = page.getByRole("heading", { name: "Total Pipeline Revenue" });
    await expect(salesDashBtn.or(kpiHeading)).toBeVisible({ timeout: 10_000 });
    if (await salesDashBtn.isVisible()) {
      await salesDashBtn.click();
    }
    await expect(kpiHeading).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("heading", { name: "Revenue by Status" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Orders by Priority" })).toBeVisible();
  });

  test("M90: WCAG AA accessibility audit on Starter Gallery and Sales Orders in EN LTR and AR RTL", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);

    try {
      // EN LTR
      await page.goto("/builder/packages");
      await expect(page.getByTestId("starter-apps-card")).toBeVisible();
      await expect(page.getByTestId("starter-app-contacts")).toContainText(/Installed/i);
      const enBuilderAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(enBuilderAxe.violations).toEqual([]);

      await page.goto("/c/MAIN/apps/sales/sales_order");
      await expect(page.getByText(createdOrderNumber)).toBeVisible({ timeout: 10_000 });
      const enSalesAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(enSalesAxe.violations).toEqual([]);

      // Switch to AR RTL
      await page.evaluate(() => localStorage.setItem("erp:lang", "ar"));
      await page.goto("/builder/packages");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.getByTestId("starter-apps-card")).toBeVisible();
      await expect(page.getByTestId("starter-app-contacts")).toContainText(/مثبّت/);
      const arBuilderAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(arBuilderAxe.violations).toEqual([]);

      await page.goto("/c/MAIN/apps/sales/sales_order");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const arSalesAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(arSalesAxe.violations).toEqual([]);
    } finally {
      await page.evaluate(() => localStorage.setItem("erp:lang", "en"));
    }
  });
});
