import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

let runTag = "";
let mainCompanyId = "";
let appId = "";
let appApiName = "";
let adminEmail = "";
let secondAdminEmail = "";
let viewerEmail = "";
let viewerRole = "";
const basePassword = "m44c-strong-password-123";

let productsModelId = "";
const productFields: Record<string, string> = {};
function pf(apiName: string): string {
  const id = productFields[apiName];
  expect(id).toBeTruthy();
  return id ?? "";
}
let product1Id = "";
let product2Id = "";

let ordersModelId = "";
let wideModelId = "";
const wideFields: Record<string, string> = {};

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\//);
}

async function getTableColumnOrder(page: Page): Promise<string[]> {
  return page
    .locator("thead th[data-column-id]")
    .evaluateAll((ths) => ths.map((th) => th.getAttribute("data-column-id") ?? ""));
}

test.describe.configure({ mode: "serial" });

test.describe("M4.4c Model Settings E2E Gate (Q01–Q10)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);
    runTag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    appApiName = `m44c_app_${runTag}`;
    adminEmail = `m44c-admin1-${runTag}@example.com`;
    secondAdminEmail = `m44c-admin2-${runTag}@example.com`;
    viewerRole = `m44c_viewer_${runTag}`;
    viewerEmail = `m44c-viewer-${runTag}@example.com`;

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

    for (const u of [
      { email: adminEmail, name: "M44c Admin 1", roles: ["admin"] },
      { email: secondAdminEmail, name: "M44c Admin 2", roles: ["admin"] },
      { email: viewerEmail, name: "M44c Viewer", roles: [viewerRole] },
    ]) {
      const userRes = await request.post(`${API_BASE}/admin/users`, {
        headers: DEV_HEADERS,
        data: {
          email: u.email,
          displayName: u.name,
          password: basePassword,
          roles: u.roles,
          companyIds: [mainCompanyId],
          defaultCompanyId: mainCompanyId,
        },
      });
      expect(userRes.ok()).toBe(true);
    }

    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApiName, label: "M44c Store App" },
    });
    expect(appRes.ok()).toBe(true);
    appId = ((await appRes.json()) as { id: string }).id;

    // 1. Products model (target of many_to_one & settings subject)
    const prodRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "products",
        label: "Product",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true, unique: false },
          { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
          { apiName: "category", label: "Category", type: "text", required: false, unique: false },
          {
            apiName: "price",
            label: "Price",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 12, scale: 2 },
          },
          { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
        ],
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodBody = (await prodRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    productsModelId = prodBody.id;
    for (const f of prodBody.fields) {
      productFields[f.apiName] = f.id;
    }

    // Seed 2 products
    const p1Res = await request.post(`${API_BASE}/data/${appApiName}/products`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        name: "Widget Alpha",
        sku: "SKU-100",
        category: "Hardware",
        price: "19.99",
        active: true,
      },
    });
    expect(p1Res.ok()).toBe(true);
    product1Id = ((await p1Res.json()) as { data: { id: string } }).data.id;
    expect(product1Id).toBeTruthy();

    const p2Res = await request.post(`${API_BASE}/data/${appApiName}/products`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: {
        name: "Gadget Beta",
        sku: "SKU-200",
        category: "Software",
        price: "49.50",
        active: false,
      },
    });
    expect(p2Res.ok()).toBe(true);
    product2Id = ((await p2Res.json()) as { data: { id: string } }).data.id;
    expect(product2Id).toBeTruthy();

    // 2. Orders model referencing products
    const ordRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "orders",
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: false },
          {
            apiName: "product",
            label: "Product",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: productsModelId, onDelete: "set_null" },
          },
          {
            apiName: "quantity",
            label: "Quantity",
            type: "number",
            required: false,
            unique: false,
          },
        ],
      },
    });
    expect(ordRes.ok()).toBe(true);
    ordersModelId = ((await ordRes.json()) as { id: string }).id;

    const o1Res = await request.post(`${API_BASE}/data/${appApiName}/orders`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { code: "ORD-001", product: product1Id, quantity: 3 },
    });
    expect(o1Res.ok()).toBe(true);

    // 3. Wide items model with 13 text fields (for mobile >8 test & Q06 13-col limit)
    const wideCols = Array.from({ length: 13 }, (_, idx) => ({
      apiName: `col_${String(idx + 1).padStart(2, "0")}`,
      label: `Col ${String(idx + 1).padStart(2, "0")}`,
      type: "text",
      required: false,
      unique: false,
    }));
    const wideRes = await request.post(`${API_BASE}/meta/apps/${appId}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "wide_items",
        label: "Wide Item",
        scope: "company",
        fields: wideCols,
      },
    });
    expect(wideRes.ok()).toBe(true);
    const wideBody = (await wideRes.json()) as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    wideModelId = wideBody.id;
    for (const f of wideBody.fields) {
      wideFields[f.apiName] = f.id;
    }

    const w1Res = await request.post(`${API_BASE}/data/${appApiName}/wide_items`, {
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      data: { col_01: "Row 1", col_02: "Two", col_10: "Ten" },
    });
    expect(w1Res.ok()).toBe(true);

    // Grant read-only permissions on all 3 models to viewerRole
    for (const mId of [productsModelId, ordersModelId, wideModelId]) {
      const permRes = await request.put(`${API_BASE}/meta/permissions`, {
        headers: DEV_HEADERS,
        data: {
          role: viewerRole,
          modelId: mId,
          canRead: true,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        },
      });
      expect(permRes.ok()).toBe(true);
    }
  });

  test("Q01: Settings panel is visible only to admins, previews automatic choice, and disables during pending Edit structure", async ({
    browser,
    page,
  }) => {
    // 1. Non-admin viewer cannot access Builder settings page
    const viewerCtx = await browser.newContext();
    const viewerPage = await viewerCtx.newPage();
    try {
      await loginViaUi(viewerPage, viewerEmail, basePassword);
      await viewerPage.goto(`/builder/apps/${appApiName}/models/products`);
      await expect(viewerPage.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(viewerPage.getByTestId("model-settings-panel")).toHaveCount(0);
    } finally {
      await viewerCtx.close();
    }

    // 2. Admin sees panel, automatic preview, and Edit structure disable guard
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("model-settings-panel")).toBeVisible();
    await expect(page.getByTestId("settings-display-field").locator('option[value=""]')).toHaveText(
      "Automatic (currently: Name)",
    );
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // Add a pending change in Edit structure -> panel disables with notice
    await page.getByTestId("model-workbench-tab-fields").click();
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("edit-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Temp Tag");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("settings-disabled-notice")).toBeVisible();
    await expect(page.getByTestId("settings-display-field")).toBeDisabled();
    await expect(page.getByTestId("settings-col-check-name")).toBeDisabled();
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // Discard pending changes -> panel unlocks cleanly
    await page.getByTestId("model-workbench-tab-fields").click();
    await page.getByTestId("discard-all-btn").click();
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("settings-disabled-notice")).toHaveCount(0);
    await expect(page.getByTestId("settings-display-field")).toBeEnabled();
  });

  test("Q02: Changing displayField in Builder updates relation column, filter picker, and form picker without full page reload", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);

    // 1. Automatic display field starts on "name" -> shows "Widget Alpha"
    await page.goto(`/c/MAIN/apps/${appApiName}/orders`);
    await expect(page.getByRole("heading", { name: "Order", exact: true })).toBeVisible();
    await expect(page.getByTestId("record-row").first()).toContainText("Widget Alpha");

    await page.getByTestId("toggle-filter-builder").click();
    await page.getByTestId("filter-field-select").selectOption("product");
    await expect(page.getByTestId("filter-value-input")).toContainText("Widget Alpha");

    await page.getByTestId("new-record-btn").click();
    await expect(page).toHaveURL(`/c/MAIN/apps/${appApiName}/orders/new`);
    await page.locator("#field-product").click();
    await expect(page.getByTestId(`relation-option-${product1Id}`)).toContainText("Widget Alpha");

    // Plant marker on window to prove full SPA round-trip without page reload
    await page.evaluate(() => {
      (window as unknown as Record<string, boolean>).__m44cNoReload = true;
    });

    // 2. Navigate SPA to Builder -> Products -> change Display field to SKU and Save
    await page.getByTestId("back-to-list-btn").click();
    await page.locator('a[href="/builder"]').click();
    await page.getByTestId(`app-card-${appApiName}`).click();
    await page.getByTestId("model-card-products").click();
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("model-settings-panel")).toBeVisible();

    await page.getByTestId("settings-display-field").selectOption(pf("sku"));
    await expect(page.getByTestId("save-settings-btn")).toBeEnabled();
    await page.getByTestId("save-settings-btn").click();
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // 3. Navigate SPA back to Orders -> updated immediately without reload
    await page.getByTestId("open-in-app-btn").click();
    await page.locator(`a[href="/c/MAIN/apps/${appApiName}/orders"]`).click();
    await expect(page).toHaveURL(`/c/MAIN/apps/${appApiName}/orders`);

    const stayedInSpa = await page.evaluate(
      () => (window as unknown as Record<string, boolean>).__m44cNoReload === true,
    );
    expect(stayedInSpa).toBe(true);

    await expect(page.getByTestId("record-row").first()).toContainText("SKU-100");
    await expect(page.getByTestId("record-row").first()).not.toContainText("Widget Alpha");

    await page.getByTestId("toggle-filter-builder").click();
    await page.getByTestId("filter-field-select").selectOption("product");
    await expect(page.getByTestId("filter-value-input")).toContainText("SKU-100");
    await expect(page.getByTestId("filter-value-input")).toContainText("SKU-200");

    await page.getByTestId("new-record-btn").click();
    await page.locator("#field-product").click();
    await expect(page.getByTestId(`relation-option-${product1Id}`)).toContainText("SKU-100");
    await expect(page.getByTestId(`relation-option-${product2Id}`)).toContainText("SKU-200");
    await page.getByTestId(`relation-option-${product1Id}`).click();
    await expect(page.locator("#field-product")).toHaveValue("SKU-100");
  });

  test("Q03: Configured default columns via Builder apply to fresh users in exact order, personal preference stays intact, and 375px shows >8 configured cols", async ({
    browser,
    page,
    request,
  }) => {
    // 1. Admin saves personal preference on products (hides "category")
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/products`);
    await expect(page.getByTestId("record-row").first()).toBeVisible();

    await page.getByTestId("column-chooser-trigger").click();
    await page.getByTestId("col-toggle-category").click();
    await page.getByTestId("column-chooser-trigger").click();
    await expect.poll(() => getTableColumnOrder(page)).toEqual(["name", "sku", "price", "active"]);

    // 2. Configure products default columns = [sku, price, name] via Builder UI (checking + Move Up)
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await page.getByTestId("settings-col-check-sku").check();
    await page.getByTestId("settings-col-check-name").check();
    await page.getByTestId("settings-col-check-price").check();
    await page.getByTestId("settings-col-up-price").click();
    await page.getByTestId("save-settings-btn").click();
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // 3. Fresh user (viewerEmail) with no saved preference sees [sku, price, name] + 375px mobile check
    const freshContext = await browser.newContext();
    const viewerPage = await freshContext.newPage();
    try {
      await loginViaUi(viewerPage, viewerEmail, basePassword);
      await viewerPage.goto(`/c/MAIN/apps/${appApiName}/products`);
      await expect(viewerPage.getByTestId("record-row").first()).toBeVisible();
      expect(await getTableColumnOrder(viewerPage)).toEqual(["sku", "price", "name"]);

      await viewerPage.setViewportSize({ width: 375, height: 812 });
      await viewerPage.goto(`/c/MAIN/apps/${appApiName}/wide_items`);
      await expect(viewerPage.getByTestId("record-row").first()).toBeVisible();
      expect(await getTableColumnOrder(viewerPage)).toEqual([
        "col_01",
        "col_02",
        "col_03",
        "col_04",
        "col_05",
        "col_06",
        "col_07",
        "col_08",
      ]);

      const widePatchRes = await request.put(`${API_BASE}/meta/models/${wideModelId}/settings`, {
        headers: DEV_HEADERS,
        data: {
          baseRevision: 1,
          defaultColumnIds: [
            wideFields.col_10,
            wideFields.col_02,
            wideFields.col_09,
            wideFields.col_04,
            wideFields.col_01,
            wideFields.col_06,
            wideFields.col_08,
            wideFields.col_05,
            wideFields.col_12,
            wideFields.col_11,
          ],
        },
      });
      expect(widePatchRes.ok()).toBe(true);

      await viewerPage.reload();
      await expect(viewerPage.getByTestId("record-row").first()).toBeVisible();
      expect(await getTableColumnOrder(viewerPage)).toEqual([
        "col_10",
        "col_02",
        "col_09",
        "col_04",
        "col_01",
        "col_06",
        "col_08",
        "col_05",
        "col_12",
        "col_11",
      ]);

      // Reset wide_items back to automatic for clean Q06 state
      const resetWideRes = await request.put(`${API_BASE}/meta/models/${wideModelId}/settings`, {
        headers: DEV_HEADERS,
        data: {
          baseRevision: 2,
          defaultColumnIds: null,
        },
      });
      expect(resetWideRes.ok()).toBe(true);
    } finally {
      await freshContext.close();
    }

    // 4. Admin retains personal saved preference even across reload
    await page.goto(`/c/MAIN/apps/${appApiName}/products`);
    await expect(page.getByTestId("record-row").first()).toBeVisible();
    expect(await getTableColumnOrder(page)).toEqual(["name", "sku", "price", "active"]);
  });

  test("Q04: Column chooser Use model defaults clears saved preference and restores model defaults", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/c/MAIN/apps/${appApiName}/products`);
    await expect(page.getByTestId("record-row").first()).toBeVisible();

    await page.getByTestId("column-chooser-trigger").click();
    await page.getByTestId("col-toggle-category").click();
    await page.getByTestId("column-chooser-trigger").click();
    await expect
      .poll(() => getTableColumnOrder(page))
      .toEqual(["sku", "price", "name", "category"]);

    await page.getByTestId("column-chooser-trigger").click();
    await expect(page.getByTestId("reset-columns-btn")).toHaveText("Use model defaults");
    await page.getByTestId("reset-columns-btn").click();
    await expect.poll(() => getTableColumnOrder(page)).toEqual(["sku", "price", "name"]);

    await page.reload();
    await expect(page.getByTestId("record-row").first()).toBeVisible();
    expect(await getTableColumnOrder(page)).toEqual(["sku", "price", "name"]);
  });

  test("Q05: Resetting displayField and defaultColumns in Builder restores automatic heuristic and columns", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();

    await page.getByTestId("settings-display-field").selectOption("");
    await page.getByTestId("settings-reset-columns-btn").click();
    await expect(page.getByTestId("save-settings-btn")).toBeEnabled();
    await page.getByTestId("save-settings-btn").click();
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    await page.goto(`/c/MAIN/apps/${appApiName}/products`);
    await expect(page.getByTestId("record-row").first()).toBeVisible();
    expect(await getTableColumnOrder(page)).toEqual(["name", "sku", "category", "price", "active"]);

    await page.goto(`/c/MAIN/apps/${appApiName}/orders`);
    await expect(page.getByTestId("record-row").first()).toContainText("Widget Alpha");
  });

  test("Q06: Validation excludes non-text fields, disables pristine/invalid Save, refuses 13th column, and surfaces server SETTINGS_INVALID", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("model-settings-panel")).toBeVisible();

    // Pristine -> Save disabled
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // Display field options include only active text fields (plus Automatic)
    const optionValues = await page
      .getByTestId("settings-display-field")
      .locator("option")
      .evaluateAll((opts) => opts.map((o) => o.getAttribute("value") ?? ""));
    expect(optionValues).toEqual([
      "",
      productFields.name,
      productFields.sku,
      productFields.category,
    ]);
    expect(optionValues).not.toContain(productFields.price);
    expect(optionValues).not.toContain(productFields.active);

    // Unchecking the single checked column shows inline validation & keeps Save disabled
    await page.getByTestId("settings-col-check-name").check();
    await page.getByTestId("settings-col-check-name").uncheck();
    await expect(page.getByTestId("settings-default-columns-error")).toContainText(
      "Select at least one column",
    );
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();
    await page.getByTestId("settings-reset-columns-btn").click();

    // 13th column refused on wide_items
    await page.goto(`/builder/apps/${appApiName}/models/wide_items`);
    await page.getByTestId("model-workbench-tab-views").click();
    for (let i = 1; i <= 12; i += 1) {
      await page.getByTestId(`settings-col-check-col_${String(i).padStart(2, "0")}`).check();
    }
    await page.getByTestId("settings-col-check-col_13").click();
    await expect(page.getByTestId("settings-col-check-col_13")).not.toBeChecked();
    await expect(page.getByTestId("settings-default-columns-error")).toContainText(
      "at most 12 default columns",
    );

    // Server SETTINGS_INVALID surfaced on right control (tamper outgoing request via route.continue)
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await page.route("**/meta/models/*/settings", async (route) => {
      const req = route.request();
      if (req.method() === "PUT") {
        const body = req.postDataJSON() as Record<string, unknown>;
        await route.continue({
          postData: JSON.stringify({ ...body, displayFieldId: productFields.price }),
        });
        return;
      }
      await route.continue();
    });

    await page.getByTestId("settings-display-field").selectOption(pf("sku"));
    await page.getByTestId("save-settings-btn").click();
    await page.unroute("**/meta/models/*/settings");

    await expect(page.getByTestId("settings-display-field-error")).toContainText(
      "must be a text field",
    );
  });

  test("Q07: Concurrent edit shows stale banner, prevents overwrite, and reloads latest settings", async ({
    page,
    request,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("model-settings-panel")).toBeVisible();

    const metaRes = await request.get(`${API_BASE}/meta/models/${productsModelId}`, {
      headers: DEV_HEADERS,
    });
    expect(metaRes.ok()).toBe(true);
    const revBefore = ((await metaRes.json()) as { revision: number }).revision;

    // Admin 1 prepares local change
    await page.getByTestId("settings-display-field").selectOption(pf("sku"));

    // Second admin concurrently updates settings on server
    const concurRes = await request.put(`${API_BASE}/meta/models/${productsModelId}/settings`, {
      headers: DEV_HEADERS,
      data: {
        baseRevision: revBefore,
        defaultColumnIds: [productFields.name, productFields.sku],
      },
    });
    expect(concurRes.ok()).toBe(true);

    // Admin 1 saves -> 409 PLAN_STALE banner, nothing overwritten
    await page.getByTestId("save-settings-btn").click();
    await expect(page.getByTestId("settings-stale-banner")).toBeVisible();

    const checkRes = await request.get(`${API_BASE}/meta/models/${productsModelId}`, {
      headers: DEV_HEADERS,
    });
    const checkBody = (await checkRes.json()) as {
      revision: number;
      settings?: { displayFieldId?: string; defaultColumnIds?: string[] };
    };
    expect(checkBody.revision).toBe(revBefore + 1);
    expect(checkBody.settings?.displayFieldId).toBeUndefined();
    expect(checkBody.settings?.defaultColumnIds).toEqual([productFields.name, productFields.sku]);

    // Click Reload -> syncs latest settings
    await page.getByTestId("settings-reload-btn").click();
    await expect(page.getByTestId("settings-stale-banner")).toHaveCount(0);
    await expect(page.getByTestId("settings-col-check-name")).toBeChecked();
    await expect(page.getByTestId("settings-col-check-sku")).toBeChecked();
  });

  test("Q08: Renaming a referenced field preserves settings in panel and runtime", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();

    // Save settings: displayField = sku, defaultColumns = [sku, name]
    await page.getByTestId("settings-display-field").selectOption(pf("sku"));
    await page.getByTestId("settings-col-up-sku").click();
    await page.getByTestId("save-settings-btn").click();
    await expect(page.getByTestId("save-settings-btn")).toBeDisabled();

    // Rename sku -> Item Code / item_code through Edit structure
    await page.getByTestId("model-workbench-tab-fields").click();
    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-edit-sku").click();
    await page.locator("#field-editor-label").fill("Item Code");
    await page.locator("#field-editor-api-name").fill("item_code");
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("review-changes-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Settings still point at the renamed field
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("settings-display-field")).toHaveValue(pf("sku"));
    await expect(
      page.getByTestId("settings-display-field").locator(`option[value="${pf("sku")}"]`),
    ).toHaveText("Item Code (item_code)");
    await expect(page.getByTestId("settings-col-check-item_code")).toBeChecked();
    await expect(page.getByTestId("settings-col-check-name")).toBeChecked();

    // Runtime orders and products use the renamed field seamlessly
    await page.goto(`/c/MAIN/apps/${appApiName}/orders`);
    await expect(page.getByTestId("record-row").first()).toContainText("SKU-100");

    await page.goto(`/c/MAIN/apps/${appApiName}/products`);
    await expect(page.getByTestId("record-row").first()).toBeVisible();
    expect(await getTableColumnOrder(page)).toEqual(["item_code", "name"]);
  });

  test("Q09: Removing a referenced display field shows clear_setting plan step, notifies builder, and falls back in runtime", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);

    await page.getByTestId("edit-structure-btn").click();
    await page.getByTestId("field-remove-item_code").click();
    await page.getByTestId("review-changes-btn").click();

    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await expect(page.getByTestId("plan-review-dialog")).toContainText(
      "The display field setting will be cleared",
    );
    await page.getByTestId("plan-ack-model-input").fill("products");
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeHidden();

    // Builder cleanup notice visible; settings reflect automatic display field & remaining column
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("settings-cleanup-notice")).toBeVisible();
    await expect(page.getByTestId("settings-cleanup-notice")).toContainText(
      "The display field setting will be cleared",
    );
    await expect(page.getByTestId("settings-display-field")).toHaveValue("");
    await expect(page.getByTestId("settings-display-field").locator('option[value=""]')).toHaveText(
      "Automatic (currently: Name)",
    );
    await expect(page.getByTestId("settings-col-check-name")).toBeChecked();

    // Runtime falls back cleanly to heuristic ("Widget Alpha")
    await page.goto(`/c/MAIN/apps/${appApiName}/orders`);
    await expect(page.getByTestId("record-row").first()).toContainText("Widget Alpha");
  });

  test("Q10: Settings panel passes axe a11y checks, keyboard-only column reorder, and 375px mobile viewport with zero overflow", async ({
    page,
  }) => {
    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApiName}/models/products`);
    await page.getByTestId("model-workbench-tab-views").click();
    await expect(page.getByTestId("model-settings-panel")).toBeVisible();

    // Ensure at least two columns are checked so reorder buttons are enabled
    if (!(await page.getByTestId("settings-col-check-name").isChecked())) {
      await page.getByTestId("settings-col-check-name").check();
    }
    await page.getByTestId("settings-col-check-price").check();

    // 1. Zero serious/critical (and zero overall) axe violations on the settings panel
    const axeResults = await new AxeBuilder({ page })
      .include('[data-testid="model-settings-panel"]')
      .analyze();
    const blockingViolations = axeResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(blockingViolations).toEqual([]);
    expect(axeResults.violations).toEqual([]);

    // 2. Keyboard-only column reorder (Enter moves down, Space moves back up)
    const getRowOrder = async (): Promise<string[]> =>
      page
        .locator('[data-testid="settings-default-columns"] > [data-testid^="settings-col-row-"]')
        .evaluateAll((els) =>
          els.map((el) => (el.getAttribute("data-testid") ?? "").replace("settings-col-row-", "")),
        );

    const initialOrder = await getRowOrder();
    expect(initialOrder.slice(0, 2)).toEqual(["name", "price"]);

    await page.getByTestId("settings-col-down-name").focus();
    await page.keyboard.press("Enter");
    expect((await getRowOrder()).slice(0, 2)).toEqual(["price", "name"]);

    await page.getByTestId("settings-col-up-name").focus();
    await page.keyboard.press(" ");
    expect((await getRowOrder()).slice(0, 2)).toEqual(["name", "price"]);

    // 3. 375px mobile viewport usable with zero horizontal overflow
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId("settings-display-field")).toBeVisible();
    await expect(page.getByTestId("settings-default-columns")).toBeVisible();
    await expect(page.getByTestId("save-settings-btn")).toBeVisible();
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflow).toBe(false);
  });
});
