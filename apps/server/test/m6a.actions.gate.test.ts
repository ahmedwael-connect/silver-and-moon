import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";
const SALES_TOKEN = "test-only-dev-api-token-sales-02";
const VIEWER_TOKEN = "test-only-dev-api-token-viewer-03";
const SALES_USER_ID = "11111111-1111-4111-8111-111111111111";
const VIEWER_USER_ID = "22222222-2222-4222-8222-222222222222";

describe("M6a UI Effect Protocol & Custom Actions Gate (M01-M10)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;

  let appId = "";
  let otherAppId = "";
  let modelId = "";
  let companyAId = "";
  let companyBId = "";
  let actionScriptId = "";
  let nonActionScriptId = "";
  let otherAppActionScriptId = "";

  const appApiName = "m6a_sales";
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
      ],
    });
    meta = new MetadataService(db);

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).not.toBe("");

    const compBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "SUBB", name: "Subsidiary B" },
    });
    expect(compBRes.statusCode).toBe(201);
    companyBId = (compBRes.json() as { data: { id: string } }).data.id;

    // Give sales & viewer memberships to Company A
    await db
      .insertInto("_sys_users")
      .values([
        {
          id: SALES_USER_ID,
          email: "sales@example.com",
          display_name: "Sales",
          password_hash: "unused",
          is_active: true,
        },
        {
          id: VIEWER_USER_ID,
          email: "viewer@example.com",
          display_name: "Viewer",
          password_hash: "unused",
          is_active: true,
        },
      ])
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: SALES_USER_ID, company_id: companyAId, is_default: true },
        { user_id: VIEWER_USER_ID, company_id: companyAId, is_default: true },
      ])
      .execute();

    const createdApp = await meta.createApp({ apiName: appApiName, label: "M6a Sales" });
    appId = createdApp.id;
    const createdOtherApp = await meta.createApp({ apiName: "m6a_other", label: "Other App" });
    otherAppId = createdOtherApp.id;

    const createdModel = await meta.createModel(appId, {
      apiName: modelApiName,
      label: "Sales Order",
      scope: "company",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true },
        { apiName: "status", label: "Status", type: "text", required: true },
        {
          apiName: "total",
          label: "Total",
          type: "decimal",
          required: false,
          config: { precision: 12, scale: 2 },
        },
      ],
    });
    modelId = createdModel.id;

    // Grant permissions: sales = read/create/update; viewer = read only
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

    // Helper scripts
    const s1 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "approve_order",
        label: "Approve Order",
        trigger: "action",
        sourceTs: `
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "approved" });
          ui.toast("Order approved", "success");
          ui.highlightField("status", "Approved");
          ui.refresh();
          return { approved: true };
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
        name: "hook_not_action",
        label: "Before Create Hook",
        trigger: "before_create",
        sourceTs: "return {};",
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
        name: "other_app_action",
        label: "Other App Action",
        trigger: "action",
        sourceTs: "return {};",
      },
    });
    expect(s3.statusCode).toBe(201);
    otherAppActionScriptId = (s3.json() as { id: string }).id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("M01: Admin /meta/actions CRUD, script trigger/app validation, visibilityExpr validation, duplicate name, and baseRevision conflict", async () => {
    // Reject non-action script
    const badTrigger = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: nonActionScriptId,
        name: "bad_trigger",
        label: "Bad Trigger",
      },
    });
    expect(badTrigger.statusCode).toBe(400);

    // Reject script from another app
    const badApp = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: otherAppActionScriptId,
        name: "bad_app",
        label: "Bad App",
      },
    });
    expect(badApp.statusCode).toBe(400);

    // Reject invalid visibilityExpr syntax
    const badExpr = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "bad_expr",
        label: "Bad Expr",
        visibilityExpr: "status == ",
      },
    });
    expect(badExpr.statusCode).toBe(400);
    expect((badExpr.json() as { error: { code: string } }).error.code).toBe(
      "RULE_EXPRESSION_INVALID",
    );

    // Reject unknown field in visibilityExpr
    const unknownField = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "unknown_field_expr",
        label: "Unknown Field",
        visibilityExpr: 'nonexistent == "x"',
      },
    });
    expect(unknownField.statusCode).toBe(400);

    // Create valid action
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "crud_test_action",
        label: "CRUD Action",
        placement: "form",
        variant: "default",
        requiredPermission: "update",
        allowedRoles: ["sales"],
        visibilityExpr: 'status == "draft"',
        position: 5,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as { id: string; revision: number; label: string };
    expect(created.revision).toBe(1);

    // Duplicate name -> 409 ACTION_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "crud_test_action",
        label: "Dup",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe("ACTION_NAME_TAKEN");

    // Get + List
    const getRes = await app.inject({
      method: "GET",
      url: `/meta/actions/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);

    const listRes = await app.inject({
      method: "GET",
      url: `/meta/actions?modelId=${modelId}&withTotal=true`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { total: number }).total).toBeGreaterThanOrEqual(1);

    // Patch + stale baseRevision -> 409 PLAN_STALE
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/actions/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Updated CRUD Action" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { revision: number }).revision).toBe(2);

    const staleRes = await app.inject({
      method: "PATCH",
      url: `/meta/actions/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Stale" },
    });
    expect(staleRes.statusCode).toBe(409);
    expect((staleRes.json() as { error: { code: string } }).error.code).toBe("PLAN_STALE");

    // Delete
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/actions/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("M02: Catalog exposes permitted actions without internal IDs and respects requiredPermission & allowedRoles", async () => {
    const aRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "approve_order_btn",
        label: "Approve Order",
        placement: "form",
        requiredPermission: "update",
        allowedRoles: ["sales"],
        position: 1,
      },
    });
    expect(aRes.statusCode).toBe(201);

    // Sales user sees approve_order_btn without internal IDs
    const salesCat = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${SALES_TOKEN}` },
    });
    expect(salesCat.statusCode).toBe(200);
    const salesModel = (
      salesCat.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; actions?: Array<Record<string, unknown>> }>;
        }>;
      }
    ).apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(salesModel?.actions?.some((a) => a.name === "approve_order_btn")).toBe(true);
    const firstAction = salesModel?.actions?.[0];
    expect(firstAction).toBeDefined();
    expect(firstAction).not.toHaveProperty("id");
    expect(firstAction).not.toHaveProperty("scriptId");
    expect(firstAction).not.toHaveProperty("modelId");

    // Viewer user lacks update permission -> does NOT see approve_order_btn
    const viewerCat = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
    });
    expect(viewerCat.statusCode).toBe(200);
    const viewerModel = (
      viewerCat.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; actions?: Array<Record<string, unknown>> }>;
        }>;
      }
    ).apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(viewerModel?.actions?.some((a) => a.name === "approve_order_btn")).toBe(false);
  });

  it("M03: Record action execution mutates record inside trx, returns updated data, result, uiEffects, and logs run", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { code: "SO-001", status: "draft", total: "100.00" },
    });
    expect(createRec.statusCode).toBe(201);
    const recordId = (createRec.json() as { data: { id: string } }).data.id;

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/approve_order_btn`,
      headers: { authorization: `Bearer ${SALES_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(200);
    const body = execRes.json() as {
      data: { id: string; status: string };
      result: { approved: boolean };
      uiEffects: Array<{ type: string }>;
    };
    expect(body.data.status).toBe("approved");
    expect(body.result).toEqual({ approved: true });
    expect(body.uiEffects.map((e) => e.type)).toEqual(["toast", "highlightField", "refresh"]);

    const logRow = await db
      .selectFrom("_sys_script_logs")
      .select(["status", "trigger"])
      .where("script_id", "=", actionScriptId)
      .orderBy("created_at", "desc")
      .limit(1)
      .executeTakeFirst();
    expect(logRow?.status).toBe("ok");
    expect(logRow?.trigger).toBe("action");
  });

  it("M04: Model/list action execution runs without recordId (ctx.record === null) and returns data: null", async () => {
    const listScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "list_summary_script",
        label: "List Summary",
        trigger: "action",
        sourceTs: `
          if (ctx.record !== null) {
            abort("INVALID_INPUT", "Expected null record for list action");
          }
          ui.toast("Summary ready", "info");
          ui.navigate("/c/MAIN/apps/${appApiName}/${modelApiName}/new");
          return { count: 1 };
        `,
      },
    });
    expect(listScriptRes.statusCode).toBe(201);
    const listScriptId = (listScriptRes.json() as { id: string }).id;

    const listActRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: listScriptId,
        name: "list_summary",
        label: "List Summary",
        placement: "list",
        requiredPermission: "read",
      },
    });
    expect(listActRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/list_summary`,
      headers: { authorization: `Bearer ${VIEWER_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(200);
    const body = execRes.json() as {
      data: null;
      result: { count: number };
      uiEffects: Array<{ type: string; path?: string }>;
    };
    expect(body.data).toBeNull();
    expect(body.result).toEqual({ count: 1 });
    expect(body.uiEffects[0]?.type).toBe("toast");
    expect(body.uiEffects[1]?.type).toBe("navigate");
  });

  it("M05: Placement enforcement rejects form action on list endpoint and list action on record endpoint, while allowing both", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { code: "SO-002", status: "draft" },
    });
    const recordId = (createRec.json() as { data: { id: string } }).data.id;

    // Form action on list endpoint -> 400
    const formOnList = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/approve_order_btn`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(formOnList.statusCode).toBe(400);

    // List action on record endpoint -> 400
    const listOnForm = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/list_summary`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(listOnForm.statusCode).toBe(400);

    // "both" placement works on both
    const bothScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "both_script",
        label: "Both Script",
        trigger: "action",
        sourceTs: "return { hasRecord: ctx.record !== null };",
      },
    });
    const bothScriptId = (bothScriptRes.json() as { id: string }).id;
    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: bothScriptId,
        name: "both_action",
        label: "Both Action",
        placement: "both",
        requiredPermission: "read",
      },
    });

    const onList = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/both_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(onList.statusCode).toBe(200);
    expect((onList.json() as { result: { hasRecord: boolean } }).result.hasRecord).toBe(false);

    const onForm = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/both_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(onForm.statusCode).toBe(200);
    expect((onForm.json() as { result: { hasRecord: boolean } }).result.hasRecord).toBe(true);
  });

  it("M06: Enforces model permission, allowedRoles, and cross-company isolation (404 RECORD_NOT_FOUND)", async () => {
    const createRecA = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { code: "SO-ISO", status: "draft" },
    });
    const recAId = (createRecA.json() as { data: { id: string } }).data.id;

    // Viewer lacks update permission -> 403
    const viewerExec = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recAId}/actions/approve_order_btn`,
      headers: { authorization: `Bearer ${VIEWER_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(viewerExec.statusCode).toBe(403);

    // Role restriction: viewer-only role fails for sales user
    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "manager_only_action",
        label: "Manager Only",
        placement: "form",
        requiredPermission: "read",
        allowedRoles: ["manager"],
      },
    });
    const salesDenied = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recAId}/actions/manager_only_action`,
      headers: { authorization: `Bearer ${SALES_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(salesDenied.statusCode).toBe(403);

    // Cross-company isolation: admin querying Company A record from Company B -> 404 RECORD_NOT_FOUND
    const crossCompany = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recAId}/actions/approve_order_btn`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyBId },
      payload: {},
    });
    expect(crossCompany.statusCode).toBe(404);
    expect((crossCompany.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_NOT_FOUND",
    );
  });

  it("M07: Transactional rollback on abort() reverts db writes while flushing _sys_script_logs", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { code: "SO-ROLLBACK", status: "draft" },
    });
    const recordId = (createRec.json() as { data: { id: string } }).data.id;

    const abortScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "abort_after_write",
        label: "Abort After Write",
        trigger: "action",
        sourceTs: `
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "approved" });
          abort("SCRIPT_ABORTED", "Intentional rollback");
        `,
      },
    });
    const abortScriptId = (abortScriptRes.json() as { id: string }).id;

    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: abortScriptId,
        name: "abort_action",
        label: "Abort Action",
        placement: "form",
        requiredPermission: "update",
      },
    });

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/abort_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(400);

    // Record status must remain "draft"
    const getRec = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect((getRec.json() as { data: { status: string } }).data.status).toBe("draft");

    // Log must still be persisted
    const logRow = await db
      .selectFrom("_sys_script_logs")
      .select(["status", "error_message"])
      .where("script_id", "=", abortScriptId)
      .orderBy("created_at", "desc")
      .limit(1)
      .executeTakeFirst();
    expect(logRow?.status).toBe("aborted");
    expect(logRow?.error_message).toContain("Intentional rollback");
  });

  it("M08: Dynamic confirm flow returns ui.confirm when ctx.confirmed is false and mutates when confirmed is true", async () => {
    const createRec = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { code: "SO-CONF", status: "draft" },
    });
    const recordId = (createRec.json() as { data: { id: string } }).data.id;

    const confScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "confirm_flow_script",
        label: "Confirm Flow",
        trigger: "action",
        sourceTs: `
          if (!ctx.confirmed) {
            ui.confirm("Confirm?", "Really approve?");
            return { confirmed: false };
          }
          db.update(ctx.app, ctx.model, ctx.record.id, { status: "approved" });
          return { confirmed: true };
        `,
      },
    });
    const confScriptId = (confScriptRes.json() as { id: string }).id;

    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: confScriptId,
        name: "confirm_action",
        label: "Confirm Action",
        placement: "form",
        requiredPermission: "update",
      },
    });

    const first = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/confirm_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as {
      data: { status: string };
      uiEffects: Array<{ type: string }>;
    };
    expect(firstBody.data.status).toBe("draft");
    expect(firstBody.uiEffects).toEqual([
      { type: "confirm", title: "Confirm?", message: "Really approve?" },
    ]);

    const second = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/actions/confirm_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { confirmed: true },
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { data: { status: string } }).data.status).toBe("approved");
  });

  it("M09: ui.navigate rejects unsafe paths inside QuickJS and uiEffects are capped at 20 per run", async () => {
    for (const unsafe of [
      "javascript:alert(1)",
      "https://evil.com",
      "//evil.com/path",
      "/foo\\bar",
    ]) {
      const sRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId,
          modelId,
          name: `unsafe_nav_${Math.random().toString(36).slice(2, 8)}`,
          label: "Unsafe Nav",
          trigger: "action",
          sourceTs: `ui.navigate(${JSON.stringify(unsafe)}); return {};`,
        },
      });
      const sId = (sRes.json() as { id: string }).id;
      const dryRes = await app.inject({
        method: "POST",
        url: `/meta/scripts/${sId}/test`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {},
      });
      expect(dryRes.statusCode).toBe(200);
      expect((dryRes.json() as { status: string }).status).toBe("error");
    }

    // 20 effect cap
    const capScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "cap_20_effects",
        label: "Cap 20",
        trigger: "action",
        sourceTs: `
          for (var i = 0; i < 30; i += 1) {
            ui.toast("msg-" + i, "info");
          }
          return { ok: true };
        `,
      },
    });
    const capScriptId = (capScriptRes.json() as { id: string }).id;
    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: capScriptId,
        name: "cap_action",
        label: "Cap Action",
        placement: "list",
        requiredPermission: "read",
      },
    });

    const execCap = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/cap_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execCap.statusCode).toBe(200);
    expect((execCap.json() as { uiEffects: unknown[] }).uiEffects).toHaveLength(20);
  });

  it("M10: Disabled action returns 404 ACTION_NOT_FOUND and is excluded from /catalog", async () => {
    const createAct = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: actionScriptId,
        name: "disabled_action",
        label: "Disabled Action",
        placement: "list",
        requiredPermission: "read",
        enabled: false,
      },
    });
    expect(createAct.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/disabled_action`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(404);
    expect((execRes.json() as { error: { code: string } }).error.code).toBe("ACTION_NOT_FOUND");

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const model = (
      catRes.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; actions?: Array<{ name: string }> }>;
        }>;
      }
    ).apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(model?.actions?.some((a) => a.name === "disabled_action")).toBe(false);
  });
});
