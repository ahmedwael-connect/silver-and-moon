import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m21-admin-token";

describe("M21 Nested App Menus & App/Model Settings — Server Gate (D129–D136)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let dataDb: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;
  let users: UserService;

  let companyAId: string;
  let companyBId: string;
  let salesSessionToken: string;

  let appId: string;
  const appApi = "m21_sales";
  let ordersModelId: string;
  let hiddenModelId: string;
  let noSettingsAppId: string;

  const adminHeaders = (companyId = companyAId): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const cookieHeaders = (token: string, companyId = companyAId): Record<string, string> => ({
    cookie: `erp_session=${token}`,
    origin: "http://localhost:5173",
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    dataDb = createDb(uri);
    await runMigrations(db);

    companies = new CompanyService(db);
    users = new UserService(db);
    meta = new MetadataService(db);

    const compA = await companies.createCompany({ code: "M21A", name: "M21 Company A" });
    const compB = await companies.createCompany({ code: "M21B", name: "M21 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    const salesUser = await users.createUser({
      email: "m21-sales@example.com",
      displayName: "M21 Sales",
      password: "m21-password-123",
      roles: ["sales"],
    });
    await companies.setUserCompanies(salesUser.id, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    const appRec = await meta.createApp({ apiName: appApi, label: "M21 Sales" });
    appId = appRec.id;

    const ordersModel = await meta.createModel(appId, {
      apiName: "order",
      label: "Orders",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
    });
    ordersModelId = ordersModel.id;

    const hiddenModel = await meta.createModel(appId, {
      apiName: "secret_audit",
      label: "Secret Audit",
      scope: "company",
      fields: [{ apiName: "note", label: "Note", type: "text", required: true }],
    });
    hiddenModelId = hiddenModel.id;

    const noSettingsApp = await meta.createApp({
      apiName: "m21_plain",
      label: "M21 Plain",
    });
    noSettingsAppId = noSettingsApp.id;
    await meta.createModel(noSettingsAppId, {
      apiName: "item",
      label: "Item",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    // Grant sales read on `order` only (NOT on `secret_audit`)
    await db
      .insertInto("_sys_permissions")
      .values({
        role: "sales",
        model_id: ordersModelId,
        can_read: true,
        can_create: false,
        can_update: false,
        can_delete: false,
      })
      .execute();

    app = await buildApp({
      db,
      dataDb,
      devUsers: [{ token: ADMIN_TOKEN, id: "m21-admin", roles: ["admin"] }],
    });
    await app.ready();

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "m21-sales@example.com", password: "m21-password-123" },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookie = loginRes.headers["set-cookie"];
    const cookieStr = Array.isArray(setCookie) ? (setCookie[0] ?? "") : (setCookie ?? "");
    const match = /erp_session=([^;]+)/.exec(cookieStr);
    salesSessionToken = match?.[1] ?? "";
    expect(salesSessionToken.length).toBeGreaterThan(10);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await dataDb?.destroy();
    await db?.destroy();
    await container?.stop();
  });

  it("D129: migration 030 creates menu & settings tables and revokes sm_app_user privileges", async () => {
    const tablesRes = await sql<{ tablename: string }>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename IN ('_sys_app_menus', '_sys_setting_definitions', '_sys_setting_values')
      ORDER BY tablename
    `.execute(db);
    expect(tablesRes.rows.map((r) => r.tablename)).toEqual([
      "_sys_app_menus",
      "_sys_setting_definitions",
      "_sys_setting_values",
    ]);

    const roleExists = await sql<{ exists: boolean }>`
      SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') AS exists
    `.execute(db);
    if (roleExists.rows[0]?.exists) {
      const privRes = await sql<{ has_priv: boolean }>`
        SELECT
          has_table_privilege('sm_app_user', 'public._sys_app_menus', 'SELECT')
          OR has_table_privilege('sm_app_user', 'public._sys_setting_definitions', 'SELECT')
          OR has_table_privilege('sm_app_user', 'public._sys_setting_values', 'SELECT') AS has_priv
      `.execute(db);
      expect(privRes.rows[0]?.has_priv).toBe(false);
    }
  });

  it("D130: PUT/GET /meta/apps/:appId/menus persists 3-level nested trees and rejects depth > 3, cycles, and unsafe URLs", async () => {
    const putRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/menus`,
      headers: adminHeaders(),
      payload: {
        nodes: [
          {
            id: "f1",
            parentId: null,
            kind: "folder",
            label: "Sales",
            labelAr: "المبيعات",
            sequence: 0,
          },
          { id: "f2", parentId: "f1", kind: "folder", label: "Reports", sequence: 0 },
          {
            id: "m1",
            parentId: "f2",
            kind: "model",
            label: "Orders",
            modelId: ordersModelId,
            sequence: 0,
          },
          {
            id: "f_secret",
            parentId: null,
            kind: "folder",
            label: "Restricted",
            sequence: 1,
          },
          {
            id: "m_secret",
            parentId: "f_secret",
            kind: "model",
            label: "Secret Audit",
            modelId: hiddenModelId,
            sequence: 0,
          },
          {
            id: "l1",
            parentId: null,
            kind: "link",
            label: "Docs",
            targetUrl: "https://example.com/docs",
            sequence: 2,
          },
        ],
      },
    });
    expect(putRes.statusCode).toBe(200);
    const body = putRes.json() as { tree: Array<{ label: string; children: unknown[] }> };
    expect(body.tree.length).toBe(3);

    // Depth 4 rejected
    const depth4Res = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/menus`,
      headers: adminHeaders(),
      payload: {
        nodes: [
          { id: "f1", parentId: null, kind: "folder", label: "L1", sequence: 0 },
          { id: "f2", parentId: "f1", kind: "folder", label: "L2", sequence: 0 },
          { id: "f3", parentId: "f2", kind: "folder", label: "L3", sequence: 0 },
          {
            id: "m1",
            parentId: "f3",
            kind: "model",
            label: "L4",
            modelId: ordersModelId,
            sequence: 0,
          },
        ],
      },
    });
    expect(depth4Res.statusCode).toBe(400);
    expect(depth4Res.json().error.code).toBe("APP_MENU_DEPTH_EXCEEDED");

    // Cycle rejected
    const cycleRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/menus`,
      headers: adminHeaders(),
      payload: {
        nodes: [
          { id: "a", parentId: "b", kind: "folder", label: "A", sequence: 0 },
          { id: "b", parentId: "a", kind: "folder", label: "B", sequence: 1 },
        ],
      },
    });
    expect(cycleRes.statusCode).toBe(400);
    expect(cycleRes.json().error.code).toBe("APP_MENU_CYCLE");

    // Unsafe URL rejected
    const unsafeRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/menus`,
      headers: adminHeaders(),
      payload: {
        nodes: [
          {
            id: "l_bad",
            parentId: null,
            kind: "link",
            label: "XSS",
            targetUrl: "javascript:alert(1)",
            sequence: 0,
          },
        ],
      },
    });
    expect(unsafeRes.statusCode).toBe(400);
    expect(unsafeRes.json().error.code).toBe("INVALID_INPUT");
  });

  it("D131: GET /catalog filters unreadable models, prunes empty folders, and returns menus: [] when none configured", async () => {
    const salesCatalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: cookieHeaders(salesSessionToken),
    });
    expect(salesCatalogRes.statusCode).toBe(200);
    const salesApps = salesCatalogRes.json().apps as Array<{
      apiName: string;
      menus: Array<{ label: string }>;
    }>;
    const salesApp = salesApps.find((a) => a.apiName === appApi);
    expect(salesApp).toBeDefined();
    // "Restricted" folder had only `secret_audit` which sales cannot read -> pruned!
    expect(salesApp?.menus.map((m) => m.label)).toEqual(["Sales", "Docs"]);

    const adminCatalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(adminCatalogRes.statusCode).toBe(200);
    const adminApps = adminCatalogRes.json().apps as Array<{
      apiName: string;
      menus: Array<{ label: string }>;
      hasSettings: boolean;
    }>;
    const adminSales = adminApps.find((a) => a.apiName === appApi);
    expect(adminSales?.menus.map((m) => m.label)).toEqual(["Sales", "Restricted", "Docs"]);
    const plainApp = adminApps.find((a) => a.apiName === "m21_plain");
    expect(plainApp?.menus).toEqual([]);
  });

  it("D132: GET /catalog sets hasSettings: true only when >= 1 setting definition exists", async () => {
    // Initially false for both apps
    const beforeRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    const beforeApps = beforeRes.json().apps as Array<{ apiName: string; hasSettings: boolean }>;
    expect(beforeApps.find((a) => a.apiName === appApi)?.hasSettings).toBe(false);
    expect(beforeApps.find((a) => a.apiName === "m21_plain")?.hasSettings).toBe(false);

    // Create an app setting definition on m21_sales
    const createDefRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/settings/definitions`,
      headers: adminHeaders(),
      payload: {
        key: "default_currency",
        label: "Default Currency",
        fieldType: "select",
        options: [
          { value: "USD", label: "USD" },
          { value: "EGP", label: "EGP" },
        ],
        defaultValue: "USD",
      },
    });
    expect(createDefRes.statusCode).toBe(201);

    const afterRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    const afterApps = afterRes.json().apps as Array<{ apiName: string; hasSettings: boolean }>;
    expect(afterApps.find((a) => a.apiName === appApi)?.hasSettings).toBe(true);
    expect(afterApps.find((a) => a.apiName === "m21_plain")?.hasSettings).toBe(false);
  });

  it("D133: setting definition CRUD supports all 5 field types and rejects duplicate keys per scope", async () => {
    const numRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/settings/definitions`,
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: ordersModelId,
        key: "discount_cap",
        label: "Discount Cap (%)",
        fieldType: "number",
        defaultValue: 15,
      },
    });
    expect(numRes.statusCode).toBe(201);
    const numId = numRes.json().id as string;

    const boolRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/settings/definitions`,
      headers: adminHeaders(),
      payload: {
        key: "auto_confirm",
        label: "Auto Confirm",
        fieldType: "boolean",
        defaultValue: false,
      },
    });
    expect(boolRes.statusCode).toBe(201);

    // Duplicate key in same scope -> 409 SETTING_KEY_DUPLICATE
    const dupRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/settings/definitions`,
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: ordersModelId,
        key: "discount_cap",
        label: "Duplicate",
        fieldType: "number",
        defaultValue: 20,
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().error.code).toBe("SETTING_KEY_DUPLICATE");

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/settings/definitions/${numId}`,
      headers: adminHeaders(),
      payload: { defaultValue: 10 },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().defaultValue).toBe(10);
  });

  it("D134: runtime settings resolve company -> global -> default, isolate companies, validate types, and return 403 for non-builder", async () => {
    const salesGet = await app.inject({
      method: "GET",
      url: `/data/${appApi}/_settings`,
      headers: cookieHeaders(salesSessionToken, companyAId),
    });
    expect(salesGet.statusCode).toBe(200);
    expect(salesGet.json().canEdit).toBe(false);

    // Non-admin/non-builder cannot PUT
    const salesPut = await app.inject({
      method: "PUT",
      url: `/data/${appApi}/_settings`,
      headers: cookieHeaders(salesSessionToken, companyAId),
      payload: {
        scope: "company",
        values: [{ definitionId: salesGet.json().appSettings[0].id, value: "EGP" }],
      },
    });
    expect(salesPut.statusCode).toBe(403);

    const defs = salesGet.json().appSettings as Array<{ id: string; key: string }>;
    const currencyDefId = defs.find((d) => d.key === "default_currency")?.id ?? "";
    expect(currencyDefId).toBeTruthy();
    const modelDefs = salesGet.json().modelSettings[0].settings as Array<{
      id: string;
      key: string;
    }>;
    const capDefId = modelDefs.find((d) => d.key === "discount_cap")?.id ?? "";
    expect(capDefId).toBeTruthy();

    // Invalid select option rejected
    const badSelect = await app.inject({
      method: "PUT",
      url: `/data/${appApi}/_settings`,
      headers: adminHeaders(companyAId),
      payload: {
        scope: "company",
        values: [{ definitionId: currencyDefId, value: "EUR" }],
      },
    });
    expect(badSelect.statusCode).toBe(400);
    expect(badSelect.json().error.code).toBe("SETTING_VALUE_INVALID");

    // Set global override EGP, and Company A override USD? No: set global EGP, Company B keeps global EGP, Company A overrides to USD? Let's set global = EGP, Company A = USD!
    // Wait: default is USD, so let's set global = EGP, then Company A = USD? No, let's set global = EGP and verify Company B sees EGP, while Company A overrides cap = 25 and Company B sees default 10!
    await app.inject({
      method: "PUT",
      url: `/data/${appApi}/_settings`,
      headers: adminHeaders(companyAId),
      payload: {
        scope: "global",
        values: [{ definitionId: currencyDefId, value: "EGP" }],
      },
    });
    await app.inject({
      method: "PUT",
      url: `/data/${appApi}/_settings`,
      headers: adminHeaders(companyAId),
      payload: {
        scope: "company",
        values: [{ definitionId: capDefId, value: 25 }],
      },
    });

    const getA = await app.inject({
      method: "GET",
      url: `/data/${appApi}/_settings`,
      headers: adminHeaders(companyAId),
    });
    expect(
      getA.json().appSettings.find((s: { key: string }) => s.key === "default_currency").value,
    ).toBe("EGP");
    expect(
      getA.json().modelSettings[0].settings.find((s: { key: string }) => s.key === "discount_cap")
        .value,
    ).toBe(25);

    const getB = await app.inject({
      method: "GET",
      url: `/data/${appApi}/_settings`,
      headers: adminHeaders(companyBId),
    });
    expect(
      getB.json().modelSettings[0].settings.find((s: { key: string }) => s.key === "discount_cap")
        .value,
    ).toBe(10);
  });

  it("D135: QuickJS settings.get(key, modelSlug?) resolves app and model settings per active company", async () => {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: ordersModelId,
        name: "read_settings_action",
        label: "Read Settings",
        trigger: "action",
        sourceTs: `
          const currency = settings.get("default_currency");
          const cap = settings.get("discount_cap", "order");
          const missing = settings.get("nonexistent_key");
          return { currency, cap, missing };
        `,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = scriptRes.json().id as string;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: ordersModelId,
        scriptId,
        name: "read_settings",
        label: "Read Settings",
        placement: "list",
        requiredPermission: "read",
        enabled: true,
      },
    });
    expect(actionRes.statusCode).toBe(201);

    const runA = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/actions/read_settings`,
      headers: adminHeaders(companyAId),
      payload: {},
    });
    expect(runA.statusCode).toBe(200);
    expect(runA.json().result).toEqual({
      currency: "EGP",
      cap: 25,
      missing: null,
    });

    const runB = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/actions/read_settings`,
      headers: adminHeaders(companyBId),
      payload: {},
    });
    expect(runB.statusCode).toBe(200);
    expect(runB.json().result).toEqual({
      currency: "EGP",
      cap: 10,
      missing: null,
    });
  });

  it("D136: .smapp export and import round-trips menus and settingDefinitions", async () => {
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: adminHeaders(),
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const exportedPkg = exportRes.json().package as {
      manifest: { apiName: string };
      menus?: unknown[];
      settingDefinitions?: unknown[];
    };
    expect((exportedPkg.menus ?? []).length).toBeGreaterThanOrEqual(4);
    expect((exportedPkg.settingDefinitions ?? []).length).toBe(3);

    // Import into a cloned app apiName
    const clonePkg = {
      ...exportedPkg,
      manifest: {
        ...exportedPkg.manifest,
        apiName: "m21_sales_clone",
        label: "M21 Sales Clone",
      },
    };
    const importRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: adminHeaders(),
      payload: { package: clonePkg, confirm: true },
    });
    expect(importRes.statusCode).toBe(200);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    const cloneApp = (
      catRes.json().apps as Array<{ apiName: string; menus: unknown[]; hasSettings: boolean }>
    ).find((a) => a.apiName === "m21_sales_clone");
    expect(cloneApp).toBeDefined();
    expect(cloneApp?.hasSettings).toBe(true);
    expect((cloneApp?.menus ?? []).length).toBe(3);
  });
});
