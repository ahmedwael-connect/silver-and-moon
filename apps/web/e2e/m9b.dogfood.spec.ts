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
const adminEmail = `m9b-admin-${runTag}@example.com`;
const password = "m9b-strong-password-123";

let mainCompanyId = "";
let createdInvoiceId = "";
let createdInvoiceNumber = "";

async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(adminEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

async function installStarterFromGallery(page: Page, apiName: string): Promise<void> {
  const installBtn = page.getByTestId(`starter-install-${apiName}`);
  await expect(installBtn).toBeEnabled({ timeout: 20_000 });
  await installBtn.click();

  await expect(page.getByRole("heading", { name: new RegExp(`\\(${apiName}\\)`) })).toBeVisible({
    timeout: 20_000,
  });
  const applyBtn = page.getByTestId("package-apply-btn");
  await expect(applyBtn).toBeVisible({ timeout: 20_000 });
  const confirmCheckbox = page
    .locator("label", { hasText: /acknowledge the warnings/i })
    .locator("input[type='checkbox']");
  if ((await confirmCheckbox.count()) > 0 && (await confirmCheckbox.isVisible())) {
    await confirmCheckbox.check();
  }
  await expect(applyBtn).toBeEnabled({ timeout: 20_000 });
  await applyBtn.click();
  await expect(applyBtn).toBeHidden({ timeout: 20_000 });
  await expect(page.getByTestId(`starter-app-${apiName}`)).toContainText(
    new RegExp(`Installed v${PLATFORM_VERSION.replace(/\./g, "\\.")}`),
    {
      timeout: 20_000,
    },
  );
}

test.describe.configure({ mode: "serial" });

test.describe("M9b Official Dogfood Apps Part 2 (Inventory + Accounting) E2E Gate (M91-M94)", () => {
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
        displayName: "M9b Dogfood Admin",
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

  test("M91: Admin installs Contacts, Sales, Inventory, and Accounting from Starter Gallery on /builder/packages", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await loginAsAdmin(page);
    await page.goto("/builder/packages");

    await expect(page.getByTestId("starter-apps-card")).toBeVisible();
    await expect(page.getByTestId("starter-app-inventory")).toBeVisible();
    await expect(page.getByTestId("starter-app-accounting")).toBeVisible();

    await installStarterFromGallery(page, "contacts");
    await installStarterFromGallery(page, "products");
    await installStarterFromGallery(page, "sales");
    await installStarterFromGallery(page, "accounting");
    await installStarterFromGallery(page, "inventory");
  });

  test("M92: Inventory flow: create Warehouse & Stock Move (receipt), complete move, verify Stock Level, run Adjust Stock wizard, and check Inventory Overview", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const prodRes = await request.post(`${API_BASE}/data/sales/product`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        sku: `INV-SKU-${suffix}`,
        name: `Sensor Module ${suffix}`,
        category: "hardware",
        unit_price: "250.00",
        tax_rate: "14.00",
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;
    const productName = `Sensor Module ${suffix}`;

    await loginAsAdmin(page);

    // Create Warehouse via UI
    await page.goto("/c/MAIN/apps/inventory/warehouse/new");
    await page.locator("#field-code").fill(`WH-${suffix}`);
    await page.locator("#field-name").fill(`Giza Hub ${suffix}`);
    await page.locator("#field-city").fill("Giza");
    await page.getByTestId("save-record-btn").click();
    await expect(page).toHaveURL(/\/c\/MAIN\/apps\/inventory\/warehouse\/(?!new)[0-9a-f-]+/, {
      timeout: 15_000,
    });
    const warehouseId = page.url().split("/").pop() ?? "";
    const warehouseName = `Giza Hub ${suffix}`;

    // Create Stock Move (receipt of 15) via UI
    await page.goto("/c/MAIN/apps/inventory/stock_move/new");
    await page.getByTestId("pill-move_type-receipt").click();
    await page.locator("#field-product_id").fill(productName);
    await expect(page.getByTestId(`relation-option-${productId}`)).toBeVisible({ timeout: 10_000 });
    await page.getByTestId(`relation-option-${productId}`).click();

    await page.locator("#field-warehouse_id").fill(warehouseName);
    await expect(page.getByTestId(`relation-option-${warehouseId}`)).toBeVisible({
      timeout: 10_000,
    });
    await page.getByTestId(`relation-option-${warehouseId}`).click();

    await page.locator("#field-quantity").fill("15");
    await page.locator("#field-move_date").fill("2026-12-03");
    await page.getByTestId("save-record-btn").click();

    await expect(page).toHaveURL(/\/c\/MAIN\/apps\/inventory\/stock_move\/(?!new)[0-9a-f-]+/, {
      timeout: 15_000,
    });
    await expect(page.locator("#field-move_number")).toHaveValue(/^MOV-\d{4}-\d{4}$/, {
      timeout: 10_000,
    });

    // Complete Move (draft -> done)
    await page.getByRole("button", { name: "Complete Move" }).click();
    await expect(page.getByTestId("workflow-status-bar")).toContainText(/Done/i, {
      timeout: 10_000,
    });

    // Open Stock Levels and run Adjust Stock wizard
    await page.goto("/c/MAIN/apps/inventory/stock_level");
    await expect(page.getByText(productName)).toBeVisible({ timeout: 10_000 });
    await page.getByText(productName).first().click();
    await expect(page).toHaveURL(/\/c\/MAIN\/apps\/inventory\/stock_level\/[0-9a-f-]+/);
    await expect(page.locator("#field-qty_on_hand")).toHaveValue("15", { timeout: 10_000 });

    await page.getByRole("button", { name: "Adjust Stock" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/New Quantity on Hand/i).fill("20");
    await dialog.getByLabel(/Adjustment Reason/i).fill("Physical count verification");
    await dialog.getByRole("button", { name: "Apply Adjustment" }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await expect(page.locator("#field-qty_on_hand")).toHaveValue("20", { timeout: 10_000 });

    // Check Inventory Overview Dashboard
    await page.goto("/c/MAIN/dashboards");
    const invDashBtn = page.getByRole("button", { name: "Inventory Overview" });
    await expect(invDashBtn).toBeVisible({ timeout: 10_000 });
    await invDashBtn.click();
    await expect(page.getByRole("heading", { name: "Total Units on Hand" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("heading", { name: "Stock by Warehouse" })).toBeVisible();
  });

  test("M93: Accounting flow: balanced Journal Entry post, Invoice 14% VAT field_change, Record Payment wizard, Mark Paid, Tax Invoice print, and Dashboard", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    // Seed Contact + GL Accounts + balanced Journal Entry via API, then post JE in UI
    const conRes = await request.post(`${API_BASE}/data/contacts/contact`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { full_name: `Salma Adel ${suffix}`, email: `salma-${suffix}@example.com` },
    });
    expect(conRes.status()).toBe(201);
    const contactId = ((await conRes.json()) as { data: { id: string } }).data.id;
    const contactName = `Salma Adel ${suffix}`;

    const gl1 = await request.post(`${API_BASE}/data/accounting/gl_account`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { code: `101-${suffix}`, name: "Cash E2E", account_type: "asset" },
    });
    expect(gl1.status()).toBe(201);
    const gl1Id = ((await gl1.json()) as { data: { id: string } }).data.id;

    const gl2 = await request.post(`${API_BASE}/data/accounting/gl_account`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { code: `401-${suffix}`, name: "Revenue E2E", account_type: "revenue" },
    });
    expect(gl2.status()).toBe(201);
    const gl2Id = ((await gl2.json()) as { data: { id: string } }).data.id;

    const jeRes = await request.post(`${API_BASE}/data/accounting/journal_entry`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { entry_date: "2026-12-03", reference: `JE-E2E-${suffix}` },
    });
    expect(jeRes.status()).toBe(201);
    const jeId = ((await jeRes.json()) as { data: { id: string } }).data.id;

    await request.post(`${API_BASE}/data/accounting/journal_line`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        entry_id: jeId,
        account_id: gl1Id,
        description: "Cash debit",
        debit: "500.00",
        credit: "0.00",
      },
    });
    await request.post(`${API_BASE}/data/accounting/journal_line`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        entry_id: jeId,
        account_id: gl2Id,
        description: "Revenue credit",
        debit: "0.00",
        credit: "500.00",
      },
    });

    await loginAsAdmin(page);

    // Post Journal Entry in UI
    await page.goto(`/c/MAIN/apps/accounting/journal_entry/${jeId}`);
    await page.getByRole("button", { name: "Post Entry" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Confirm/i })
      .click();
    await expect(page.locator("#field-total_debit")).toHaveValue("500.00", { timeout: 10_000 });
    await expect(page.getByTestId("workflow-status-bar")).toContainText(/Posted/i);

    // Create Invoice in UI with live 14% VAT field_change
    await page.goto("/c/MAIN/apps/accounting/invoice/new");
    await page.locator("#field-customer_id").fill(contactName);
    await expect(page.getByTestId(`relation-option-${contactId}`)).toBeVisible({ timeout: 10_000 });
    await page.getByTestId(`relation-option-${contactId}`).click();

    await page.locator("#field-invoice_date").fill("2026-12-03");
    await page.locator("#field-due_date").fill("2026-12-31");
    await page.locator("#field-subtotal").fill("1000.00");
    await page.locator("#field-subtotal").blur();

    await expect(page.locator("#field-tax_amount")).toHaveValue("140.00", { timeout: 10_000 });
    await expect(page.locator("#field-total")).toHaveValue("1140.00", { timeout: 10_000 });
    await expect(page.locator("#field-balance_due")).toHaveValue("1140.00", { timeout: 10_000 });

    await page.getByTestId("save-record-btn").click();
    await expect(page).toHaveURL(/\/c\/MAIN\/apps\/accounting\/invoice\/(?!new)[0-9a-f-]+/, {
      timeout: 15_000,
    });
    createdInvoiceId = page.url().split("/").pop() ?? "";
    await expect(page.locator("#field-invoice_number")).toHaveValue(/^INV-\d{4}-\d{4}$/, {
      timeout: 10_000,
    });
    createdInvoiceNumber = await page.locator("#field-invoice_number").inputValue();

    // Post Invoice
    await page.getByRole("button", { name: "Post Invoice" }).click();
    await expect(page.getByRole("button", { name: "Record Payment" })).toBeVisible({
      timeout: 10_000,
    });

    // Record full payment via wizard
    await page.getByRole("button", { name: "Record Payment" }).click();
    const payDialog = page.getByRole("dialog");
    await expect(payDialog).toBeVisible();
    await payDialog.getByLabel(/Reference/i).fill("WIRE-E2E");
    await payDialog.getByRole("button", { name: "Record Payment" }).click();
    await expect(payDialog).toBeHidden({ timeout: 10_000 });
    await expect(page.locator("#field-balance_due")).toHaveValue("0.00", { timeout: 10_000 });

    // Mark Paid
    await page.getByRole("button", { name: "Mark Paid" }).click();
    await expect(page.getByTestId("workflow-status-bar")).toContainText(/Paid/i, {
      timeout: 10_000,
    });

    // Print Preview (tax_invoice)
    await page.getByTestId("record-print-menu-btn").click();
    await page.getByTestId("print-preview-html-tax_invoice").click();
    const frame = page.frameLocator('[data-testid="record-print-preview-iframe"]');
    await expect(frame.locator("body")).toContainText(createdInvoiceNumber, { timeout: 10_000 });
    await expect(frame.locator("body")).toContainText("فاتورة ضريبية");
    await expect(frame.locator("body")).toContainText("1140.00");
    await page.getByRole("button", { name: "Close" }).first().click();

    // Accounting Overview Dashboard
    await page.goto("/c/MAIN/dashboards");
    const accDashBtn = page.getByRole("button", { name: "Accounting Overview" });
    await expect(accDashBtn).toBeVisible({ timeout: 10_000 });
    await accDashBtn.click();
    await expect(page.getByRole("heading", { name: "Total Invoiced" })).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("heading", { name: "Total Collected" })).toBeVisible();
  });

  test("M94: WCAG AA accessibility audit on Inventory & Accounting views in EN LTR and AR RTL", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await loginAsAdmin(page);

    try {
      // EN LTR
      await page.goto("/c/MAIN/apps/inventory/stock_move");
      await expect(page.getByRole("heading", { name: "Stock Moves" })).toBeVisible({
        timeout: 10_000,
      });
      const enInvAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(enInvAxe.violations).toEqual([]);

      await page.goto(`/c/MAIN/apps/accounting/invoice/${createdInvoiceId}`);
      await expect(page.locator("#field-invoice_number")).toHaveValue(createdInvoiceNumber, {
        timeout: 10_000,
      });
      const enAccAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(enAccAxe.violations).toEqual([]);

      // AR RTL
      await page.evaluate(() => localStorage.setItem("erp:lang", "ar"));
      await page.goto("/c/MAIN/apps/inventory/stock_move");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const arInvAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(arInvAxe.violations).toEqual([]);

      await page.goto(`/c/MAIN/apps/accounting/invoice/${createdInvoiceId}`);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const arAccAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(arAccAxe.violations).toEqual([]);
    } finally {
      await page.evaluate(() => localStorage.setItem("erp:lang", "en"));
    }
  });
});
