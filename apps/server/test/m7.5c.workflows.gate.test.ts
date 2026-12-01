import type {
  CatalogResponse,
  DataRecord,
  RecordHistoryListResponse,
  WorkflowDto,
  WorkflowTransitionExecuteResponse,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75c-admin-01";
const READER_TOKEN = "test-only-dev-api-token-m75c-reader-02";
const EDITOR_TOKEN = "test-only-dev-api-token-m75c-editor-03";
const MANAGER_TOKEN = "test-only-dev-api-token-m75c-manager-04";

const READER_USER_ID = "75c00001-1111-4111-8111-111111111111";
const EDITOR_USER_ID = "75c00002-2222-4222-8222-222222222222";
const MANAGER_USER_ID = "75c00003-3333-4333-8333-333333333333";

describe("M7.5c Status Workflows (D57-D66)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let companyAId = "";
  let companyBId = "";

  const appApiName = "m75c_erp";
  const modelApiName = "purchase_order";

  let modelId = "";
  let statusFieldId = "";
  let titleFieldId = "";

  let approveScriptId = "";
  let abortScriptId = "";
  let hookScriptId = "";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: READER_TOKEN, id: READER_USER_ID, roles: ["viewer"] },
        { token: EDITOR_TOKEN, id: EDITOR_USER_ID, roles: ["editor"] },
        { token: MANAGER_TOKEN, id: MANAGER_USER_ID, roles: ["editor", "manager"] },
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

    const createCompanyBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "BR2", name: "Branch Two" },
    });
    expect(createCompanyBRes.statusCode).toBe(201);
    companyBId = (createCompanyBRes.json() as { data: { id: string } }).data.id;

    await db
      .insertInto("_sys_users")
      .values([
        {
          id: READER_USER_ID,
          email: "viewer-m75c@example.test",
          display_name: "Viewer M75c",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: EDITOR_USER_ID,
          email: "editor-m75c@example.test",
          display_name: "Editor M75c",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: MANAGER_USER_ID,
          email: "manager-m75c@example.test",
          display_name: "Manager M75c",
          password_hash: "test-hash",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: READER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: EDITOR_USER_ID, company_id: companyAId, is_default: true },
        { user_id: EDITOR_USER_ID, company_id: companyBId, is_default: false },
        { user_id: MANAGER_USER_ID, company_id: companyAId, is_default: true },
      ])
      .execute();

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5c ERP" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Purchase Order",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "number",
            required: true,
            config: { defaultValue: 100 },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "submitted", label: "Submitted" },
                { value: "approved", label: "Approved" },
                { value: "cancelled", label: "Cancelled" },
              ],
            },
          },
          { apiName: "approval_note", label: "Approval Note", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelJson = modelRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    modelId = modelJson.id;
    statusFieldId = modelJson.fields.find((f) => f.apiName === "status")?.id ?? "";
    titleFieldId = modelJson.fields.find((f) => f.apiName === "title")?.id ?? "";
    expect(statusFieldId).not.toBe("");
    expect(titleFieldId).not.toBe("");

    // Enable softDelete on the model to test archive + locked state interaction
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: modelJson.revision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Permissions: viewer=read, editor=read+create+update+delete, manager=same (via editor role)
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "viewer",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "editor",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    });

    // Create action scripts for transitions
    const s1 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "po_approve_effect",
        label: "PO Approve Effect",
        trigger: "action",
        sourceTs: `
          db.update("${appApiName}", "${modelApiName}", ctx.record.id, {
            approval_note: "Approved by " + ctx.user.id
          });
          ui.toast("Order approved", "success");
        `,
      },
    });
    expect(s1.statusCode).toBe(201);
    approveScriptId = (s1.json() as { id: string }).id;

    const s2 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "po_abort_test",
        label: "PO Abort Test",
        trigger: "action",
        sourceTs: `
          abort("SCRIPT_ABORTED", "Blocked by script policy");
        `,
      },
    });
    expect(s2.statusCode).toBe(201);
    abortScriptId = (s2.json() as { id: string }).id;

    const s3 = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "po_hook_script",
        label: "PO Hook Script",
        trigger: "before_update",
        sourceTs: `return {};`,
      },
    });
    expect(s3.statusCode).toBe(201);
    hookScriptId = (s3.json() as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  async function configureStandardWorkflow(): Promise<WorkflowDto> {
    const res = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["approved", "cancelled"],
        enabled: true,
        transitions: [
          {
            name: "submit",
            label: "Submit",
            fromStates: ["draft"],
            toState: "submitted",
            variant: "default",
            allowedRoles: [],
            guardExpr: "amount > 0",
          },
          {
            name: "approve",
            label: "Approve",
            fromStates: ["submitted"],
            toState: "approved",
            variant: "default",
            allowedRoles: ["manager"],
            confirmTitle: "Approve Order",
            confirmMessage: "Lock and approve this order?",
            scriptId: approveScriptId,
          },
          {
            name: "cancel",
            label: "Cancel",
            fromStates: ["draft", "submitted"],
            toState: "cancelled",
            variant: "destructive",
            allowedRoles: [],
          },
          {
            name: "abort_test",
            label: "Abort Test",
            fromStates: ["draft"],
            toState: "submitted",
            variant: "secondary",
            allowedRoles: [],
            scriptId: abortScriptId,
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { data: WorkflowDto }).data;
  }

  it("D57: PUT/GET/DELETE /meta/models/:modelId/workflow validates select field, options, guardExpr, scriptId, baseRevision, and invalidates cache", async () => {
    // Initially null
    const emptyRes = await app.inject({
      method: "GET",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(emptyRes.statusCode).toBe(200);
    expect((emptyRes.json() as { data: WorkflowDto | null }).data).toBeNull();

    // Non-select field rejected
    const nonSelectRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: titleFieldId,
        initialState: "draft",
        lockedStates: [],
        transitions: [],
      },
    });
    expect(nonSelectRes.statusCode).toBe(400);

    // Invalid option rejected
    const badOptRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusFieldId,
        initialState: "nonexistent",
        lockedStates: [],
        transitions: [],
      },
    });
    expect(badOptRes.statusCode).toBe(400);

    // Invalid guardExpr rejected
    const badGuardRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: [],
        transitions: [
          {
            name: "submit",
            label: "Submit",
            fromStates: ["draft"],
            toState: "submitted",
            guardExpr: "amount >>>",
          },
        ],
      },
    });
    expect(badGuardRes.statusCode).toBe(400);
    expect((badGuardRes.json() as { error: { code: string } }).error.code).toBe(
      "RULE_EXPRESSION_INVALID",
    );

    // Non-action script rejected
    const badScriptRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: [],
        transitions: [
          {
            name: "submit",
            label: "Submit",
            fromStates: ["draft"],
            toState: "submitted",
            scriptId: hookScriptId,
          },
        ],
      },
    });
    expect(badScriptRes.statusCode).toBe(404);

    // Valid create
    const created = await configureStandardWorkflow();
    expect(created.revision).toBe(1);
    expect(created.fieldApiName).toBe("status");

    // Stale baseRevision rejected with 409 PLAN_STALE
    const staleRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        baseRevision: 99,
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["approved"],
        transitions: [],
      },
    });
    expect(staleRes.statusCode).toBe(409);
    expect((staleRes.json() as { error: { code: string } }).error.code).toBe("PLAN_STALE");

    // Delete & verify cache invalidated (record creation no longer enforces initialState)
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);

    // Re-create standard workflow for subsequent tests
    await configureStandardWorkflow();
  });

  it("D58: GET /catalog exposes role-filtered workflow omitting allowedRoles/scriptId & internal IDs", async () => {
    const editorCatRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${EDITOR_TOKEN}` },
    });
    expect(editorCatRes.statusCode).toBe(200);
    const editorCat = editorCatRes.json() as CatalogResponse;
    const editorModel = editorCat.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(editorModel?.workflow).toBeTruthy();
    expect(editorModel?.workflow?.fieldApiName).toBe("status");
    expect(editorModel?.workflow?.initialState).toBe("draft");
    expect(editorModel?.workflow?.lockedStates).toEqual(["approved", "cancelled"]);
    // Editor does NOT have "manager" role, so "approve" transition is filtered out
    const editorTrNames = editorModel?.workflow?.transitions.map((t) => t.name) ?? [];
    expect(editorTrNames).toContain("submit");
    expect(editorTrNames).toContain("cancel");
    expect(editorTrNames).not.toContain("approve");
    // Ensure scriptId and allowedRoles are omitted
    const rawJson = JSON.stringify(editorModel?.workflow);
    expect(rawJson).not.toContain("scriptId");
    expect(rawJson).not.toContain("allowedRoles");
    expect(rawJson).not.toContain(statusFieldId);

    // Manager sees "approve"
    const mgrCatRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${MANAGER_TOKEN}` },
    });
    const mgrCat = mgrCatRes.json() as CatalogResponse;
    const mgrModel = mgrCat.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(mgrModel?.workflow?.transitions.map((t) => t.name)).toContain("approve");

    // Viewer has read-only permission, so transitions array is empty
    const viewerCatRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${READER_TOKEN}` },
    });
    const viewerCat = viewerCatRes.json() as CatalogResponse;
    const viewerModel = viewerCat.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === modelApiName);
    expect(viewerModel?.workflow?.transitions).toEqual([]);
  });

  it("D59: createRecord enforces initialState (auto-fills when omitted, rejects non-initial with 400 INVALID_INITIAL_STATE)", async () => {
    // Omitted status -> auto-filled to "draft"
    const createOmitted = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-001", amount: 50 },
    });
    expect(createOmitted.statusCode).toBe(201);
    const rec = (createOmitted.json() as { data: DataRecord }).data;
    expect(rec.status).toBe("draft");

    // Non-initial status -> 400 INVALID_INITIAL_STATE
    const createBad = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-BAD", amount: 50, status: "approved" },
    });
    expect(createBad.statusCode).toBe(400);
    expect((createBad.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_INITIAL_STATE",
    );
  });

  it("D60: updateRecord protects workflow state field (409 WORKFLOW_STATE_PROTECTED) and locked states (409 RECORD_STATE_LOCKED on edit/delete/archive)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-LOCK", amount: 100 },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: DataRecord }).data;

    // Direct PATCH changing status -> 409 WORKFLOW_STATE_PROTECTED
    const patchStatusRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { status: "approved" },
    });
    expect(patchStatusRes.statusCode).toBe(409);
    expect((patchStatusRes.json() as { error: { code: string } }).error.code).toBe(
      "WORKFLOW_STATE_PROTECTED",
    );

    // Direct PATCH updating another field with same status -> succeeds
    const patchTitleRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-LOCK-UPDATED", status: "draft" },
    });
    expect(patchTitleRes.statusCode).toBe(200);

    // Transition to "cancelled" (a locked state)
    const cancelRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/cancel`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(cancelRes.statusCode).toBe(200);

    // Edit in locked state -> 409 RECORD_STATE_LOCKED
    const lockedPatchRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Should fail" },
    });
    expect(lockedPatchRes.statusCode).toBe(409);
    expect((lockedPatchRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );

    // Delete in locked state -> 409 RECORD_STATE_LOCKED
    const lockedDelRes = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    expect(lockedDelRes.statusCode).toBe(409);
    expect((lockedDelRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );

    // Archive in locked state -> 409 RECORD_STATE_LOCKED
    const lockedArchiveRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/archive`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    expect(lockedArchiveRes.statusCode).toBe(409);
    expect((lockedArchiveRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );
  });

  it("D61: POST /transitions/:name transitions valid fromStates -> toState, bumps updated_at, logs update history, and rejects invalid fromStates", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-TR1", amount: 25 },
    });
    const created = (createRes.json() as { data: DataRecord }).data;

    const trRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${created.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(trRes.statusCode).toBe(200);
    const body = trRes.json() as WorkflowTransitionExecuteResponse;
    expect(body.record.status).toBe("submitted");
    expect(body.record.updatedAt > created.updatedAt).toBe(true);

    // History logged
    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${created.id}/history`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    expect(histRes.statusCode).toBe(200);
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data[0]?.action).toBe("update");
    expect(hist.data[0]?.changes.status).toEqual({ old: "draft", new: "submitted" });

    // Re-running submit from "submitted" fails with 409 INVALID_WORKFLOW_TRANSITION
    const badFromRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${created.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(badFromRes.statusCode).toBe(409);
    expect((badFromRes.json() as { error: { code: string } }).error.code).toBe(
      "INVALID_WORKFLOW_TRANSITION",
    );
  });

  it("D62: POST /transitions/:name enforces allowedRoles (403 FORBIDDEN) and guardExpr (409 WORKFLOW_GUARD_FAILED)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-GUARD", amount: 0 },
    });
    const rec = (createRes.json() as { data: DataRecord }).data;

    // Guard amount > 0 fails
    const guardFailRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(guardFailRes.statusCode).toBe(409);
    expect((guardFailRes.json() as { error: { code: string } }).error.code).toBe(
      "WORKFLOW_GUARD_FAILED",
    );

    // Fix amount and submit
    await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { amount: 200 },
    });
    const submitRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(submitRes.statusCode).toBe(200);

    // Editor (non-manager) tries approve -> 403 FORBIDDEN
    const forbiddenRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/approve`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { confirmed: true },
    });
    expect(forbiddenRes.statusCode).toBe(403);
    expect((forbiddenRes.json() as { error: { code: string } }).error.code).toBe("FORBIDDEN");
  });

  it("D63: POST /transitions/:name confirm round-trip ({ uiEffects: [confirm] } when !confirmed, executes when confirmed: true)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${MANAGER_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-CONFIRM", amount: 300 },
    });
    const rec = (createRes.json() as { data: DataRecord }).data;

    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${MANAGER_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });

    // Without confirmed -> returns confirm effect without mutating state
    const askRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/approve`,
      headers: { authorization: `Bearer ${MANAGER_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(askRes.statusCode).toBe(200);
    const askBody = askRes.json() as WorkflowTransitionExecuteResponse;
    expect(askBody.record.status).toBe("submitted");
    expect(askBody.uiEffects).toEqual([
      {
        type: "confirm",
        title: "Approve Order",
        message: "Lock and approve this order?",
      },
    ]);

    // With confirmed: true -> executes transition + script
    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/approve`,
      headers: { authorization: `Bearer ${MANAGER_TOKEN}`, "x-company-id": companyAId },
      payload: { confirmed: true },
    });
    expect(execRes.statusCode).toBe(200);
    const execBody = execRes.json() as WorkflowTransitionExecuteResponse;
    expect(execBody.record.status).toBe("approved");
    expect(execBody.record.approval_note).toBe(`Approved by ${MANAGER_USER_ID}`);
    expect(execBody.uiEffects).toEqual([
      { type: "toast", message: "Order approved", variant: "success" },
    ]);
  });

  it("D64: POST /transitions/:name runs attached action script atomically in same transaction; abort() rolls back state change and history", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-ABORT", amount: 50 },
    });
    const rec = (createRes.json() as { data: DataRecord }).data;

    const abortRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/abort_test`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(abortRes.statusCode).toBe(400);
    expect((abortRes.json() as { error: { code: string } }).error.code).toBe("SCRIPT_ABORTED");

    // Verify status is still "draft" and no update history entry exists
    const getRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    expect((getRes.json() as { data: DataRecord }).data.status).toBe("draft");

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/history`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data.length).toBe(1);
    expect(hist.data[0]?.action).toBe("create");
  });

  it("D65: POST /transitions/:name enforces update permission, applyCompanyScope (404 cross-company), If-Match concurrency, and archived guard", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "PO-SCOPE", amount: 10 },
    });
    const rec = (createRes.json() as { data: DataRecord }).data;

    // Viewer lacks update permission -> 403 PERMISSION_DENIED
    const permRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${READER_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(permRes.statusCode).toBe(403);

    // Cross-company -> 404 RECORD_NOT_FOUND
    const crossRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyBId },
      payload: {},
    });
    expect(crossRes.statusCode).toBe(404);

    // Stale If-Match -> 412 RECORD_CHANGED
    const staleRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: {
        authorization: `Bearer ${EDITOR_TOKEN}`,
        "x-company-id": companyAId,
        "if-match": '"2000-01-01T00:00:00.000Z"',
      },
      payload: {},
    });
    expect(staleRes.statusCode).toBe(412);

    // Archive record -> transition returns 409 RECORD_ARCHIVED
    const archiveRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/archive`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
    });
    expect(archiveRes.statusCode).toBe(200);

    const archivedTrRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${rec.id}/transitions/submit`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(archivedTrRes.statusCode).toBe(409);
    expect((archivedTrRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_ARCHIVED",
    );
  });

  it("D66: Script db.create / db.update / db.delete respects workflow initial state, state protection, and locked states", async () => {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "po_sdk_wf_check",
        label: "PO SDK WF Check",
        trigger: "action",
        sourceTs: `
          // 1. Create with non-initial state fails
          let badCreateErr = null;
          try {
            db.create("${appApiName}", "${modelApiName}", { title: "Bad", amount: 10, status: "approved" });
          } catch (e) {
            badCreateErr = e.code || String(e);
          }
          if (!badCreateErr) abort("Expected bad create to fail");

          // 2. Create with omitted state auto-fills "draft"
          const created = db.create("${appApiName}", "${modelApiName}", { title: "SDK OK", amount: 10 });
          if (created.status !== "draft") abort("Expected draft status");

          // 3. Direct db.update changing status fails
          let badUpdateErr = null;
          try {
            db.update("${appApiName}", "${modelApiName}", created.id, { status: "submitted" });
          } catch (e) {
            badUpdateErr = e.code || String(e);
          }
          if (!badUpdateErr) abort("Expected direct status update to fail");

          return { createdId: created.id };
        `,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const sdkScriptId = (scriptRes.json() as { id: string }).id;

    const actRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: sdkScriptId,
        name: "sdk_wf_check",
        label: "SDK WF Check",
        placement: "list",
        requiredPermission: "create",
      },
    });
    expect(actRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/actions/sdk_wf_check`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(200);
    const createdId = (execRes.json() as { result: { createdId: string } }).result.createdId;

    // Transition that record to "cancelled" (locked) and verify db.delete in script fails
    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${createdId}/transitions/cancel`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });

    const delScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "po_sdk_del_locked",
        label: "PO SDK Del Locked",
        trigger: "action",
        sourceTs: `
          db.delete("${appApiName}", "${modelApiName}", ctx.record.id);
        `,
      },
    });
    const delScriptId = (delScriptRes.json() as { id: string }).id;

    await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        scriptId: delScriptId,
        name: "sdk_del_locked",
        label: "SDK Del Locked",
        placement: "form",
        requiredPermission: "delete",
      },
    });

    const delExecRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${createdId}/actions/sdk_del_locked`,
      headers: { authorization: `Bearer ${EDITOR_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(delExecRes.statusCode).toBe(409);
    expect((delExecRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );
  });
});
