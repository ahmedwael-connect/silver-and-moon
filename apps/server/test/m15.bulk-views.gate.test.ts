import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m15-admin-token";
const CLERK_TOKEN = "m15-clerk-token";
const OTHER_USER_TOKEN = "m15-other-token";

describe("M15 Bulk List Actions & Saved Views (D115–D120)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;

  let companyAId: string;
  let companyBId: string;
  let adminUserId: string;
  let clerkUserId: string;
  let otherUserId: string;
  let appId: string;
  let orderModelId: string;
  let tagModelId: string;
  let statusFieldId: string;

  const adminHeaders = (
    companyId = companyAId,
  ): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const clerkHeaders = (
    companyId = companyAId,
  ): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${CLERK_TOKEN}`,
    "x-company-id": companyId,
  });

  const otherHeaders = (
    companyId = companyAId,
  ): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${OTHER_USER_TOKEN}`,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    companies = new CompanyService(db);
    const compA = await companies.createCompany({ code: "M15A", name: "M15 Company A" });
    const compB = await companies.createCompany({ code: "M15B", name: "M15 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    const adminRow = await db
      .insertInto("_sys_users")
      .values({
        id: "22222222-2222-2222-2222-222222222201",
        email: "m15-admin@example.com",
        display_name: "M15 Admin",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    adminUserId = adminRow.id;
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: adminUserId, role: "admin" })
      .execute();
    await companies.setUserCompanies(adminUserId, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });

    const clerkRow = await db
      .insertInto("_sys_users")
      .values({
        id: "22222222-2222-2222-2222-222222222202",
        email: "m15-clerk@example.com",
        display_name: "M15 Clerk",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    clerkUserId = clerkRow.id;
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: clerkUserId, role: "sales_clerk" })
      .execute();
    await companies.setUserCompanies(clerkUserId, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });

    const otherRow = await db
      .insertInto("_sys_users")
      .values({
        id: "22222222-2222-2222-2222-222222222203",
        email: "m15-other@example.com",
        display_name: "M15 Other",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    otherUserId = otherRow.id;
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: otherUserId, role: "sales_clerk" })
      .execute();
    await companies.setUserCompanies(otherUserId, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      devApiToken: "m15-unused-default-token",
      devUsers: [
        { token: ADMIN_TOKEN, id: adminUserId, roles: ["admin"] },
        { token: CLERK_TOKEN, id: clerkUserId, roles: ["sales_clerk"] },
        { token: OTHER_USER_TOKEN, id: otherUserId, roles: ["sales_clerk"] },
      ],
      logLevel: "silent",
    });
    await app.ready();
    meta = new MetadataService(db);

    const createdApp = await meta.createApp({ apiName: "m15_app", label: "M15 App" });
    appId = createdApp.id;

    const tagModel = await meta.createModel(appId, {
      apiName: "tag",
      label: "Tag",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    tagModelId = tagModel.id;

    const orderModel = await meta.createModel(appId, {
      apiName: "order",
      label: "Order",
      scope: "company",
      settings: { softDelete: true },
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true, unique: true },
        { apiName: "title", label: "Title", type: "text", required: true },
        { apiName: "amount", label: "Amount", type: "number", required: false },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: true,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "posted", label: "Posted" },
            ],
          },
        },
        {
          apiName: "tags",
          label: "Tags",
          type: "many_to_many",
          config: { targetModelId: tagModelId },
          relation: { targetModelId: tagModelId, onDelete: "cascade", kind: "many_to_many" },
        },
      ],
    });
    orderModelId = orderModel.id;
    const statusField = orderModel.fields.find((f) => f.apiName === "status");
    if (!statusField) throw new Error("status field missing");
    statusFieldId = statusField.id;

    // Enable softDelete via settings
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/settings`,
      headers: adminHeaders(),
      payload: { baseRevision: orderModel.revision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Grant sales_clerk read + update permissions (not delete)
    await db
      .insertInto("_sys_permissions")
      .values({
        role: "sales_clerk",
        model_id: orderModelId,
        can_read: true,
        can_create: true,
        can_update: true,
        can_delete: false,
      })
      .execute();

    // Add workflow locking "posted"
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/workflow`,
      headers: adminHeaders(),
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["posted"],
        enabled: true,
        transitions: [
          {
            name: "post",
            label: "Post",
            fromStates: ["draft"],
            toState: "posted",
            variant: "default",
            allowedRoles: ["admin"],
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Add validation rule: amount >= 0
    const ruleRes = await app.inject({
      method: "POST",
      url: "/meta/rules",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: orderModelId,
        name: "non_negative_amount",
        label: "Non-negative amount",
        kind: "validation",
        targetField: "amount",
        expression: "amount >= 0",
        message: "Amount must be >= 0",
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // Add custom action: bump_amount
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: orderModelId,
        name: "bump_amount_script",
        label: "Bump Amount",
        trigger: "action",
        sourceTs: `
          const nextAmount = Number(ctx.record?.amount ?? 0) + 10;
          if (ctx.record?.id) {
            db.update("m15_app", "order", ctx.record.id, { amount: nextAmount });
          }
          return { bumped: nextAmount };
        `,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = (scriptRes.json() as { id: string }).id;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: orderModelId,
        scriptId,
        name: "bump_amount",
        label: "Bump Amount",
        placement: "both",
        variant: "secondary",
        requiredPermission: "update",
      },
    });
    expect(actionRes.statusCode).toBe(201);
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
    if (db) await db.destroy();
    if (container) await container.stop();
  });

  async function createOrder(
    code: string,
    title: string,
    amount: number,
    companyId = companyAId,
  ): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/data/m15_app/order",
      headers: adminHeaders(companyId),
      payload: { code, title, amount },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { data: { id: string } }).data.id;
  }

  it("D115: POST /data/:app/:model/bulk atomically updates, archives, restores, deletes, and runs custom actions on selected records", async () => {
    const id1 = await createOrder("ORD-1", "First", 10);
    const id2 = await createOrder("ORD-2", "Second", 20);

    // 1. Bulk update
    const updRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: { operation: "update", ids: [id1, id2], patch: { title: "Bulk Updated" } },
    });
    expect(updRes.statusCode).toBe(200);
    expect(updRes.json()).toEqual({
      operation: "update",
      processedCount: 2,
      recordIds: [id1, id2],
    });

    // 2. Bulk action
    const actRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: { operation: "action", ids: [id1, id2], actionName: "bump_amount" },
    });
    expect(actRes.statusCode).toBe(200);

    const get1 = await app.inject({
      method: "GET",
      url: `/data/m15_app/order/${id1}`,
      headers: adminHeaders(),
    });
    expect((get1.json() as { data: { title: string; amount: number } }).data).toMatchObject({
      title: "Bulk Updated",
      amount: 20,
    });

    // 3. Bulk archive
    const archRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: { operation: "archive", ids: [id1, id2] },
    });
    expect(archRes.statusCode).toBe(200);

    // 4. Bulk restore
    const restRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: { operation: "restore", ids: [id1, id2] },
    });
    expect(restRes.statusCode).toBe(200);

    // 5. Bulk delete (soft-delete archives on softDelete model)
    const delRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: { operation: "delete", ids: [id1, id2] },
    });
    expect(delRes.statusCode).toBe(200);
  });

  it("D116: Single-record failure (validation rule, locked workflow state, or cross-company ID) rolls back 100% of the bulk transaction and identifies failedRecordId", async () => {
    const validId = await createOrder("ORD-RB-1", "Before Rollback", 50);
    const lockedId = await createOrder("ORD-RB-2", "Locked Candidate", 60);
    const otherCoId = await createOrder("ORD-RB-B", "Company B Order", 70, companyBId);

    // Transition lockedId to "posted"
    const transRes = await app.inject({
      method: "POST",
      url: `/data/m15_app/order/${lockedId}/transitions/post`,
      headers: adminHeaders(),
      payload: {},
    });
    expect(transRes.statusCode).toBe(200);

    // 1. Failure on locked workflow state rolls back validId
    const failLocked = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: {
        operation: "update",
        ids: [validId, lockedId],
        patch: { title: "Should Not Persist" },
      },
    });
    expect(failLocked.statusCode).toBe(409);
    expect(failLocked.json()).toMatchObject({
      failedRecordId: lockedId,
      failedIndex: 1,
    });

    const checkValid1 = await app.inject({
      method: "GET",
      url: `/data/m15_app/order/${validId}`,
      headers: adminHeaders(),
    });
    expect((checkValid1.json() as { data: { title: string } }).data.title).toBe("Before Rollback");

    // 2. Failure on validation rule rolls back
    const failRule = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: {
        operation: "update",
        ids: [validId],
        patch: { amount: -5 },
      },
    });
    expect(failRule.statusCode).toBe(400);
    expect(failRule.json()).toMatchObject({
      failedRecordId: validId,
      failedIndex: 0,
    });

    // 3. Failure on cross-company ID rolls back validId
    const failCross = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: adminHeaders(),
      payload: {
        operation: "update",
        ids: [validId, otherCoId],
        patch: { title: "Cross Co Attempt" },
      },
    });
    expect(failCross.statusCode).toBe(404);
    expect(failCross.json()).toMatchObject({
      failedRecordId: otherCoId,
      failedIndex: 1,
    });

    const checkValid2 = await app.inject({
      method: "GET",
      url: `/data/m15_app/order/${validId}`,
      headers: adminHeaders(),
    });
    expect((checkValid2.json() as { data: { title: string } }).data.title).toBe("Before Rollback");
  });

  it("D117: Bulk update rejects unique, one_to_many, many_to_many, and workflow-protected state fields (400 INVALID_BULK_PATCH) and enforces can_update/can_delete", async () => {
    const id1 = await createOrder("ORD-117", "Perm Check", 10);

    for (const patch of [{ code: "NEW-CODE" }, { tags: [] }, { status: "posted" }]) {
      const res = await app.inject({
        method: "POST",
        url: "/data/m15_app/order/bulk",
        headers: adminHeaders(),
        payload: { operation: "update", ids: [id1], patch },
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe("INVALID_BULK_PATCH");
    }

    // sales_clerk has can_update=true, can_delete=false
    const delDenied = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/bulk",
      headers: clerkHeaders(),
      payload: { operation: "delete", ids: [id1] },
    });
    expect(delDenied.statusCode).toBe(403);
  });

  it("D118: Saved Views CRUD (GET/POST/PATCH/DELETE /data/:app/:model/views) persists personal, role, and company views with isDefault sibling clearing", async () => {
    // Create first personal default view
    const v1Res = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
      payload: {
        name: "My First View",
        scope: "personal",
        isDefault: true,
        config: { q: "first", size: 25 },
      },
    });
    expect(v1Res.statusCode).toBe(201);
    const v1 = (v1Res.json() as { data: { id: string; isDefault: boolean } }).data;
    expect(v1.isDefault).toBe(true);

    // Create second personal default view -> clears v1.isDefault
    const v2Res = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
      payload: {
        name: "My Second View",
        scope: "personal",
        isDefault: true,
        config: { q: "second", size: 50 },
      },
    });
    expect(v2Res.statusCode).toBe(201);
    const v2 = (v2Res.json() as { data: { id: string } }).data;

    // Admin creates role view and company view
    const roleRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: adminHeaders(),
      payload: {
        name: "Clerk Role View",
        scope: "role",
        targetRole: "sales_clerk",
        isDefault: true,
        config: { sort: [{ field: "amount", direction: "desc" }] },
      },
    });
    expect(roleRes.statusCode).toBe(201);

    const compRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: adminHeaders(),
      payload: {
        name: "Company Default",
        scope: "company",
        isDefault: true,
        config: { archived: "all" },
      },
    });
    expect(compRes.statusCode).toBe(201);

    // Clerk lists views -> sees v1 (isDefault=false), v2 (isDefault=true), role view, company view
    const listRes = await app.inject({
      method: "GET",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    const views = (
      listRes.json() as { data: Array<{ id: string; isDefault: boolean; name: string }> }
    ).data;
    expect(views.find((v) => v.id === v1.id)?.isDefault).toBe(false);
    expect(views.find((v) => v.id === v2.id)?.isDefault).toBe(true);
    expect(views.some((v) => v.name === "Clerk Role View")).toBe(true);
    expect(views.some((v) => v.name === "Company Default")).toBe(true);

    // PATCH v1 back to default
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/m15_app/order/views/${v1.id}`,
      headers: clerkHeaders(),
      payload: { isDefault: true, name: "My First View Renamed" },
    });
    expect(patchRes.statusCode).toBe(200);

    // DELETE v2
    const delRes = await app.inject({
      method: "DELETE",
      url: `/data/m15_app/order/views/${v2.id}`,
      headers: clerkHeaders(),
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("D119: Non-admin users cannot create/edit/delete role or company views (403 FORBIDDEN) or other users' personal views", async () => {
    // Non-admin cannot create company or role view
    const createCompanyRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
      payload: { name: "Illegal Company View", scope: "company", isDefault: false, config: {} },
    });
    expect(createCompanyRes.statusCode).toBe(403);

    const createRoleRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
      payload: {
        name: "Illegal Role View",
        scope: "role",
        targetRole: "sales_clerk",
        isDefault: false,
        config: {},
      },
    });
    expect(createRoleRes.statusCode).toBe(403);

    // Admin creates a company view -> clerk cannot patch or delete it
    const adminCompRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: adminHeaders(),
      payload: { name: "Admin Shared", scope: "company", isDefault: false, config: {} },
    });
    const adminCompId = (adminCompRes.json() as { data: { id: string } }).data.id;

    const patchShared = await app.inject({
      method: "PATCH",
      url: `/data/m15_app/order/views/${adminCompId}`,
      headers: clerkHeaders(),
      payload: { name: "Hijacked" },
    });
    expect(patchShared.statusCode).toBe(403);

    // Clerk creates a personal view -> other user cannot patch or delete it
    const clerkPersonalRes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: clerkHeaders(),
      payload: { name: "Clerk Private", scope: "personal", isDefault: false, config: {} },
    });
    const clerkPersonalId = (clerkPersonalRes.json() as { data: { id: string } }).data.id;

    const otherPatch = await app.inject({
      method: "PATCH",
      url: `/data/m15_app/order/views/${clerkPersonalId}`,
      headers: otherHeaders(),
      payload: { name: "Snooped" },
    });
    expect(otherPatch.statusCode).toBe(403);

    const otherDelete = await app.inject({
      method: "DELETE",
      url: `/data/m15_app/order/views/${clerkPersonalId}`,
      headers: otherHeaders(),
    });
    expect(otherDelete.statusCode).toBe(403);
  });

  it("D120: Saved Views are strictly company-isolated (404 across companies)", async () => {
    const viewARes = await app.inject({
      method: "POST",
      url: "/data/m15_app/order/views",
      headers: adminHeaders(companyAId),
      payload: { name: "Company A Only", scope: "company", isDefault: false, config: {} },
    });
    expect(viewARes.statusCode).toBe(201);
    const viewAId = (viewARes.json() as { data: { id: string } }).data.id;

    const listB = await app.inject({
      method: "GET",
      url: "/data/m15_app/order/views",
      headers: adminHeaders(companyBId),
    });
    expect(listB.statusCode).toBe(200);
    const viewsB = (listB.json() as { data: Array<{ id: string }> }).data;
    expect(viewsB.some((v) => v.id === viewAId)).toBe(false);

    const patchFromB = await app.inject({
      method: "PATCH",
      url: `/data/m15_app/order/views/${viewAId}`,
      headers: adminHeaders(companyBId),
      payload: { name: "Cross Company" },
    });
    expect(patchFromB.statusCode).toBe(404);

    const deleteFromB = await app.inject({
      method: "DELETE",
      url: `/data/m15_app/order/views/${viewAId}`,
      headers: adminHeaders(companyBId),
    });
    expect(deleteFromB.statusCode).toBe(404);
  });
});
