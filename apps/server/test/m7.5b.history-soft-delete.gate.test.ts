import type { CatalogResponse, DataRecord, Plan, RecordHistoryListResponse } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75b-admin-01";
const READER_TOKEN = "test-only-dev-api-token-m75b-reader-02";
const UPDATER_TOKEN = "test-only-dev-api-token-m75b-updater-03";
const NO_ACCESS_TOKEN = "test-only-dev-api-token-m75b-noaccess-04";

const READER_USER_ID = "75b00001-1111-4111-8111-111111111111";
const UPDATER_USER_ID = "75b00002-2222-4222-8222-222222222222";
const NO_ACCESS_USER_ID = "75b00003-3333-4333-8333-333333333333";

describe("M7.5b Record History & Soft Delete (D47-D56)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let companyAId = "";
  let companyBId = "";

  const appApiName = "m75b_erp";

  let hardModelId = "";
  const hardModelApi = "note";

  let softModelId = "";
  let softModelRevision = 0;
  const softModelApi = "invoice";

  let sharedSoftModelId = "";
  const sharedSoftModelApi = "shared_doc";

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
        { token: UPDATER_TOKEN, id: UPDATER_USER_ID, roles: ["editor"] },
        { token: NO_ACCESS_TOKEN, id: NO_ACCESS_USER_ID, roles: ["guest"] },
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
          email: "viewer-m75b@example.test",
          display_name: "Viewer M75b",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: UPDATER_USER_ID,
          email: "editor-m75b@example.test",
          display_name: "Editor M75b",
          password_hash: "test-hash",
          is_active: true,
        },
        {
          id: NO_ACCESS_USER_ID,
          email: "guest-m75b@example.test",
          display_name: "Guest M75b",
          password_hash: "test-hash",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: READER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: READER_USER_ID, company_id: companyBId, is_default: false },
        { user_id: UPDATER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: NO_ACCESS_USER_ID, company_id: companyAId, is_default: true },
      ])
      .execute();

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5b ERP" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const hardRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: hardModelApi,
        label: "Note",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          { apiName: "amount", label: "Amount", type: "number", required: false },
          { apiName: "note", label: "Note", type: "text", required: false },
        ],
      },
    });
    expect(hardRes.statusCode).toBe(201);
    hardModelId = (hardRes.json() as { id: string }).id;

    const softRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: softModelApi,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true },
          { apiName: "status", label: "Status", type: "text", required: false },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 10, scale: 2 },
          },
        ],
      },
    });
    expect(softRes.statusCode).toBe(201);
    const softData = softRes.json() as { id: string; revision: number };
    softModelId = softData.id;
    softModelRevision = softData.revision;

    const sharedSoftRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: sharedSoftModelApi,
        label: "Shared Doc",
        scope: "shared",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
      },
    });
    expect(sharedSoftRes.statusCode).toBe(201);
    const sharedData = sharedSoftRes.json() as { id: string; revision: number };
    sharedSoftModelId = sharedData.id;

    const sharedSettingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${sharedSoftModelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: sharedData.revision, softDelete: true },
    });
    expect(sharedSettingsRes.statusCode).toBe(200);

    // Permissions: viewer=read only, editor=read+create+update (no delete), guest=none
    for (const modelId of [hardModelId, softModelId]) {
      const p1 = await app.inject({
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
      expect(p1.statusCode).toBe(200);

      const p2 = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          role: "editor",
          modelId,
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: false,
        },
      });
      expect(p2.statusCode).toBe(200);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D47: createRecord & updateRecord record transactional history with logical field diffs and zero physical names", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "First Note", amount: 100 },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: DataRecord }).data;

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${hardModelApi}/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Updated Note", amount: 100, note: "Added note" },
    });
    expect(patchRes.statusCode).toBe(200);

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${created.id}/history`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(histRes.statusCode).toBe(200);
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data.length).toBe(2);

    const [updateEntry, createEntry] = hist.data;
    expect(updateEntry?.action).toBe("update");
    expect(updateEntry?.changes).toEqual({
      title: { old: "First Note", new: "Updated Note" },
      note: { old: null, new: "Added note" },
    });
    expect(updateEntry?.changes.amount).toBeUndefined();

    expect(createEntry?.action).toBe("create");
    expect(createEntry?.changes).toEqual({
      title: { old: null, new: "First Note" },
      amount: { old: null, new: 100 },
    });
    expect(createEntry?.changes.note).toBeUndefined();

    const rawJson = JSON.stringify(hist);
    expect(rawJson).not.toMatch(/\bf_[0-9a-f]{16}\b/);
  });

  it("D48: GET /history enforces read permission, pagination, and company isolation (404 cross-company)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Paged Note" },
    });
    expect(createRes.statusCode).toBe(201);
    const id = (createRes.json() as { data: DataRecord }).data.id;

    for (let i = 1; i <= 3; i += 1) {
      const p = await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${hardModelApi}/${id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
        payload: { title: `Paged Note ${i}` },
      });
      expect(p.statusCode).toBe(200);
    }

    const deniedRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}/history`,
      headers: { authorization: `Bearer ${NO_ACCESS_TOKEN}`, "x-company-id": companyAId },
    });
    expect(deniedRes.statusCode).toBe(403);

    const viewerRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}/history?limit=2&offset=0`,
      headers: { authorization: `Bearer ${READER_TOKEN}`, "x-company-id": companyAId },
    });
    expect(viewerRes.statusCode).toBe(200);
    const page1 = viewerRes.json() as RecordHistoryListResponse;
    expect(page1.data.length).toBe(2);
    expect(page1.page.hasMore).toBe(true);

    const page2Res = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}/history?limit=2&offset=2`,
      headers: { authorization: `Bearer ${READER_TOKEN}`, "x-company-id": companyAId },
    });
    expect(page2Res.statusCode).toBe(200);
    const page2 = page2Res.json() as RecordHistoryListResponse;
    expect(page2.data.length).toBe(2);
    expect(page2.page.hasMore).toBe(false);

    // Cross-company access returns 404 RECORD_NOT_FOUND
    const crossCompanyRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}/history`,
      headers: { authorization: `Bearer ${READER_TOKEN}`, "x-company-id": companyBId },
    });
    expect(crossCompanyRes.statusCode).toBe(404);
    expect((crossCompanyRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_NOT_FOUND",
    );
  });

  it("D49: Hard DELETE records 'delete' history entry and preserves audit trail after record row is removed", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Doomed Note" },
    });
    expect(createRes.statusCode).toBe(201);
    const id = (createRes.json() as { data: DataRecord }).data.id;

    const delRes = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${hardModelApi}/${id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(delRes.statusCode).toBe(204);

    const getRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(getRes.statusCode).toBe(404);

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${hardModelApi}/${id}/history`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(histRes.statusCode).toBe(200);
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data.map((e) => e.action)).toEqual(["delete", "create"]);
  });

  it("D50: PUT /meta/models/:id/settings persists softDelete, exposes on GET /catalog, and preserves across M2 rebuilds", async () => {
    const setRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${softModelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: softModelRevision, softDelete: true },
    });
    expect(setRes.statusCode).toBe(200);
    const setBody = setRes.json() as { revision: number; settings?: { softDelete?: boolean } };
    softModelRevision = setBody.revision;
    expect(setBody.settings?.softDelete).toBe(true);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json() as CatalogResponse;
    const invModel = catalog.apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === softModelApi);
    expect(invModel?.softDelete).toBe(true);

    // M2 rebuild (add a field) must preserve softDelete: true
    const currentModelRes = await app.inject({
      method: "GET",
      url: `/meta/models/${softModelId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(currentModelRes.statusCode).toBe(200);
    const currentModel = currentModelRes.json() as {
      apiName: string;
      label: string;
      revision: number;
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
      apiName: currentModel.apiName,
      label: currentModel.label,
      fields: [
        ...currentModel.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "memo_field",
          apiName: "memo",
          label: "Memo",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${softModelId}/plan`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as Plan;

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${softModelId}/apply`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        baseRevision: currentModel.revision,
        desiredSpec,
        planHash: plan.planHash,
      },
    });
    expect(applyRes.statusCode).toBe(200);
    softModelRevision = (applyRes.json() as { model: { revision: number } }).model.revision;

    const catAfter = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const invAfter = (catAfter.json() as CatalogResponse).apps
      .find((a) => a.apiName === appApiName)
      ?.models.find((m) => m.apiName === softModelApi);
    expect(invAfter?.softDelete).toBe(true);
  });

  it("D51: DELETE & POST /archive archive record when softDelete is true, log 'archive', reject double-archive & disabled", async () => {
    // Hard-delete model rejects POST /archive with 400 SOFT_DELETE_NOT_ENABLED
    const hardCreate = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Hard Note" },
    });
    const hardId = (hardCreate.json() as { data: DataRecord }).data.id;

    const disabledArch = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}/${hardId}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(disabledArch.statusCode).toBe(400);
    expect((disabledArch.json() as { error: { code: string } }).error.code).toBe(
      "SOFT_DELETE_NOT_ENABLED",
    );

    // Soft-delete model: DELETE archives instead of deleting
    const inv1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { number: "INV-001", status: "draft", total: "10.00" },
    });
    expect(inv1.statusCode).toBe(201);
    const inv1Id = (inv1.json() as { data: DataRecord }).data.id;

    const delRes = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${softModelApi}/${inv1Id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(delRes.statusCode).toBe(204);

    // Double archive via POST /archive returns 409 RECORD_ARCHIVED
    const doubleArch = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${inv1Id}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(doubleArch.statusCode).toBe(409);
    expect((doubleArch.json() as { error: { code: string } }).error.code).toBe("RECORD_ARCHIVED");

    // POST /archive on fresh record returns 200 with archivedAt
    const inv2 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { number: "INV-002" },
    });
    const inv2Id = (inv2.json() as { data: DataRecord }).data.id;

    const archRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${inv2Id}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(archRes.statusCode).toBe(200);
    const archBody = (archRes.json() as { data: DataRecord }).data;
    expect(typeof archBody.archivedAt).toBe("string");

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${softModelApi}/${inv2Id}/history`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data[0]?.action).toBe("archive");
  });

  it("D52: PATCH on archived record rejected with 409 RECORD_ARCHIVED; DELETE with If-Match respects concurrency", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { number: "INV-003", status: "open" },
    });
    const created = (createRes.json() as { data: DataRecord }).data;

    // Stale If-Match on DELETE must return 412 RECORD_CHANGED
    const staleDel = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${softModelApi}/${created.id}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "if-match": '"2000-01-01T00:00:00.000Z"',
      },
    });
    expect(staleDel.statusCode).toBe(412);
    expect((staleDel.json() as { error: { code: string } }).error.code).toBe("RECORD_CHANGED");

    // Matching If-Match archives successfully
    const validDel = await app.inject({
      method: "DELETE",
      url: `/data/${appApiName}/${softModelApi}/${created.id}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "if-match": `"${created.updatedAt}"`,
      },
    });
    expect(validDel.statusCode).toBe(204);

    // PATCH on archived record returns 409 RECORD_ARCHIVED
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${softModelApi}/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { status: "closed" },
    });
    expect(patchRes.statusCode).toBe(409);
    expect((patchRes.json() as { error: { code: string } }).error.code).toBe("RECORD_ARCHIVED");
  });

  it("D53: POST /restore unarchives record, logs 'restore', rejects non-archived, requires update or delete permission", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { number: "INV-004", status: "open" },
    });
    const created = (createRes.json() as { data: DataRecord }).data;

    // Restore on active record -> 409 RECORD_NOT_ARCHIVED
    const notArch = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${created.id}/restore`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(notArch.statusCode).toBe(409);
    expect((notArch.json() as { error: { code: string } }).error.code).toBe("RECORD_NOT_ARCHIVED");

    // Archive it
    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${created.id}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });

    // Viewer (read-only) cannot restore -> 403
    const viewerRestore = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${created.id}/restore`,
      headers: { authorization: `Bearer ${READER_TOKEN}`, "x-company-id": companyAId },
    });
    expect(viewerRestore.statusCode).toBe(403);

    // Editor (update, no delete) CAN restore -> 200 with archivedAt: null
    const editorRestore = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${created.id}/restore`,
      headers: { authorization: `Bearer ${UPDATER_TOKEN}`, "x-company-id": companyAId },
    });
    expect(editorRestore.statusCode).toBe(200);
    const restored = (editorRestore.json() as { data: DataRecord }).data;
    expect(restored.archivedAt).toBeNull();

    // PATCH works again after restore
    const patchAfter = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${softModelApi}/${created.id}`,
      headers: { authorization: `Bearer ${UPDATER_TOKEN}`, "x-company-id": companyAId },
      payload: { status: "reopened" },
    });
    expect(patchAfter.statusCode).toBe(200);

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${softModelApi}/${created.id}/history`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data.map((e) => e.action)).toEqual(["update", "restore", "archive", "create"]);
  });

  it("D54: GET /data/:app/:model?archived=active|all|only filters archived rows and populates archivedAt on list & detail", async () => {
    const rActive = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${sharedSoftModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "DOC-ACTIVE" },
    });
    const activeId = (rActive.json() as { data: DataRecord }).data.id;

    const rArch = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${sharedSoftModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "DOC-ARCH" },
    });
    const archId = (rArch.json() as { data: DataRecord }).data.id;

    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${sharedSoftModelApi}/${archId}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });

    const listDefault = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listDefault.statusCode).toBe(200);
    const defaultRows = (listDefault.json() as { data: DataRecord[] }).data;
    expect(defaultRows.map((r) => r.id)).toEqual([activeId]);
    expect(defaultRows[0]?.archivedAt).toBeNull();

    const listOnly = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}?archived=only`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listOnly.statusCode).toBe(200);
    const onlyRows = (listOnly.json() as { data: DataRecord[] }).data;
    expect(onlyRows.map((r) => r.id)).toEqual([archId]);
    expect(typeof onlyRows[0]?.archivedAt).toBe("string");

    const listAll = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}?archived=all`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listAll.statusCode).toBe(200);
    const allRows = (listAll.json() as { data: DataRecord[] }).data;
    expect(allRows.length).toBe(2);

    const detailArch = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}/${archId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(detailArch.statusCode).toBe(200);
    expect(typeof (detailArch.json() as { data: DataRecord }).data.archivedAt).toBe("string");
  });

  it("D55: Script db.create/db.update/db.delete inside hooks records history and respects softDelete archive semantics", async () => {
    // Create an after_create hook on hardModel that creates & archives a sharedSoftModel record
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: hardModelId,
        name: "audit_soft_sync",
        label: "Audit Soft Sync",
        trigger: "after_create",
        sourceTs: `
          const created = db.create("${appApiName}", "${sharedSoftModelApi}", { code: "FROM-" + String(ctx.record.title) });
          db.update("${appApiName}", "${sharedSoftModelApi}", created.id, { code: "UPD-" + String(ctx.record.title) });
          db.delete("${appApiName}", "${sharedSoftModelApi}", created.id);
        `,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);

    const triggerRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${hardModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "HOOK1" },
    });
    expect(triggerRes.statusCode).toBe(201);

    const onlyRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}?archived=only`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const onlyRows = (onlyRes.json() as { data: DataRecord[] }).data;
    const synced = onlyRows.find((r) => r.code === "UPD-HOOK1");
    expect(synced).toBeDefined();
    if (!synced) return;

    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${sharedSoftModelApi}/${synced.id}/history`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const hist = histRes.json() as RecordHistoryListResponse;
    expect(hist.data.map((e) => e.action)).toEqual(["archive", "update", "create"]);
  });

  it("D56: Archive/restore company isolation (404 RECORD_NOT_FOUND cross-company) and If-Match consistency", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { number: "INV-ISO-A" },
    });
    const rec = (createRes.json() as { data: DataRecord }).data;

    // Cross-company archive -> 404 RECORD_NOT_FOUND
    const crossArch = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${rec.id}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyBId },
    });
    expect(crossArch.statusCode).toBe(404);
    expect((crossArch.json() as { error: { code: string } }).error.code).toBe("RECORD_NOT_FOUND");

    // Archive in company A
    const archA = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${rec.id}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(archA.statusCode).toBe(200);

    // Cross-company restore -> 404 RECORD_NOT_FOUND
    const crossRest = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${rec.id}/restore`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyBId },
    });
    expect(crossRest.statusCode).toBe(404);
    expect((crossRest.json() as { error: { code: string } }).error.code).toBe("RECORD_NOT_FOUND");

    // Stale If-Match on restore -> 412 RECORD_CHANGED
    const staleRest = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${softModelApi}/${rec.id}/restore`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "if-match": '"2000-01-01T00:00:00.000Z"',
      },
    });
    expect(staleRest.statusCode).toBe(412);
    expect((staleRest.json() as { error: { code: string } }).error.code).toBe("RECORD_CHANGED");
  });
});
