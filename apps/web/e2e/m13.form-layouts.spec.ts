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
const adminPassword = "m13-e2e-password-123";
let appApiName = "";

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M13 Form Layout Engine, Widgets & Styling E2E (F20–F25)", () => {
  let companyId = "";
  let appId = "";
  let customerModelId = "";

  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    adminEmail = `m13-e2e-${runTag}@example.com`;
    appApiName = `m13_e2e_${runTag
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
        displayName: "M13 E2E Admin",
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
      data: { apiName: appApiName, label: `M13 App ${runTag}` },
    });
    expect(appRes.status()).toBe(201);
    appId = ((await appRes.json()) as { id: string }).id;

    const custRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(custRes.status()).toBe(201);
    customerModelId = ((await custRes.json()) as { id: string }).id;

    const ticketRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "ticket",
        label: "Ticket",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "notes",
            label: "Notes",
            type: "text",
            config: { widget: "richtext", displayStyle: { width: "full", height: "tall" } },
          },
          {
            apiName: "active",
            label: "Active",
            type: "boolean",
            config: { widget: "switch" },
          },
          {
            apiName: "priority",
            label: "Priority",
            type: "select",
            config: {
              widget: "pills",
              options: [
                { value: "low", label: "Low" },
                { value: "high", label: "High" },
              ],
            },
          },
          {
            apiName: "customer",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: customerModelId, onDelete: "restrict" },
          },
          { apiName: "extra", label: "Extra Info", type: "text" },
        ],
      },
    });
    expect(ticketRes.status()).toBe(201);
  });

  test("F20: Builder E2E: configure widget + displayStyle and build Header + collapsible Section + Tabs in FormLayoutBuilderCard", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/builder/apps/${appApiName}/models/ticket`);
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("form-layout-builder-card")).toBeVisible();

    // Configure title field displayStyle (full width + hero fontSize) via FieldEditorDialog
    await page.getByTestId("model-workbench-tab-fields").click();
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-title").click();
    await expect(page.getByTestId("field-editor-widget")).toBeVisible();
    await page.getByTestId("field-editor-style-width").selectOption("full");
    await page.getByTestId("field-editor-style-fontsize").selectOption("hero");
    await page.getByTestId("field-editor-save").click();

    // Apply staged model change so FormLayoutBuilderCard is enabled
    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("form-layout-builder-card")).toBeVisible();

    // Add title to Header band
    const headerSelect = page.getByTestId("layout-header-field-select");
    const titleOpt = headerSelect.locator("option", { hasText: "Title" });
    const titleVal = await titleOpt.getAttribute("value");
    if (!titleVal) throw new Error("Title option not found");
    await headerSelect.selectOption(titleVal);
    await page.getByTestId("layout-header-add-btn").click();

    // Add collapsible Section "Details" with Notes
    await page.getByTestId("new-section-title-input").fill("Details");
    await page.getByTestId("add-layout-section-btn").click();
    const secSelect = page.getByTestId("layout-section-field-select-0");
    const notesVal = await secSelect.locator("option", { hasText: "Notes" }).getAttribute("value");
    if (!notesVal) throw new Error("Notes option not found");
    await secSelect.selectOption(notesVal);
    await page.getByTestId("layout-section-add-btn-0").click();

    // Add Tab "Classification" with Priority & Active
    await page.getByTestId("new-tab-title-input").fill("Classification");
    await page.getByTestId("add-layout-tab-btn").click();
    const tabSelect = page.getByTestId("layout-tab-field-select-0");
    const prioVal = await tabSelect
      .locator("option", { hasText: "Priority" })
      .getAttribute("value");
    if (!prioVal) throw new Error("Priority option not found");
    await tabSelect.selectOption(prioVal);
    await page.getByTestId("layout-tab-add-btn-0").click();

    const activeVal = await tabSelect
      .locator("option", { hasText: "Active" })
      .getAttribute("value");
    if (!activeVal) throw new Error("Active option not found");
    await tabSelect.selectOption(activeVal);
    await page.getByTestId("layout-tab-add-btn-0").click();

    // Save layout
    await page.getByTestId("save-form-layout-btn").click();
    await expect(page.getByText("Form layout saved.")).toBeVisible();
  });

  test("F21: Record Form E2E: Header, collapsible Section, and Tabs render with custom field styles and unplaced fields appear in Other fields", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);

    await expect(page.getByTestId("form-layout-header")).toBeVisible();
    await expect(page.getByTestId("form-layout-header").getByTestId("widget-title")).toHaveClass(
      /text-2xl/,
    );

    // Collapsible section
    const sectionToggle = page.locator('[data-testid^="form-section-toggle-"]').first();
    await expect(sectionToggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("widget-notes")).toBeVisible();
    await sectionToggle.click();
    await expect(sectionToggle).toHaveAttribute("aria-expanded", "false");
    await sectionToggle.click();

    // Tabs + Switch & Pills widgets
    await expect(page.getByTestId("form-layout-tabs")).toBeVisible();
    await page.getByTestId("pill-priority-high").click();
    await expect(page.getByTestId("pill-priority-high")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("widget-active").click();
    await expect(page.getByTestId("widget-active")).toHaveAttribute("aria-checked", "true");

    // Other fields fallback
    await expect(page.getByTestId("form-layout-other")).toBeVisible();
    await expect(
      page.getByTestId("form-layout-other").getByTestId("field-container-extra"),
    ).toBeVisible();
  });

  test("F22: Save & New E2E: creates a record, shows toast, resets the form cleanly, and stays on /new", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);

    await page.getByTestId("widget-title").fill("First Rapid Ticket");
    await page.getByTestId("save-and-new-btn").click();

    await expect(page.getByText("Record created.")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/ticket/new$`));
    await expect(page.getByTestId("widget-title")).toHaveValue("");

    await page.getByTestId("widget-title").fill("Second Rapid Ticket");
    await page.getByTestId("save-record-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/ticket/[0-9a-f-]+$`));
  });

  test("F23: Inline Quick-Create E2E: creates a new target record via + Create new inside many_to_one picker and auto-selects it", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);

    const picker = page.getByTestId("widget-customer").getByRole("combobox");
    await picker.click();
    await picker.fill("Acme Quick");
    await page.getByTestId("quick-create-btn-customer").click();

    await expect(page.getByTestId("quick-create-modal-customer")).toBeVisible();
    await expect(page.getByTestId("quick-create-input-name")).toHaveValue("Acme Quick");
    await page.getByTestId("quick-create-submit-customer").click();

    await expect(page.getByTestId("quick-create-modal-customer")).not.toBeVisible();
    await expect(picker).toHaveValue("Acme Quick");
  });

  test("F24: Rich Text XSS E2E: submitting <script>/XSS payload via Rich Text renders sanitized output with zero script execution", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);

    await page.getByTestId("widget-title").fill("XSS Check Ticket");
    await page
      .getByTestId("richtext-input-notes")
      .fill(
        '<p>Hello <strong>Safe</strong></p><script>window.__xssHit=1</script><img src=x onerror="window.__xssHit=2">',
      );
    await page.getByTestId("save-record-btn").click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApiName}/ticket/[0-9a-f-]+$`));
    await page.getByTestId("richtext-tab-preview-notes").click();
    const preview = page.getByTestId("richtext-preview-notes");
    await expect(preview).toContainText("Hello Safe");
    expect(await preview.innerHTML()).not.toContain("<script");
    expect(await preview.innerHTML()).not.toContain("onerror");

    const xssHit = await page.evaluate(() => (window as unknown as { __xssHit?: number }).__xssHit);
    expect(xssHit).toBeUndefined();
  });

  test("F25: WCAG AA Accessibility & RTL E2E: custom form layout + tabs + widgets pass @axe-core/playwright in both EN LTR and AR RTL", async ({
    page,
  }) => {
    await login(page, adminEmail, adminPassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/ticket/new`);
    await expect(page.getByTestId("form-layout-tabs")).toBeVisible();

    const enResults = await new AxeBuilder({ page }).analyze();
    expect(enResults.violations).toEqual([]);

    // Switch to Arabic RTL
    await page.evaluate(() => {
      localStorage.setItem("erp:lang", "ar");
    });
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("form-layout-tabs")).toBeVisible();

    const firstTab = page.locator('[data-testid^="form-tab-"]').first();
    await expect(firstTab).toHaveAttribute("aria-selected", "true");

    const arResults = await new AxeBuilder({ page }).analyze();
    expect(arResults.violations).toEqual([]);
  });
});
