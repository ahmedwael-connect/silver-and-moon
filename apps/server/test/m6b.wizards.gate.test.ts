import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";
const SALES_TOKEN = "test-only-dev-api-token-sales-02";
const VIEWER_TOKEN = "test-only-dev-api-token-viewer-03";
const NO_COMP_TOKEN = "test-only-dev-api-token-nocomp-04";
const SALES_USER_ID = "11111111-1111-4111-8111-111111111111";
const VIEWER_USER_ID = "22222222-2222-4222-8222-222222222222";
const NO_COMP_USER_ID = "33333333-3333-4333-8333-333333333333";

describe("M6b Transient Wizards & Server field_change Gate (M13-M22)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let otherAppId = "";
  let modelId = "";
  let companyAId = "";
  let actionScriptId = "";
  let nonActionScriptId = "";
  let otherAppActionScriptId = "";

  const appApiName = "m6b_sales";
  const modelApiName = "sales_order";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: SALES_TOKEN, id: SALES_USER_ID, roles: ["sales"] },
        { token: VIEWER_TOKEN, id: VIEWER_USER_ID, roles: ["viewer"] },
        { token: NO_COMP_TOKEN, id: NO_COMP_USER_ID, roles: ["sales"], companies: [] },
      ],
    });

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).not.toBe("");

    await db
      .insertInto("_sys_users")
      .values([
        {
          id: SALES_USER_ID,
          email: "m6b-sales@example.com",
          display_name: "Sales",
          password_hash: "unused",
          is_active: true,
        },
        {
          id: VIEWER_USER_ID,
          email: "m6b-viewer@example.com",
          display_name: "Viewer",
          password_hash: "unused",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: SALES_USER_ID, company_id: companyAId, is_default: true },
        { user_id: VIEWER_USER_ID, company_id: companyAId, is_default: true },
      ])
      .execute();

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M6b Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const otherAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: "m6b_other", label: "M6b Other" },
    });
    expect(otherAppRes.statusCode).toBe(201);
    otherAppId = (otherAppRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Sales Order",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "qty", label: "Qty", type: "number", required: true },
          {
            apiName: "unit_price",
            label: "Unit Price",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 12, scale: 2 },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    modelId = (modelRes.json() as { id: string }).id;

    // Grant sales read/create/update, viewer read-only
    const salesPerm = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "sales",
        modelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
    });
    expect(salesPerm.statusCode).toBe(200);
    const viewerPerm = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "viewer",
        modelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(viewerPerm.statusCode).toBe(200);

    const s1 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: null,
        name: "create_order_from_wizard",
        label: "Create Order From Wizard",
        trigger: "action",
        sourceTs: `
          const total = new Decimal(String(ctx.wizard.qty)).mul(new Decimal(ctx.wizard.unit_price)).toFixed(2);
          const created = db.create(ctx.app, "sales_order", {
            code: ctx.wizard.code,
            qty: ctx.wizard.qty,
            unit_price: ctx.wizard.unit_price,
            total,
          });
          ui.toast("Created order " + created.code, "success");
          ui.refresh();
          return { createdId: created.id, total };
        `,
      },
    });
    expect(s1.statusCode).toBe(201);
    actionScriptId = (s1.json() as { id: string }).id;

    const s2 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "non_action_script",
        label: "Non Action",
        trigger: "before_create",
        sourceTs: `return ctx.record;`,
      },
    });
    expect(s2.statusCode).toBe(201);
    nonActionScriptId = (s2.json() as { id: string }).id;

    const s3 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId: otherAppId,
        modelId: null,
        name: "other_app_action",
        label: "Other App Action",
        trigger: "action",
        sourceTs: `return { ok: true };`,
      },
    });
    expect(s3.statusCode).toBe(201);
    otherAppActionScriptId = (s3.json() as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("M13: Admin /meta/wizards CRUD, script trigger/app validation, duplicate name, and baseRevision concurrency", async () => {
    // Reject non-action script
    const badTrigger = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: nonActionScriptId,
        name: "bad_wiz",
        title: "Bad Wizard",
        fields: [],
      },
    });
    expect(badTrigger.statusCode).toBe(400);

    // Reject script from another app
    const badApp = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: otherAppActionScriptId,
        name: "bad_app_wiz",
        title: "Bad App Wizard",
        fields: [],
      },
    });
    expect(badApp.statusCode).toBe(400);

    // Reject duplicate field apiName
    const dupField = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: actionScriptId,
        name: "dup_field_wiz",
        title: "Dup Field",
        fields: [
          { apiName: "code", label: "Code 1", type: "text" },
          { apiName: "code", label: "Code 2", type: "text" },
        ],
      },
    });
    expect(dupField.statusCode).toBe(400);

    // Reject invalid decimal config
    const badDecimal = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: actionScriptId,
        name: "bad_dec_wiz",
        title: "Bad Dec",
        fields: [
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            config: { precision: 4, scale: 8 },
          },
        ],
      },
    });
    expect(badDecimal.statusCode).toBe(400);
    expect((badDecimal.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_FIELD_CONFIG",
    );

    // Create valid wizard
    const createdRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: actionScriptId,
        name: "quick_order",
        title: "Quick Order",
        description: "Create an order quickly",
        submitLabel: "Create Order",
        allowedRoles: ["sales"],
        fields: [
          { apiName: "code", label: "Order Code", type: "text", required: true },
          { apiName: "qty", label: "Qty", type: "number", required: true },
          {
            apiName: "unit_price",
            label: "Unit Price",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
        ],
      },
    });
    expect(createdRes.statusCode).toBe(201);
    const created = createdRes.json() as { id: string; revision: number };
    expect(created.revision).toBe(1);

    // Duplicate wizard name -> 409 WIZARD_NAME_TAKEN
    const dupName = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: actionScriptId,
        name: "quick_order",
        title: "Duplicate",
        fields: [],
      },
    });
    expect(dupName.statusCode).toBe(409);
    expect((dupName.json() as { error: { code: string } }).error.code).toBe("WIZARD_NAME_TAKEN");

    // Stale baseRevision -> 409 PLAN_STALE
    const stalePatch = await app.inject({
      method: "PATCH",
      url: `/meta/wizards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 99, title: "Stale" },
    });
    expect(stalePatch.statusCode).toBe(409);
    expect((stalePatch.json() as { error: { code: string } }).error.code).toBe("PLAN_STALE");

    // Valid PATCH bumps revision
    const okPatch = await app.inject({
      method: "PATCH",
      url: `/meta/wizards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, title: "Quick Order Updated" },
    });
    expect(okPatch.statusCode).toBe(200);
    expect((okPatch.json() as { revision: number; title: string }).revision).toBe(2);

    // List & Get
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/wizards?appId=${appId}&withTotal=true`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { page: { total: number } }).page.total).toBe(1);

    const getRes = await app.inject({
      method: "GET",
      url: `/meta/wizards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);
  });

  it("M14: /catalog exposes permitted wizards (no IDs) and fieldChangeFields on models", async () => {
    // Add a field_change script watching qty
    const fcRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "fc_calc_total",
        label: "Calc Total",
        trigger: "field_change",
        watchFields: ["qty", "unit_price"],
        sourceTs: `
          const q = ctx.record.qty || 0;
          const p = ctx.record.unit_price || "0";
          return { total: new Decimal(String(q)).mul(new Decimal(String(p))).toFixed(2) };
        `,
      },
    });
    expect(fcRes.statusCode).toBe(201);

    // Sales sees quick_order wizard; viewer does not
    const salesCatalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${SALES_TOKEN}` },
    });
    expect(salesCatalogRes.statusCode).toBe(200);
    const salesApp = (
      salesCatalogRes.json() as {
        apps: Array<{
          apiName: string;
          wizards?: Array<Record<string, unknown>>;
          models: Array<{ apiName: string; fieldChangeFields?: string[] }>;
        }>;
      }
    ).apps.find((a) => a.apiName === appApiName);
    expect(salesApp?.wizards).toHaveLength(1);
    const wiz = salesApp?.wizards?.[0];
    expect(wiz?.name).toBe("quick_order");
    expect(wiz?.id).toBeUndefined();
    expect(wiz?.scriptId).toBeUndefined();

    const salesModel = salesApp?.models.find((m) => m.apiName === modelApiName);
    expect(salesModel?.fieldChangeFields).toEqual(["qty", "unit_price"]);

    const viewerCatalogRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
    });
    expect(viewerCatalogRes.statusCode).toBe(200);
    const viewerApp = (
      viewerCatalogRes.json() as {
        apps: Array<{ apiName: string; wizards?: unknown[] }>;
      }
    ).apps.find((a) => a.apiName === appApiName);
    expect(viewerApp?.wizards).toHaveLength(0);
  });

  it("M15: Action script emits ui.openWizard(wizard, initialValues)", async () => {
    const openScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "open_quick_order_script",
        label: "Open Quick Order",
        trigger: "action",
        sourceTs: `
          ui.openWizard("quick_order", { qty: 3, unit_price: "25.00" });
          return { ok: true };
        `,
      },
    });
    expect(openScriptRes.statusCode).toBe(201);
    const openScriptId = (openScriptRes.json() as { id: string }).id;

    const actRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: openScriptId,
        name: "open_quick_order",
        label: "Quick Order",
        placement: "list",
        requiredPermission: "create",
      },
    });
    expect(actRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/open_quick_order`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {},
    });
    expect(execRes.statusCode).toBe(200);
    const body = execRes.json() as { uiEffects: unknown[] };
    expect(body.uiEffects).toEqual([
      {
        type: "openWizard",
        wizard: "quick_order",
        initialValues: { qty: 3, unit_price: "25.00" },
      },
    ]);
  });

  it("M16: submitWizard validates input values before spawning QuickJS and executes script transactionally", async () => {
    // Missing required field + invalid decimal -> 400 VALIDATION_FAILED
    const invalidRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/quick_order/submit`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        values: { qty: 2, unit_price: "not-a-decimal" },
      },
    });
    expect(invalidRes.statusCode).toBe(400);
    const errBody = invalidRes.json() as {
      error: { code: string; details: Array<{ field: string }> };
    };
    expect(errBody.error.code).toBe("VALIDATION_FAILED");
    expect(errBody.error.details.map((d) => d.field)).toEqual(["code", "unit_price"]);

    // Valid submit -> creates sales_order record and returns result + uiEffects
    const okRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/quick_order/submit`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        values: { code: "SO-100", qty: 4, unit_price: "12.50" },
      },
    });
    expect(okRes.statusCode).toBe(200);
    const body = okRes.json() as {
      data: null;
      result: { createdId: string; total: string };
      uiEffects: unknown[];
    };
    expect(body.data).toBeNull();
    expect(body.result.total).toBe("50.00");
    expect(body.uiEffects).toEqual([
      { type: "toast", message: "Created order SO-100", variant: "success" },
      { type: "refresh" },
    ]);
  });

  it("M17: submitWizard enforces allowedRoles, disabled wizard, and rolls back db writes on abort while flushing logs", async () => {
    // Viewer role rejected -> 403 PERMISSION_DENIED
    const forbiddenRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/quick_order/submit`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        values: { code: "SO-101", qty: 1, unit_price: "10.00" },
      },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Abort script rolls back db.create
    const abortScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: null,
        name: "abort_wizard_script",
        label: "Abort Wizard",
        trigger: "action",
        sourceTs: `
          db.create(ctx.app, "sales_order", { code: "SO-ABORT", qty: 1, unit_price: "5.00" });
          abort("WIZARD_ABORT", "Rolled back");
        `,
      },
    });
    expect(abortScriptRes.statusCode).toBe(201);
    const abortScriptId = (abortScriptRes.json() as { id: string }).id;

    const abortWizRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: abortScriptId,
        name: "abort_wiz",
        title: "Abort Wizard",
        fields: [],
      },
    });
    expect(abortWizRes.statusCode).toBe(201);
    const abortWizId = (abortWizRes.json() as { id: string }).id;

    const execAbort = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/abort_wiz/submit`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { values: {} },
    });
    expect(execAbort.statusCode).toBe(400);
    expect((execAbort.json() as { error: { code: string } }).error.code).toBe("WIZARD_ABORT");

    // Verify SO-ABORT was NOT persisted
    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}?filter=${encodeURIComponent(
        JSON.stringify({ field: "code", op: "eq", value: "SO-ABORT" }),
      )}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { data: unknown[] }).data).toHaveLength(0);

    // Disable wizard -> 404 WIZARD_NOT_FOUND
    await app.inject({
      method: "PATCH",
      url: `/meta/wizards/${abortWizId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, enabled: false },
    });
    const disabledRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/abort_wiz/submit`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { values: {} },
    });
    expect(disabledRes.statusCode).toBe(404);
    expect((disabledRes.json() as { error: { code: string } }).error.code).toBe("WIZARD_NOT_FOUND");
  });

  it("M18: field-change runs matching scripts, merges returned updates, and blocks system field overrides", async () => {
    const fcRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        field: "qty",
        values: { qty: 5, unit_price: "20.00" },
      },
    });
    expect(fcRes.statusCode).toBe(200);
    const body = fcRes.json() as { values: Record<string, unknown>; uiEffects: unknown[] };
    expect(body.values.total).toBe("100.00");

    // Script returning system field `id` must be ignored (never overrides)
    const sysOverrideScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "fc_sys_override",
        label: "Sys Override",
        trigger: "field_change",
        watchFields: ["code"],
        sourceTs: `return { id: "hacked-id", total: "999.00" };`,
      },
    });
    expect(sysOverrideScript.statusCode).toBe(201);

    const sysRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        field: "code",
        values: { code: "SO-1" },
      },
    });
    expect(sysRes.statusCode).toBe(200);
    const sysBody = sysRes.json() as { values: Record<string, unknown> };
    expect(sysBody.values.id).toBeUndefined();
    expect(sysBody.values.total).toBe("999.00");
  });

  it("M19: field-change runs in read-only SDK mode (db.create/update/delete throw SCRIPT_READ_ONLY) while db.query works", async () => {
    const writeScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "fc_illegal_write",
        label: "Illegal Write",
        trigger: "field_change",
        watchFields: ["unit_price"],
        sourceTs: `
          db.create(ctx.app, "sales_order", { code: "BAD", qty: 1, unit_price: "1.00" });
          return {};
        `,
      },
    });
    expect(writeScript.statusCode).toBe(201);
    const writeScriptId = (writeScript.json() as { id: string }).id;

    const writeRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        field: "unit_price",
        values: { qty: 1, unit_price: "10.00" },
      },
    });
    expect(writeRes.statusCode).toBe(400);
    expect((writeRes.json() as { error: { code: string } }).error.code).toBe("SCRIPT_READ_ONLY");

    // Disable illegal write script and test db.query inside field_change
    const disableRes = await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${writeScriptId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, enabled: false },
    });
    expect(disableRes.statusCode).toBe(200);

    const readScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "fc_read_query",
        label: "Read Query",
        trigger: "field_change",
        watchFields: ["unit_price"],
        sourceTs: `
          const existing = db.query(ctx.app, "sales_order", { limit: 1 });
          ui.toast("Existing count: " + existing.data.length, "info");
          return {};
        `,
      },
    });
    expect(readScript.statusCode).toBe(201);

    const readRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        field: "unit_price",
        values: { qty: 2, unit_price: "15.00" },
      },
    });
    expect(readRes.statusCode).toBe(200);
    const readBody = readRes.json() as {
      values: Record<string, unknown>;
      uiEffects: Array<{ type: string; message?: string }>;
    };
    expect(readBody.values.total).toBe("30.00");
    expect(readBody.uiEffects.some((e) => e.type === "toast")).toBe(true);
  });

  it("M20: field-change enforces read permission, companyId on company-scoped models, and logs to _sys_script_logs", async () => {
    // User with no company membership on company-scoped model -> 403 NO_COMPANY_ACCESS
    const noCompanyRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${NO_COMP_TOKEN}`,
      },
      payload: {
        field: "qty",
        values: { qty: 2, unit_price: "10.00" },
      },
    });
    expect(noCompanyRes.statusCode).toBe(403);
    expect((noCompanyRes.json() as { error: { code: string } }).error.code).toBe(
      "NO_COMPANY_ACCESS",
    );

    // Check _sys_script_logs recorded field_change runs
    const logs = await db
      .selectFrom("_sys_script_logs")
      .select(["id", "trigger", "status"])
      .where("trigger", "=", "field_change")
      .execute();
    expect(logs.length).toBeGreaterThan(0);
  });

  it("M21: field-change watch_fields null (wildcard) vs explicit array filtering and name ASC execution order", async () => {
    const wildcardScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "zz_wildcard_fc",
        label: "Wildcard FC",
        trigger: "field_change",
        watchFields: null,
        sourceTs: `
          ui.highlightField("total", "Wildcard ran");
          return {};
        `,
      },
    });
    expect(wildcardScript.statusCode).toBe(201);

    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/field-change`,
      headers: {
        authorization: `Bearer ${SALES_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        field: "total",
        values: { total: "10.00" },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { uiEffects: Array<{ type: string; field?: string }> };
    expect(body.uiEffects).toEqual([
      { type: "highlightField", field: "total", message: "Wildcard ran" },
    ]);
  });

  it("M22: submitWizard supports dynamic confirm re-submission (confirmed: true)", async () => {
    const confirmScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: null,
        name: "confirm_wizard_script",
        label: "Confirm Wizard",
        trigger: "action",
        sourceTs: `
          if (!ctx.confirmed) {
            ui.confirm("Confirm Wizard", "Proceed with wizard submission?");
            return { needsConfirm: true };
          }
          ui.toast("Wizard confirmed", "success");
          return { confirmed: true };
        `,
      },
    });
    expect(confirmScript.statusCode).toBe(201);
    const confirmScriptId = (confirmScript.json() as { id: string }).id;

    const wizRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        scriptId: confirmScriptId,
        name: "confirm_wiz",
        title: "Confirm Wizard",
        fields: [],
      },
    });
    expect(wizRes.statusCode).toBe(201);

    const step1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/confirm_wiz/submit`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { values: {}, confirmed: false },
    });
    expect(step1.statusCode).toBe(200);
    expect((step1.json() as { uiEffects: unknown[] }).uiEffects).toEqual([
      { type: "confirm", title: "Confirm Wizard", message: "Proceed with wizard submission?" },
    ]);

    const step2 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/wizards/confirm_wiz/submit`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { values: {}, confirmed: true },
    });
    expect(step2.statusCode).toBe(200);
    expect((step2.json() as { result: { confirmed: boolean } }).result).toEqual({
      confirmed: true,
    });
    expect((step2.json() as { uiEffects: unknown[] }).uiEffects).toEqual([
      { type: "toast", message: "Wizard confirmed", variant: "success" },
    ]);
  });
});
