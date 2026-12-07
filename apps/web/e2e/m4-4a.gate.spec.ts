import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import { expect, type Page, test } from "@playwright/test";

const API_BASE = "http://127.0.0.1:3001";
const DEV_HEADERS = {
  Authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "Content-Type": "application/json",
};

const runTag = `${Date.now()}`;
const adminEmail = `m44a-admin-${runTag}@example.com`;
const readerEmail = `m44a-reader-${runTag}@example.com`;
const basePassword = "m44a-strong-password-123";

let mainCompanyId = "";

async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/c\/MAIN/);
}

test.describe.configure({ mode: "serial" });

test.describe("M4.4a Builder UI Part 1 E2E Gate (G01–G20)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(120_000);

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
      { email: adminEmail, name: "M44a Admin", roles: ["admin"] },
      { email: readerEmail, name: "M44a Reader", roles: ["reader"] },
    ]) {
      const uRes = await request.post(`${API_BASE}/admin/users`, {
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
      expect(uRes.ok()).toBe(true);
    }
  });

  test("G01: non-admin gets 403 on /builder, unauthenticated redirects to login, admin sees Builder nav entry", async ({
    page,
  }) => {
    // Unauthenticated -> /login
    await page.goto("/builder");
    await expect(page).toHaveURL(/\/login/);

    // Non-admin -> no Builder nav link, /builder renders 403
    await loginViaUi(page, readerEmail, basePassword);
    await expect(page.getByTestId("header-builder-link")).toHaveCount(0);
    await expect(page.getByTestId("launcher-tile-builder")).toHaveCount(0);
    await page.goto("/builder");
    await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();

    // Sign out and log in as admin -> Builder nav link visible, /builder renders App Builder
    await page.goto("/c/MAIN");
    await page.getByTestId("user-menu-trigger").click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await loginViaUi(page, adminEmail, basePassword);

    const builderLink = page.getByTestId("header-builder-link");
    await expect(builderLink).toBeVisible();
    await builderLink.click();
    await expect(page).toHaveURL(/\/builder$/);
    await expect(page.getByRole("heading", { name: "App Builder" })).toBeVisible();
  });

  test("G02: Create app suggests API name, rejects duplicate inline with APP_NAME_TAKEN, and shows app in list", async ({
    page,
  }) => {
    const appLabel = `Sales ${runTag.slice(-4)}`;
    const appApi = `sales_${runTag.slice(-4)}`;

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto("/builder");

    await page.getByTestId("new-app-btn").click();
    await expect(page.getByTestId("create-app-dialog")).toBeVisible();

    await page.locator("#app-label").fill(appLabel);
    await expect(page.locator("#app-api-name")).toHaveValue(appApi);
    await page.getByTestId("create-app-submit").click();

    await expect(page.getByTestId("create-app-dialog")).toHaveCount(0);
    await expect(page.getByTestId(`app-card-${appApi}`)).toBeVisible();

    // Duplicate API name shows inline error
    await page.getByTestId("new-app-btn").click();
    await page.locator("#app-label").fill("Duplicate Sales");
    await page.locator("#app-api-name").fill(appApi);
    await page.getByTestId("create-app-submit").click();
    await expect(page.getByTestId("app-api-name-error")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("G03: Rename app updates label/API name, updates runtime URL, and old runtime URL returns 404", async ({
    page,
    request,
  }) => {
    const oldApi = `g03_old_${runTag.slice(-4)}`;
    const newApi = `g03_new_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: oldApi, label: "G03 Old App" },
    });
    expect(appRes.ok()).toBe(true);
    const createdApp = (await appRes.json()) as { id: string };

    const modelRes = await request.post(`${API_BASE}/meta/apps/${createdApp.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "note",
        label: "Note",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.ok()).toBe(true);

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${oldApi}`);

    await page.getByTestId("rename-app-btn").click();
    await expect(page.getByTestId("rename-app-dialog")).toBeVisible();
    await page.locator("#rename-app-label").fill("G03 New App");
    await page.locator("#rename-app-api-name").fill(newApi);
    await page.getByTestId("rename-app-submit").click();

    await expect(page).toHaveURL(new RegExp(`/builder/apps/${newApi}$`));
    await expect(page.getByRole("heading", { name: "G03 New App" })).toBeVisible();

    // Runtime URL follows newApi, oldApi returns 404 page
    await page.goto(`/c/MAIN/apps/${newApi}/note`);
    await expect(page.getByRole("heading", { name: "Note", exact: true })).toBeVisible();

    await page.goto(`/c/MAIN/apps/${oldApi}/note`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("G04: Wizard happy path creates model with all 8 field types including existing & self relations", async ({
    page,
    request,
  }) => {
    const appApi = `g04_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G04 ERP" },
    });
    expect(appRes.ok()).toBe(true);
    const appDto = (await appRes.json()) as { id: string };

    const catRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "category",
        label: "Category",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(catRes.ok()).toBe(true);
    const catModel = (await catRes.json()) as { id: string };

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);

    // Step 1: Basics
    await page.locator("#model-label").fill("Order Line");
    await expect(page.locator("#model-api-name")).toHaveValue("order_line");
    await page.getByTestId("wizard-next-btn").click();

    // Step 2: Add all 8 field types
    const addSimpleField = async (label: string, type: string, required = false): Promise<void> => {
      await page.getByTestId("wizard-add-field-btn").click();
      await page.locator("#field-editor-label").fill(label);
      await page.locator("#field-editor-type").selectOption(type);
      if (required) {
        await page.locator("#field-editor-required").check();
      }
      await page.getByTestId("field-editor-save").click();
    };

    await addSimpleField("Code", "text", true);
    await addSimpleField("Quantity", "number");
    await addSimpleField("Flag", "boolean");
    await addSimpleField("Order Date", "date");
    await addSimpleField("Posted At", "datetime");

    // Decimal
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Amount");
    await page.locator("#field-editor-type").selectOption("decimal");
    await page.locator("#field-decimal-precision").fill("14");
    await page.locator("#field-decimal-scale").fill("3");
    await page.getByTestId("field-editor-save").click();

    // Select
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Status");
    await page.locator("#field-editor-type").selectOption("select");
    await page.getByTestId("select-option-value-0").fill("open");
    await page.getByTestId("select-option-label-0").fill("Open");
    await page.getByTestId("select-add-option-btn").click();
    await page.getByTestId("select-option-value-1").fill("closed");
    await page.getByTestId("select-option-label-1").fill("Closed");
    await page.getByTestId("field-editor-save").click();

    // Relation to Category
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Category");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption(catModel.id);
    await page.getByTestId("field-editor-save").click();

    // Self relation
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Parent Line");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption("self");
    await page.locator("#field-relation-on-delete").selectOption("set_null");
    await page.getByTestId("field-editor-save").click();

    // Step 3: Review -> Create
    await page.getByTestId("wizard-next-btn").click();
    await expect(page.getByText("Fields (9)")).toBeVisible();
    await page.getByTestId("wizard-create-btn").click();

    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/models/order_line$`));
  });

  test("G05: Scope step shows descriptions/immutability warning and shared model disables company targets", async ({
    page,
    request,
  }) => {
    const appApi = `g05_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G05 App" },
    });
    const appDto = (await appRes.json()) as { id: string };
    const compModelRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "comp_doc",
        label: "Company Doc",
        scope: "company",
        fields: [{ apiName: "name", label: "Name", type: "text" }],
      },
    });
    const compModel = (await compModelRes.json()) as { id: string };

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);

    await expect(page.getByText("The scope cannot be changed after creation.")).toBeVisible();
    await page.locator("#model-label").fill("Global Currency");
    await page.locator("#scope-shared").check();
    await page.getByTestId("wizard-next-btn").click();

    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Doc Ref");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    const compOption = page.locator(`#field-relation-target option[value="${compModel.id}"]`);
    await expect(compOption).toBeDisabled();
  });

  test("G06: Field validation catches reserved, duplicate, decimal, select, and required+set_null errors inline", async ({
    page,
    request,
  }) => {
    const appApi = `g06_app_${runTag.slice(-4)}`;
    await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G06 App" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);
    await page.locator("#model-label").fill("Validation Model");
    await page.getByTestId("wizard-next-btn").click();

    // 1. Reserved name
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Created");
    await page.locator("#field-editor-api-name").fill("created_at");
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-editor-api-name-err")).toBeVisible();

    // 2. Decimal limits
    await page.locator("#field-editor-api-name").fill("amount");
    await page.locator("#field-editor-type").selectOption("decimal");
    await page.locator("#field-decimal-precision").fill("40");
    await page.getByTestId("field-editor-save").click();
    await expect(page.locator("#field-decimal-precision-err")).toBeVisible();

    // 3. Select empty
    await page.locator("#field-editor-type").selectOption("select");
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-options-error")).toBeVisible();

    // 4. Required + set_null
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption("self");
    await page.locator("#field-relation-on-delete").selectOption("set_null");
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-relation-on-delete-err")).toBeVisible();

    // Save valid field, then test duplicate
    await page.locator("#field-relation-on-delete").selectOption("restrict");
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("draft-field-row-amount")).toBeVisible();

    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Amount 2");
    await page.locator("#field-editor-api-name").fill("AMOUNT");
    await page.getByTestId("field-editor-save").click();
    await expect(page.getByTestId("field-editor-api-name-err")).toBeVisible();
  });

  test("G07: API name follows label until edited and Arabic-only label requires Latin API name", async ({
    page,
    request,
  }) => {
    const appApi = `g07_app_${runTag.slice(-4)}`;
    await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G07 App" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);

    await page.locator("#model-label").fill("Customer Order");
    await expect(page.locator("#model-api-name")).toHaveValue("customer_order");

    // Manual edit locks API name
    await page.locator("#model-api-name").fill("custom_ord");
    await page.locator("#model-label").fill("Renamed Label");
    await expect(page.locator("#model-api-name")).toHaveValue("custom_ord");

    // Arabic-only label on fresh field leaves API name empty and shows guidance
    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("الاسم الكامل");
    await expect(page.locator("#field-editor-api-name")).toHaveValue("");
    await expect(page.getByText(/Non-Latin labels cannot be auto-slugged/)).toBeVisible();
  });

  test("G08: Reorder and remove draft fields by keyboard preserves shown order on created model", async ({
    page,
    request,
  }) => {
    const appApi = `g08_app_${runTag.slice(-4)}`;
    await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G08 App" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);
    await page.locator("#model-label").fill("Ordered Model");
    await page.getByTestId("wizard-next-btn").click();

    for (const lbl of ["First", "Second", "Third"]) {
      await page.getByTestId("wizard-add-field-btn").click();
      await page.locator("#field-editor-label").fill(lbl);
      await page.getByTestId("field-editor-save").click();
    }

    // Move Third up via keyboard Enter, remove Second via keyboard Enter
    await page.getByTestId("move-field-up-2").focus();
    await page.keyboard.press("Enter");
    // Now order is First, Third, Second -> remove Second (index 2)
    await page.getByTestId("remove-field-2").focus();
    await page.keyboard.press("Enter");

    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-create-btn").click();
    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/models/ordered_model$`));

    const overviewRes = await request.get(`${API_BASE}/meta/overview`, { headers: DEV_HEADERS });
    const overview = (await overviewRes.json()) as {
      apps: Array<{ apiName: string; models: Array<{ id: string; apiName: string }> }>;
    };
    const modelId = overview.apps
      .find((a) => a.apiName === appApi)
      ?.models.find((m) => m.apiName === "ordered_model")?.id;
    const detailRes = await request.get(`${API_BASE}/meta/models/${modelId}`, {
      headers: DEV_HEADERS,
    });
    const detail = (await detailRes.json()) as { fields: Array<{ apiName: string }> };
    expect(detail.fields.map((f) => f.apiName)).toEqual(["first", "third"]);
  });

  test("G09: Server errors on create (MODEL_NAME_TAKEN, RELATION_TARGET_NOT_FOUND) jump to step and preserve draft", async ({
    page,
    request,
  }) => {
    const appApi = `g09_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G09 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    // Existing model for MODEL_NAME_TAKEN
    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: { apiName: "taken_model", label: "Taken", scope: "company", fields: [] },
    });

    // Target model to be archived mid-wizard
    const targetRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "mid_target",
        label: "Mid Target",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text" }],
      },
    });
    const targetModel = (await targetRes.json()) as { id: string };

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);

    await page.locator("#model-label").fill("Taken Model");
    await page.locator("#model-api-name").fill("taken_model");
    await page.getByTestId("wizard-next-btn").click();

    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Target Ref");
    await page.locator("#field-editor-type").selectOption("many_to_one");
    await page.locator("#field-relation-target").selectOption(targetModel.id);
    await page.getByTestId("field-editor-save").click();

    // 1. Submit -> MODEL_NAME_TAKEN jumps back to Step 1 preserving field
    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-create-btn").click();
    await expect(page.getByTestId("model-api-name-err")).toBeVisible();

    // Fix model name, archive target mid-wizard, submit -> RELATION_TARGET_NOT_FOUND jumps to Step 2
    await page.locator("#model-api-name").fill("fresh_model");
    const archivePlan = (
      await request.post(`${API_BASE}/meta/models/${targetModel.id}/plan`, {
        headers: DEV_HEADERS,
        data: { archive: true },
      })
    ).json() as Promise<{ planHash: string }>;
    await request.post(`${API_BASE}/meta/models/${targetModel.id}/apply`, {
      headers: DEV_HEADERS,
      data: {
        desiredSpec: { archive: true },
        planHash: (await archivePlan).planHash,
        acknowledge: "destructive",
      },
    });

    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-create-btn").click();
    await expect(page.getByTestId("wizard-fields-error")).toBeVisible();
    await expect(page.getByTestId("draft-field-row-target_ref")).toBeVisible();
  });

  test("G10: Leaving wizard with unsaved draft prompts Stay vs Leave", async ({
    page,
    request,
  }) => {
    const appApi = `g10_app_${runTag.slice(-4)}`;
    await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G10 App" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);
    await page.locator("#model-label").fill("Unsaved Draft");

    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(page.getByTestId("unsaved-blocker-dialog")).toBeVisible();
    await page.getByTestId("unsaved-stay-btn").click();
    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/new-model$`));
    await expect(page.locator("#model-label")).toHaveValue("Unsaved Draft");

    await page.getByRole("link", { name: "Back to app" }).click();
    await expect(page.getByTestId("unsaved-blocker-dialog")).toBeVisible();
    await page.getByTestId("unsaved-leave-btn").click();
    await expect(page).toHaveURL(/\/c\/MAIN/);
  });

  test("G11: Model page renders read-only structure with relation links and zero physical identifiers", async ({
    page,
    request,
  }) => {
    const appApi = `g11_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G11 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    const catRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "category",
        label: "Category",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    const catModel = (await catRes.json()) as { id: string };

    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "item",
        label: "Item",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "category_id",
            label: "Category",
            type: "many_to_one",
            config: { targetModelId: catModel.id, onDelete: "restrict" },
          },
        ],
      },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/item`);

    await expect(page.getByTestId("structure-field-row-title")).toBeVisible();
    await expect(page.getByTestId("structure-field-row-category_id")).toBeVisible();

    const pageText = await page.locator("main").innerText();
    expect(pageText).not.toMatch(/\b(a|m|f)_[0-9a-f]{8,}\b/);

    // Relation target link navigates to Category model page
    await page.getByTestId("structure-field-row-category_id").getByRole("link").click();
    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/models/category$`));
  });

  test("G12: Integrity check reports clean first, then reports dropped column in plain words with no repair button", async ({
    page,
    request,
  }) => {
    const appApi = `g12_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G12 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    const mRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "ledger",
        label: "Ledger",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "memo", label: "Memo", type: "text", required: false },
        ],
      },
    });
    const modelDto = (await mRes.json()) as {
      physicalSchema: string;
      physicalTable: string;
      fields: Array<{ apiName: string; physicalColumn: string }>;
    };
    const memoCol = modelDto.fields.find((f) => f.apiName === "memo")?.physicalColumn ?? "";

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/ledger`);

    await page.getByTestId("verify-model-btn").click();
    await expect(page.getByTestId("integrity-report")).toContainText("Integrity check passed");

    // Drop column directly with raw SQL via pg in @erp/server (reading .env if present)
    const dropSql = `ALTER TABLE "${modelDto.physicalSchema}"."${modelDto.physicalTable}" DROP COLUMN "${memoCol}"`;
    execFileSync(
      "pnpm",
      [
        "--filter",
        "@erp/server",
        "exec",
        "node",
        "--env-file-if-exists=../../.env",
        "--input-type=module",
        "-e",
        `import pg from "pg"; const c = new pg.Client(process.env.DATABASE_URL ?? "postgresql://erp:erp_dev_password@localhost:5432/erp_dev"); await c.connect(); await c.query(${JSON.stringify(dropSql)}); await c.end();`,
      ],
      { cwd: "../..", stdio: "pipe" },
    );

    await page.getByTestId("verify-model-btn").click();
    const report = page.getByTestId("integrity-report");
    await expect(report).toContainText('Missing column for field "Memo (memo)"');
    await expect(report).not.toContainText(memoCol);
    await expect(report.getByRole("button")).toHaveCount(0);
  });

  test("G13: Change log panel displays creation and subsequent revisions with class, actor, and timestamp", async ({
    page,
    request,
  }) => {
    const appApi = `g13_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G13 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    const mRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "journal",
        label: "Journal",
        scope: "company",
        fields: [{ apiName: "ref", label: "Reference", type: "text", required: true }],
      },
    });
    const modelDto = (await mRes.json()) as {
      id: string;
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

    const renameSpec = {
      apiName: "journal",
      label: "General Journal",
      scope: modelDto.scope,
      fields: modelDto.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const plan = (await (
      await request.post(`${API_BASE}/meta/models/${modelDto.id}/plan`, {
        headers: DEV_HEADERS,
        data: renameSpec,
      })
    ).json()) as { planHash: string };
    await request.post(`${API_BASE}/meta/models/${modelDto.id}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec: renameSpec, planHash: plan.planHash },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/journal`);

    const panel = page.getByTestId("change-log-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("change-log-entry-1")).toBeVisible();
    await expect(page.getByTestId("change-log-entry-2")).toContainText("Rev 1 -> 2");
    await expect(page.getByTestId("change-log-entry-2")).toContainText("Metadata only");
  });

  test("G14: Rename model through plan review updates builder and runtime routes with existing data intact", async ({
    page,
    request,
  }) => {
    const appApi = `g14_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G14 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "old_note",
        label: "Old Note",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    await request.post(`${API_BASE}/data/${appApi}/old_note`, {
      headers: { ...DEV_HEADERS, "X-Company-Id": mainCompanyId },
      data: { title: "Keep Me Intact" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/old_note`);

    await page.getByTestId("rename-model-btn").click();
    await expect(page.getByTestId("rename-model-dialog")).toBeVisible();
    await page.locator("#rename-model-label").fill("New Note");
    await page.locator("#rename-model-api-name").fill("new_note");
    await page.getByTestId("rename-model-review-btn").click();

    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Metadata only");
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();
    await page.getByTestId("plan-apply-btn").click();

    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/models/new_note$`));
    await expect(page.getByRole("heading", { name: "New Note" })).toBeVisible();

    await page.goto(`/c/MAIN/apps/${appApi}/new_note`);
    await expect(page.getByText("Keep Me Intact")).toBeVisible();
  });

  test("G15: Archive model requires typing exact model API name and removes model from builder and runtime", async ({
    page,
    request,
  }) => {
    const appApi = `g15_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G15 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "temp_item",
        label: "Temp Item",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/temp_item`);

    await page.getByTestId("archive-model-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Destructive");

    const applyBtn = page.getByTestId("plan-apply-btn");
    await expect(applyBtn).toBeDisabled();
    await page.getByTestId("plan-ack-model-input").fill("wrong_name");
    await expect(applyBtn).toBeDisabled();
    await page.getByTestId("plan-ack-model-input").fill("temp_item");
    await expect(applyBtn).toBeEnabled();
    await applyBtn.click();

    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}$`));
    await expect(page.getByTestId("model-card-temp_item")).toHaveCount(0);

    await page.goto(`/c/MAIN/apps/${appApi}/temp_item`);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("G16: Archive blocked when model is referenced shows blocked reason and disables Apply", async ({
    page,
    request,
  }) => {
    const appApi = `g16_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G16 App" },
    });
    const appDto = (await appRes.json()) as { id: string };

    const parentRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "parent_ref",
        label: "Parent Ref",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text" }],
      },
    });
    const parentModel = (await parentRes.json()) as { id: string };

    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "child_ref",
        label: "Child Ref",
        scope: "company",
        fields: [
          {
            apiName: "parent_id",
            label: "Parent",
            type: "many_to_one",
            config: { targetModelId: parentModel.id, onDelete: "restrict" },
          },
        ],
      },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/parent_ref`);

    await page.getByTestId("archive-model-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await expect(page.getByTestId("plan-highest-class-badge")).toContainText("Blocked");
    await expect(page.getByTestId("plan-blocked-notice")).toBeVisible();
    await expect(page.getByTestId("plan-blocked-reason-0")).toBeVisible();
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();
  });

  test("G17: Plan review shows badge icon+text, warnings, copyable preflight samples, and collapsed Technical details", async ({
    page,
    request,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const appApi = `g17_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G17 App" },
    });
    const appDto = (await appRes.json()) as { id: string };
    const mRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "sample_doc",
        label: "Sample Doc",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text" }],
      },
    });
    const mDto = (await mRes.json()) as { id: string };

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/sample_doc`);

    await page.route(`**/meta/models/${mDto.id}/plan`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          modelId: mDto.id,
          baseRevision: 1,
          planHash: "mock-plan-hash",
          highestClass: "needs_confirmation",
          warnings: ["Existing rows will be checked."],
          isNoop: false,
          steps: [
            {
              id: "s1",
              op: "set_required",
              class: "needs_confirmation",
              description: "Require title column",
              sql: ['ALTER TABLE "a_1"."m_1" ALTER COLUMN "f_1" SET NOT NULL;'],
              preflight: {
                check: "null_check",
                passed: false,
                affectedRows: 2,
                sampleRecordIds: ["00000000-0000-0000-0000-000000000001"],
              },
            },
          ],
        }),
      });
    });

    await page.getByTestId("archive-model-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();

    const badge = page.getByTestId("plan-highest-class-badge");
    await expect(badge).toContainText("Needs confirmation");
    await expect(badge.locator("svg")).toHaveCount(1);

    await expect(page.getByTestId("plan-warnings")).toContainText("Existing rows will be checked.");
    await page.getByTestId("plan-copy-samples-0").click();
    await expect(page.getByTestId("plan-copy-samples-0")).toContainText("Copied");

    // Collapsed by default, opens on click
    const details = page.getByTestId("plan-technical-details");
    await expect(details).not.toHaveAttribute("open", "");
    await details.locator("summary").click();
    await expect(details).toHaveAttribute("open", "");
    await expect(details).toContainText('ALTER TABLE "a_1"."m_1"');
  });

  test("G18: Stale plan between plan and apply refreshes plan, resets acknowledgement, and applies nothing", async ({
    page,
    request,
  }) => {
    const appApi = `g18_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G18 App" },
    });
    const appDto = (await appRes.json()) as { id: string };
    const mRes = await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "stale_doc",
        label: "Stale Doc",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text" }],
      },
    });
    const mDto = (await mRes.json()) as {
      id: string;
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

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/models/stale_doc`);

    // Open archive plan dialog (destructive, requires typing stale_doc)
    await page.getByTestId("archive-model-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await page.getByTestId("plan-ack-model-input").fill("stale_doc");
    await expect(page.getByTestId("plan-apply-btn")).toBeEnabled();

    // Second admin mutates the model between plan and apply
    const secondAdminSpec = {
      apiName: mDto.apiName,
      label: "Stale Doc v2",
      scope: mDto.scope,
      fields: mDto.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const p2 = (await (
      await request.post(`${API_BASE}/meta/models/${mDto.id}/plan`, {
        headers: DEV_HEADERS,
        data: secondAdminSpec,
      })
    ).json()) as { planHash: string };
    const apply2 = await request.post(`${API_BASE}/meta/models/${mDto.id}/apply`, {
      headers: DEV_HEADERS,
      data: { desiredSpec: secondAdminSpec, planHash: p2.planHash },
    });
    expect(apply2.ok()).toBe(true);

    // Clicking Apply now hits PLAN_STALE -> banner shown, ack input reset, model still active
    await page.getByTestId("plan-apply-btn").click();
    await expect(page.getByTestId("plan-stale-banner")).toBeVisible();
    await expect(page.getByTestId("plan-ack-model-input")).toHaveValue("");
    await expect(page.getByTestId("plan-apply-btn")).toBeDisabled();

    // Model was NOT archived
    const checkRes = await request.get(`${API_BASE}/meta/models/${mDto.id}`, {
      headers: DEV_HEADERS,
    });
    expect(checkRes.ok()).toBe(true);
    const checkModel = (await checkRes.json()) as { status: string; revision: number };
    expect(checkModel.status).toBe("active");
    expect(checkModel.revision).toBe(2);
  });

  test("G19: Accessibility (0 serious/critical axe violations), step heading focus, Esc closes dialogs, and 375px responsive layout", async ({
    page,
    request,
  }) => {
    const appApi = `g19_app_${runTag.slice(-4)}`;
    const appRes = await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G19 App" },
    });
    const appDto = (await appRes.json()) as { id: string };
    await request.post(`${API_BASE}/meta/apps/${appDto.id}/models`, {
      headers: DEV_HEADERS,
      data: {
        apiName: "ticket",
        label: "Ticket",
        scope: "company",
        fields: [{ apiName: "subject", label: "Subject", type: "text", required: true }],
      },
    });

    const assertNoSeriousAxe = async (): Promise<void> => {
      const res = await new AxeBuilder({ page }).analyze();
      expect(
        res.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
      ).toEqual([]);
    };

    await loginViaUi(page, adminEmail, basePassword);

    // 1. Apps page + Esc closes Create App dialog
    await page.goto("/builder");
    await expect(page.getByTestId(`app-card-${appApi}`)).toBeVisible();
    await assertNoSeriousAxe();
    await page.getByTestId("new-app-btn").click();
    await expect(page.getByTestId("create-app-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("create-app-dialog")).toHaveCount(0);

    // 2. Models page
    await page.goto(`/builder/apps/${appApi}`);
    await expect(page.getByTestId("model-card-ticket")).toBeVisible();
    await assertNoSeriousAxe();

    // 3. Wizard all 3 steps + heading focus
    await page.goto(`/builder/apps/${appApi}/new-model`);
    await expect(page.locator("#model-label")).toBeVisible();
    await assertNoSeriousAxe();

    await page.locator("#model-label").fill("A11y Draft");
    await page.getByTestId("wizard-next-btn").click();
    await expect(page.getByRole("heading", { level: 2, name: "2. Fields" })).toBeFocused();
    await assertNoSeriousAxe();

    await page.getByTestId("wizard-next-btn").click();
    await expect(page.getByRole("heading", { level: 2, name: "3. Review" })).toBeFocused();
    await assertNoSeriousAxe();

    // 4. Model page + Plan dialog + Esc
    await page.goto(`/builder/apps/${appApi}/models/ticket`);
    await expect(page.getByTestId("structure-field-row-subject")).toBeVisible();
    await assertNoSeriousAxe();

    await page.getByTestId("archive-model-btn").click();
    await expect(page.getByTestId("plan-review-dialog")).toBeVisible();
    await assertNoSeriousAxe();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("plan-review-dialog")).toHaveCount(0);

    // 5. 375px mobile viewport: zero horizontal overflow on model page and wizard
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId("structure-field-row-subject")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);

    await page.goto(`/builder/apps/${appApi}/new-model`);
    await expect(page.locator("#model-label")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth),
    ).toBe(false);
  });

  test("G20: Creating a model syncs runtime navigation, list, and form without page reload", async ({
    page,
    request,
  }) => {
    const appApi = `g20_app_${runTag.slice(-4)}`;
    await request.post(`${API_BASE}/meta/apps`, {
      headers: DEV_HEADERS,
      data: { apiName: appApi, label: "G20 Sync App" },
    });

    await loginViaUi(page, adminEmail, basePassword);
    await page.goto(`/builder/apps/${appApi}/new-model`);

    await page.locator("#model-label").fill("Synced Task");
    await page.getByTestId("wizard-next-btn").click();

    await page.getByTestId("wizard-add-field-btn").click();
    await page.locator("#field-editor-label").fill("Title");
    await page.locator("#field-editor-required").check();
    await page.getByTestId("field-editor-save").click();

    await page.getByTestId("wizard-next-btn").click();
    await page.getByTestId("wizard-create-btn").click();
    await expect(page).toHaveURL(new RegExp(`/builder/apps/${appApi}/models/synced_task$`));

    // Client-side navigation via "Open in app" (no full page reload)
    await page.getByTestId("open-in-app-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/synced_task$`));
    const syncedLink = page.locator(`a[href="/c/MAIN/apps/${appApi}/synced_task"]`);
    await expect(syncedLink).toBeVisible();
    await expect(syncedLink).toContainText("Synced Task");

    // Create a record via runtime form
    await page.getByTestId("new-record-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/synced_task/new$`));
    await page.locator("#field-title").fill("First Synced Record");
    await page.getByTestId("save-record-btn").click();
    await expect(page).toHaveURL(new RegExp(`/c/MAIN/apps/${appApi}/synced_task/[0-9a-f-]+$`));
  });
});
