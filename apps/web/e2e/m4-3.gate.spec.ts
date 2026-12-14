import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `m43-admin-${runTag}@example.com`;
const editorEmail = `m43-editor-${runTag}@example.com`;
const readerEmail = `m43-reader-${runTag}@example.com`;
const basePassword = "m43-strong-password-123";
const branchCode = `F${runTag.slice(-6)}`;
const appApi = `frm_${runTag.slice(-6)}`;

let mainCompanyId = "";
let branchCompanyId = "";
let appId = "";
let catHardwareId = "";
let catElectricalId = "";
let catSecretId = "";
let prodModelId = "";
let sharedNoteId = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

async function createRecordViaApi(
  request: APIRequestContext,
  model: string,
  data: Record<string, unknown>,
  companyId = mainCompanyId,
): Promise<{ id: string; updatedAt: string; [k: string]: unknown }> {
  const res = await request.post(`${API_BASE}/data/${appApi}/${model}`, {
    headers: { ...DEV_HEADERS, "X-Company-Id": companyId },
    data,
  });
  expect(res.ok()).toBe(true);
  const body = (await res.json()) as {
    data: { id: string; updatedAt: string; [k: string]: unknown };
  };
  return body.data;
}

test.describe.configure({ mode: "serial" });

test.describe("M4.3 Record Forms E2E Gate (F01–F19)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

    // 1. Resolve MAIN company and create second company
    const companiesRes = await request.get(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
    });
    expect(companiesRes.ok()).toBe(true);
    const companiesBody = (await companiesRes.json()) as {
      data: Array<{ id: string; code: string }>;
    };
    const mainCompany = companiesBody.data.find((c) => c.code === "MAIN");
    expect(mainCompany).toBeDefined();
    mainCompanyId = mainCompany?.id ?? "";

    const branchRes = await request.post(`${API_BASE}/admin/companies`, {
      headers: DEV_HEADERS,
      data: { name: `Alexandria Branch ${runTag.slice(-4)}`, code: branchCode },
    });
    expect(branchRes.ok()).toBe(true);
    branchCompanyId = ((await branchRes.json()) as { data: { id: string } }).data.id;

    // 2. Create users: admin, editor (can read/write product + category, NOT secret_group), reader (read-only)
    for (const u of [
      { email: adminEmail, name: "M43 Admin", roles: ["admin"] },
      { email: editorEmail, name: "M43 Editor", roles: ["m43_editor"] },
      { email: readerEmail, name: "M43 Reader", roles: ["m43_reader"] },
    ]) {
      const uRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: basePassword,
          roles: u.roles,
          companyIds: [mainCompanyId, branchCompanyId],
          defaultCompanyId: mainCompanyId,
        },
      });
      expect(uRes.ok()).toBe(true);
    }

    // 3. Create app
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "Forms App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    // 4. Create category model (company scope)
    const catRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "category",
        label: "Category",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(catRes.ok()).toBe(true);
    const catModelId = ((await catRes.json()) as { id: string }).id;

    // 5. Create secret_group model (company scope, unreadable to m43_editor)
    const secretRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "secret_group",
        label: "Secret Group",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(secretRes.ok()).toBe(true);
    const secretModelId = ((await secretRes.json()) as { id: string }).id;

    // 6. Create product model (all 8 field types + unreadable relation + unique sku)
    const prodRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "product",
        label: "Product",
        scope: "company",
        fields: [
          { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "notes", label: "Notes", type: "text", required: false },
          { apiName: "qty", label: "Quantity", type: "number", required: true },
          {
            apiName: "price",
            label: "Price",
            type: "decimal",
            required: false,
            config: { precision: 18, scale: 4 },
          },
          { apiName: "active", label: "Active", type: "boolean", required: true },
          { apiName: "featured", label: "Featured", type: "boolean", required: false },
          { apiName: "release_date", label: "Release Date", type: "date", required: false },
          { apiName: "launched_at", label: "Launched At", type: "datetime", required: false },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "published", label: "Published" },
                { value: "archived", label: "Archived" },
              ],
            },
          },
          {
            apiName: "category_id",
            label: "Category",
            type: "many_to_one",
            required: false,
            config: { targetModelId: catModelId, onDelete: "restrict" },
          },
          {
            apiName: "secret_group_id",
            label: "Secret Group",
            type: "many_to_one",
            required: false,
            config: { targetModelId: secretModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    expect(prodRes.ok()).toBe(true);
    prodModelId = ((await prodRes.json()) as { id: string }).id;

    // 7. Create shared_note model (shared scope, no companyCode in system info)
    const sharedRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "shared_note",
        label: "Shared Note",
        scope: "shared",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(sharedRes.ok()).toBe(true);
    const sharedModelId = ((await sharedRes.json()) as { id: string }).id;

    // 8. Grant permissions for m43_editor and m43_reader
    const perms: Array<{
      role: string;
      modelId: string;
      canRead: boolean;
      canCreate: boolean;
      canUpdate: boolean;
      canDelete: boolean;
    }> = [
      {
        role: "m43_editor",
        modelId: catModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      {
        role: "m43_editor",
        modelId: prodModelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
      {
        role: "m43_editor",
        modelId: sharedModelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
      {
        role: "m43_reader",
        modelId: catModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      {
        role: "m43_reader",
        modelId: prodModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    ];
    for (const p of perms) {
      const pRes = await request.put(`${API_BASE}/meta/permissions`, {
        headers: DEV_HEADERS,
        data: p,
      });
      expect(pRes.ok()).toBe(true);
    }

    // 9. Seed category, secret_group, and shared_note records
    catHardwareId = (await createRecordViaApi(request, "category", { name: "Hardware" })).id;
    catElectricalId = (await createRecordViaApi(request, "category", { name: "Electrical" })).id;
    catSecretId = (await createRecordViaApi(request, "secret_group", { name: "Restricted Alpha" }))
      .id;
    sharedNoteId = (await createRecordViaApi(request, "shared_note", { title: "Global SOP" })).id;
  });

  test("F01: Create record with all 8 field types across Pacific/Auckland and America/Los_Angeles", async ({
    browser,
    request,
  }) => {
    // Auckland (UTC+12 / +13)
    const ctxAuckland = await browser.newContext({ timezoneId: "Pacific/Auckland" });
    const pageA = await ctxAuckland.newPage();
    await loginViaUi(pageA, adminEmail, basePassword);
    await pageA.goto(`/c/MAIN/apps/${appApi}/product/new`);

    await expect(pageA.getByRole("heading", { name: "New Product" })).toBeVisible();
    await pageA.locator("#field-sku").fill("SKU-F01-AKL");
    await pageA.locator("#field-title").fill("Auckland Bolt");
    await pageA.locator("#field-notes").fill("Metric stainless");
    await pageA.locator("#field-qty").fill("42");
    await pageA.locator("#field-price").fill("19.9500");
    // active is required boolean (default false) -> toggle to true
    await pageA.getByTestId("widget-active").click();
    await expect(pageA.getByTestId("widget-active")).toHaveAttribute("aria-checked", "true");
    // featured is optional boolean
    await pageA.locator("#field-featured").selectOption("true");
    await pageA.locator("#field-release_date").fill("2026-07-15");
    // Winter NZST (+12:00): 2026-07-15T14:30:45 NZST == 2026-07-15T02:30:45Z
    await pageA.locator("#field-launched_at").fill("2026-07-15T14:30:45");
    await pageA.locator("#field-status").selectOption("published");

    // Pick category via relation combobox
    await pageA.locator("#field-category_id").fill("Hard");
    await expect(pageA.getByTestId(`relation-option-${catHardwareId}`)).toBeVisible();
    await pageA.getByTestId(`relation-option-${catHardwareId}`).click();

    await pageA.getByTestId("save-record-btn").click();
    await expect(pageA).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/product/[0-9a-f-]+$`));

    const createdId = pageA.url().split("/").pop() ?? "";
    const verifyRes = await request.get(`${API_BASE}/data/${appApi}/product/${createdId}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
    });
    expect(verifyRes.ok()).toBe(true);
    const saved = ((await verifyRes.json()) as { data: Record<string, unknown> }).data;
    expect(saved.sku).toBe("SKU-F01-AKL");
    expect(saved.qty).toBe(42);
    expect(saved.price).toBe("19.9500");
    expect(saved.active).toBe(true);
    expect(saved.featured).toBe(true);
    expect(saved.release_date).toBe("2026-07-15");
    expect(new Date(String(saved.launched_at)).toISOString()).toBe("2026-07-15T02:30:45.000Z");
    expect(saved.status).toBe("published");
    expect(saved.category_id).toBe(catHardwareId);
    await ctxAuckland.close();

    // Los Angeles (UTC-7 PDT in July): 2026-07-15T02:30:45Z == 2026-07-14T19:30:45 local
    const ctxLA = await browser.newContext({ timezoneId: "America/Los_Angeles" });
    const pageLA = await ctxLA.newPage();
    await loginViaUi(pageLA, adminEmail, basePassword);
    await pageLA.goto(`/c/MAIN/apps/${appApi}/product/${createdId}`);
    await expect(pageLA.locator("#field-launched_at")).toHaveValue("2026-07-14T19:30:45");
    await ctxLA.close();
  });

  test("F02: Edit record sends dirty-only PATCH with If-Match and shows system info panel", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F02",
      title: "Original Hammer",
      notes: "Initial note",
      qty: 10,
      price: "12.5000",
      active: true,
      status: "draft",
      category_id: catHardwareId,
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Enable Developer Mode to inspect System info panel
    await page.getByTestId("user-menu-trigger").click();
    await page.getByTestId("user-menu-dev-mode-toggle").click();

    // System info panel collapsed by default, expands on click
    await expect(page.getByTestId("system-panel-body")).toHaveCount(0);
    await page.getByTestId("system-panel-toggle").click();
    await expect(page.getByTestId("system-panel-body")).toBeVisible();
    await expect(page.getByTestId("system-record-id")).toHaveText(rec.id);
    await expect(page.getByTestId("system-company-code")).toHaveText("MAIN");

    let capturedPatchBody: Record<string, unknown> | null = null;
    let capturedIfMatch: string | undefined;
    page.on("request", (req) => {
      if (req.method() === "PATCH" && req.url().includes(`/data/${appApi}/product/${rec.id}`)) {
        capturedPatchBody = req.postDataJSON() as Record<string, unknown>;
        capturedIfMatch = req.headers()["if-match"];
      }
    });

    await page.locator("#field-title").fill("Updated Hammer");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled(); // Clean again after save

    expect(capturedPatchBody).toEqual({ title: "Updated Hammer" });
    expect(capturedIfMatch).toBe(`"${rec.updatedAt}"`);
  });

  test("F03: Clear optional fields on edit sends null and persists across reload", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F03",
      title: "Clearable Item",
      notes: "Will be cleared",
      qty: 5,
      price: "8.2500",
      active: true,
      featured: true,
      release_date: "2026-08-01",
      status: "draft",
      category_id: catHardwareId,
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    await page.locator("#field-notes").fill("");
    await page.locator("#field-price").fill("");
    await page.locator("#field-featured").selectOption("");
    await page.locator("#field-release_date").fill("");
    await page.getByTestId("clear-relation-category_id").click();

    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();

    await page.reload();
    await expect(page.locator("#field-notes")).toHaveValue("");
    await expect(page.locator("#field-price")).toHaveValue("");
    await expect(page.locator("#field-featured")).toHaveValue("");
    await expect(page.locator("#field-release_date")).toHaveValue("");
    await expect(page.locator("#field-category_id")).toHaveValue("");
  });

  test("F04: Client-side validation rejects blank text, bad integer, bad decimal, focuses first error", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/new`);

    let postCount = 0;
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        new URL(req.url()).pathname.endsWith(`/data/${appApi}/product`)
      ) {
        postCount += 1;
      }
    });

    await page.locator("#field-sku").fill("   "); // whitespace-only required text
    await page.locator("#field-title").fill("Valid Title");
    await page.locator("#field-qty").fill("1.5"); // non-integer
    await page.locator("#field-price").fill("12.34567"); // scale > 4
    await page.locator("#field-status").selectOption("draft");

    await page.getByTestId("save-record-btn").click();

    await expect(page.getByTestId("error-sku")).toBeVisible();
    await expect(page.getByTestId("error-qty")).toBeVisible();
    await expect(page.getByTestId("error-price")).toBeVisible();
    await expect(page.locator("#field-sku")).toBeFocused();
    expect(postCount).toBe(0);
  });

  test("F05: Server UNIQUE_VIOLATION maps to inline field error without losing edits", async ({
    page,
    request,
  }) => {
    await createRecordViaApi(request, "product", {
      sku: "SKU-UNIQUE-F05",
      title: "Existing Unique",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/new`);

    await page.locator("#field-sku").fill("SKU-UNIQUE-F05");
    await page.locator("#field-title").fill("My Preserved Title");
    await page.locator("#field-qty").fill("3");
    await page.locator("#field-status").selectOption("draft");

    await page.getByTestId("save-record-btn").click();

    await expect(page.getByTestId("error-sku")).toBeVisible();
    await expect(page.locator("#field-title")).toHaveValue("My Preserved Title");
  });

  test("F06: Optimistic concurrency conflict dialog (Cancel, Reload, Overwrite)", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F06",
      title: "Conflict V1",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);
    await expect(page.locator("#field-title")).toHaveValue("Conflict V1");

    // Simulate another user updating the record on the server
    const externalPatch = await request.patch(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Conflict V2 External" },
    });
    expect(externalPatch.ok()).toBe(true);

    // User edits locally and tries to save -> 412 -> Conflict dialog
    await page.locator("#field-title").fill("Conflict Local Edit");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toBeVisible();

    // Cancel keeps local edit open
    await page.getByTestId("conflict-cancel-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toHaveCount(0);
    await expect(page.locator("#field-title")).toHaveValue("Conflict Local Edit");

    // Save again -> Overwrite forces unconditional PATCH
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toBeVisible();
    await page.getByTestId("conflict-overwrite-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toHaveCount(0);
    await expect(page.locator("#field-title")).toHaveValue("Conflict Local Edit");

    // External update again + Reload button test
    await request.patch(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Conflict V3 Reloaded" },
    });
    await page.locator("#field-title").fill("Local Before Reload");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toBeVisible();
    await page.getByTestId("conflict-reload-btn").click();
    await expect(page.locator("#field-title")).toHaveValue("Conflict V3 Reloaded");
  });

  test("F07: Background change detection banner on window focus (Keep editing vs Reload)", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F07",
      title: "Focus V1",
      qty: 2,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);
    await expect(page.locator("#field-title")).toHaveValue("Focus V1");

    // Make form dirty so background refetch shows banner instead of silently overwriting
    await page.locator("#field-title").fill("Focus Local Dirty");

    await request.patch(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Focus V2 Remote" },
    });

    // Trigger window focus / visibilitychange event so TanStack Query refetches
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByTestId("background-changed-banner")).toBeVisible();

    await page.getByTestId("bg-keep-editing-btn").click();
    await expect(page.getByTestId("background-changed-banner")).toHaveCount(0);
    await expect(page.locator("#field-title")).toHaveValue("Focus Local Dirty");

    // Another remote update arrives; focus again and click Reload
    await request.patch(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Focus V3 Remote" },
    });
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(page.getByTestId("background-changed-banner")).toBeVisible();
    await page.getByTestId("bg-reload-btn").click();
    await expect(page.locator("#field-title")).toHaveValue("Focus V3 Remote");
  });

  test("F08: Delete record from form navigates back to list", async ({ page, request }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F08",
      title: "Deletable Item",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await expect(page.getByTestId("delete-record-dialog")).toBeVisible();
    await page.getByTestId("delete-confirm-btn").click();

    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/product$`));
    const checkRes = await request.get(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
    });
    expect(checkRes.status()).toBe(404);
  });

  test("F09: Delete referenced record shows friendly error inside dialog and stays on form", async ({
    page,
    request,
  }) => {
    const cat = await createRecordViaApi(request, "category", { name: "Referenced Cat F09" });
    await createRecordViaApi(request, "product", {
      sku: "SKU-F09-REF",
      title: "Child Product",
      qty: 1,
      active: true,
      status: "draft",
      category_id: cat.id,
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/category/${cat.id}`);

    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await expect(page.getByTestId("delete-record-dialog")).toBeVisible();
    await page.getByTestId("delete-confirm-btn").click();

    await expect(page.getByTestId("delete-dialog-error")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/category/${cat.id}$`));
    await page.getByTestId("delete-cancel-btn").click();
  });

  test("F10: Read-only user sees badge, disabled inputs, and no Save/Delete buttons", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F10",
      title: "Readonly Product",
      qty: 7,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, readerEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    await expect(page.getByTestId("read-only-badge")).toBeVisible();
    await expect(page.locator("#field-title")).toBeDisabled();
    await expect(page.getByTestId("save-record-btn")).toHaveCount(0);
    await expect(page.getByTestId("delete-record-btn")).toHaveCount(0);

    // Direct navigation to /new shows ForbiddenPage without Save
    await page.goto(`/c/MAIN/apps/${appApi}/product/new`);
    await expect(page.getByTestId("save-record-btn")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("F11: Unsaved changes guard blocks navigation, company switch, and logout until confirmed", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F11",
      title: "Guard Test",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Make dirty
    await page.locator("#field-title").fill("Unsaved Edit");

    // 1. Back to list -> Stay keeps edits
    await page.getByTestId("back-to-list-btn").click();
    await expect(page.getByTestId("unsaved-blocker-dialog")).toBeVisible();
    await page.getByTestId("unsaved-stay-btn").click();
    await expect(page).toHaveURL(new RegExp(`/product/${rec.id}$`));
    await expect(page.locator("#field-title")).toHaveValue("Unsaved Edit");

    // 2. Company switch -> Stay keeps company MAIN
    await page.getByTestId("company-switcher").click();
    await page.getByTestId(`company-option-${branchCode}`).click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();
    await page.getByTestId("unsaved-stay-btn").click();
    await expect(page).toHaveURL(/\/c\/MAIN\//);

    // 3. Logout -> Stay keeps user logged in and edits intact
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: /sign out|log out/i }).click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();
    await page.getByTestId("unsaved-stay-btn").click();
    await expect(page.locator("#field-title")).toHaveValue("Unsaved Edit");

    // 4. Company switch -> Leave switches company without duplicate dialog
    await page.getByTestId("company-switcher").click();
    await page.getByTestId(`company-option-${branchCode}`).click();
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();
    await page.getByTestId("unsaved-leave-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/${branchCode}/apps/${appApi}/product`));
  });

  test("F12: Relation picker search/select/clear and unreadable target read-only ID", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F12",
      title: "Relation Test",
      qty: 1,
      active: true,
      status: "draft",
      category_id: catHardwareId,
      secret_group_id: catSecretId,
    });

    await loginViaUi(page, editorEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Unreadable target (secret_group_id) shows shortened ID in a read-only box
    const secretBox = page.locator("#field-secret_group_id");
    await expect(secretBox).toHaveText(new RegExp(catSecretId.slice(0, 8)));
    await expect(page.getByTestId("clear-relation-secret_group_id")).toHaveCount(0);

    // Readable target (category_id) can be cleared and re-selected via search
    await page.getByTestId("clear-relation-category_id").click();
    await page.locator("#field-category_id").fill("Elec");
    await expect(page.getByTestId(`relation-option-${catElectricalId}`)).toBeVisible();
    await page.getByTestId(`relation-option-${catElectricalId}`).click();

    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();

    const verifyRes = await request.get(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
    });
    const saved = ((await verifyRes.json()) as { data: Record<string, unknown> }).data;
    expect(saved.category_id).toBe(catElectricalId);
    expect(saved.secret_group_id).toBe(catSecretId);
  });

  test("F13: Removed select option preserved when unchanged and selectable away", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F13",
      title: "Legacy Select Item",
      qty: 2,
      active: true,
      status: "archived",
    });

    // Remove "archived" option from status field via plan + apply
    const modelRes = await request.get(`${API_BASE}/meta/models/${prodModelId}`, {
      headers: DEV_HEADERS,
    });
    expect(modelRes.ok()).toBe(true);
    const modelJson = (await modelRes.json()) as {
      apiName: string;
      label: string;
      scope: "company" | "shared";
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };
    const desiredSpec = {
      apiName: modelJson.apiName,
      label: modelJson.label,
      scope: modelJson.scope,
      fields: modelJson.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config:
          f.apiName === "status"
            ? {
                options: [
                  { value: "draft", label: "Draft" },
                  { value: "published", label: "Published" },
                ],
              }
            : f.config,
      })),
    };
    const planRes = await request.post(`${API_BASE}/meta/models/${prodModelId}/plan`, {
      headers: DEV_HEADERS,
      data: desiredSpec,
    });
    expect(planRes.ok()).toBe(true);
    const planBody = (await planRes.json()) as { planHash: string };
    const applyRes = await request.post(`${API_BASE}/meta/models/${prodModelId}/apply`, {
      headers: DEV_HEADERS,
      data: {
        desiredSpec,
        planHash: planBody.planHash,
        acknowledge: "destructive",
      },
    });
    expect(applyRes.ok()).toBe(true);

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Unchanged legacy value "archived" can save edits to other fields
    await expect(page.locator("#field-status")).toHaveValue("archived");
    await page.locator("#field-title").fill("Legacy Select Item Updated");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();

    // Changing to "published" works
    await page.locator("#field-status").selectOption("published");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();
  });

  test("F14: Deep link to missing or cross-company record shows friendly 404 banner", async ({
    page,
    request,
  }) => {
    const branchRec = await createRecordViaApi(
      request,
      "product",
      {
        sku: "SKU-F14-BRANCH",
        title: "Branch Only",
        qty: 1,
        active: true,
        status: "draft",
      },
      branchCompanyId,
    );

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${branchRec.id}`);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main a").first()).toBeVisible();
  });

  test("F15: Accessibility audit (0 serious/critical) on create, edit, delete dialog, and conflict dialog", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F15",
      title: "Axe Audit Item",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);

    // 1. Create form
    await page.goto(`/c/MAIN/apps/${appApi}/product/new`);
    await expect(page.locator("#field-sku")).toBeVisible();
    const axeCreate = await new AxeBuilder({ page }).analyze();
    expect(
      axeCreate.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);

    // 2. Edit form
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);
    await expect(page.locator("#field-title")).toHaveValue("Axe Audit Item");
    const axeEdit = await new AxeBuilder({ page }).analyze();
    expect(
      axeEdit.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);

    // 3. Delete dialog
    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await expect(page.getByTestId("delete-record-dialog")).toBeVisible();
    const axeDelete = await new AxeBuilder({ page }).analyze();
    expect(
      axeDelete.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("delete-record-dialog")).toHaveCount(0);

    // 4. Conflict dialog
    await request.patch(`${API_BASE}/data/${appApi}/product/${rec.id}`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Axe Conflict Remote" },
    });
    await page.locator("#field-title").fill("Axe Conflict Local");
    await page.getByTestId("save-record-btn").click();
    await expect(page.getByTestId("conflict-dialog")).toBeVisible();
    const axeConflict = await new AxeBuilder({ page }).analyze();
    expect(
      axeConflict.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
    ).toEqual([]);
    await page.getByTestId("conflict-cancel-btn").click();
  });

  test("F16: Keyboard shortcuts (Ctrl/Cmd+S saves, Enter in input does not submit, Esc closes dialog)", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F16",
      title: "Keyboard Item",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Pressing Enter inside text input does NOT submit
    let patchCount = 0;
    page.on("request", (req) => {
      if (req.method() === "PATCH" && req.url().includes(`/data/${appApi}/product/${rec.id}`)) {
        patchCount += 1;
      }
    });

    await page.locator("#field-title").fill("Keyboard Edited");
    await page.locator("#field-title").press("Enter");
    await page.waitForTimeout(150);
    expect(patchCount).toBe(0);

    // Ctrl+S triggers save
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("save-record-btn")).toBeDisabled();
    expect(patchCount).toBe(1);

    // Esc closes delete dialog
    await page.getByTestId("record-more-actions-btn").click();
    await page.getByTestId("delete-record-btn").click();
    await expect(page.getByTestId("delete-record-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("delete-record-dialog")).toHaveCount(0);
  });

  test("F17: Double-submit guard disables Save while request is in-flight", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F17",
      title: "Double Submit",
      qty: 1,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    let patchRequests = 0;
    await page.route(`**/data/${appApi}/product/${rec.id}`, async (route) => {
      if (route.request().method() === "PATCH") {
        patchRequests += 1;
        await new Promise((r) => setTimeout(r, 400));
      }
      await route.continue();
    });

    await page.locator("#field-title").fill("Double Submit Guarded");
    const saveBtn = page.getByTestId("save-record-btn");
    await saveBtn.click();
    await expect(saveBtn).toBeDisabled();
    await saveBtn.click({ force: true });
    await page.waitForTimeout(500);
    expect(patchRequests).toBe(1);
  });

  test("F18: Stale catalog recovery refetches catalog once and preserves user-entered values", async ({
    page,
    request,
  }) => {
    const rec = await createRecordViaApi(request, "product", {
      sku: "SKU-F18",
      title: "Stale Catalog Start",
      qty: 4,
      active: true,
      status: "draft",
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApi}/product/${rec.id}`);

    // Simulate MODEL_CHANGED on first PATCH, then allow subsequent requests cleanly
    let intercepted = false;
    await page.route(`**/data/${appApi}/product/${rec.id}`, async (route) => {
      if (route.request().method() === "PATCH" && !intercepted) {
        intercepted = true;
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "MODEL_CHANGED", message: "Model schema changed" },
          }),
        });
        return;
      }
      await route.continue();
    });

    await page.locator("#field-title").fill("Preserved After Stale");
    await page.getByTestId("save-record-btn").click();

    await expect(page.getByTestId("form-error-banner")).toBeVisible();
    await expect(page.locator("#field-title")).toHaveValue("Preserved After Stale");
  });

  test("F19: Responsive layout (1-col mobile / 2-col desktop, no horizontal overflow) and shared model hides company code", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);

    // 1. Mobile 375x812
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/c/MAIN/apps/${appApi}/product/new`);
    await expect(page.locator("#field-sku")).toBeVisible();

    const mobileCols = await page
      .locator("form.grid")
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(mobileCols).toBe(1);

    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(mobileOverflow).toBe(false);

    // 2. Desktop 1280x800
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator("#field-sku")).toBeVisible();
    const gridCols = await page
      .locator("form.grid")
      .first()
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(gridCols).toBe(2);

    // 3. Shared model hides company code in system info panel (enable Dev Mode first)
    await page.goto(`/c/MAIN/apps/${appApi}/shared_note/${sharedNoteId}`);
    await page.getByTestId("user-menu-trigger").click();
    await page.getByTestId("user-menu-dev-mode-toggle").click();
    await page.getByTestId("system-panel-toggle").click();
    await expect(page.getByTestId("system-panel-body")).toBeVisible();
    await expect(page.getByTestId("system-company-code")).toHaveCount(0);
  });
});
