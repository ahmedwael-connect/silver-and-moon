import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { planAppPackage } from "../src/packages/planner.js";
import { resolveEffectiveRelationDomain } from "../src/data/relations.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m22-admin-token";

describe("M22 Dynamic Relations (O2M Record Picker & Domain Filters) — Server Gate (D137–D144)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let dataDb: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;
  let users: UserService;

  let companyAId: string;
  let companyBId: string;
  let restrictedSessionToken: string;

  let appId: string;
  const appApi = "m22_crm";
  let customerModelId: string;
  let orderModelId: string;
  let taskModelId: string;
  let tagModelId: string;

  let customerIdActive: string;
  let customerIdInactive: string;
  let customerIdCompanyB: string;

  let taskOrphanActiveId: string;
  let taskOrphanInactiveId: string;
  let taskAssignedToOtherId: string;
  let taskCompanyBId: string;

  let tagActiveId: string;
  let tagArchivedId: string;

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

    const compA = await companies.createCompany({ code: "M22A", name: "M22 Company A" });
    const compB = await companies.createCompany({ code: "M22B", name: "M22 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    const restrictedUser = await users.createUser({
      email: "m22-viewer@example.com",
      displayName: "M22 Viewer",
      password: "m22-password-123",
      roles: ["viewer"],
    });
    await companies.setUserCompanies(restrictedUser.id, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    const appRec = await meta.createApp({ apiName: appApi, label: "M22 CRM" });
    appId = appRec.id;

    const customerModel = await meta.createModel(appId, {
      apiName: "customer",
      label: "Customer",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true, unique: false },
        { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
        { apiName: "tier", label: "Tier", type: "text", required: false, unique: false },
      ],
    });
    customerModelId = customerModel.id;

    const tagModel = await meta.createModel(appId, {
      apiName: "tag",
      label: "Tag",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true, unique: false },
        { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
      ],
    });
    tagModelId = tagModel.id;

    const orderModel = await meta.createModel(appId, {
      apiName: "order",
      label: "Order",
      scope: "company",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true, unique: false },
        {
          apiName: "customer",
          label: "Customer",
          type: "many_to_one",
          required: false,
          unique: false,
          config: {
            targetModelId: customerModelId,
            onDelete: "set_null",
            domain: { field: "active", op: "eq", value: true },
          },
        },
        {
          apiName: "tags",
          label: "Tags",
          type: "many_to_many",
          required: false,
          unique: false,
          config: {
            targetModelId: tagModelId,
            domain: { field: "active", op: "eq", value: true },
          },
        },
      ],
    });
    orderModelId = orderModel.id;

    // Task model has nullable order (for unlink) and required_order (for 422 RELATION_UNLINK_NOT_NULLABLE)
    const taskModel = await meta.createModel(appId, {
      apiName: "task",
      label: "Task",
      scope: "company",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true, unique: false },
        { apiName: "active", label: "Active", type: "boolean", required: false, unique: false },
        {
          apiName: "order",
          label: "Order",
          type: "many_to_one",
          required: false,
          unique: false,
          config: {
            targetModelId: orderModelId,
            onDelete: "set_null",
          },
        },
        {
          apiName: "required_order",
          label: "Required Order",
          type: "many_to_one",
          required: false,
          unique: false,
          config: {
            targetModelId: orderModelId,
            onDelete: "restrict",
          },
        },
      ],
    });
    taskModelId = taskModel.id;

    const taskOrderField = taskModel.fields.find((f) => f.apiName === "order");
    const taskReqOrderField = taskModel.fields.find((f) => f.apiName === "required_order");
    if (!taskOrderField || !taskReqOrderField) {
      throw new Error("Expected task inverse fields");
    }

    await db
      .insertInto("_sys_permissions")
      .values({
        role: "viewer",
        model_id: orderModelId,
        can_read: true,
        can_create: false,
        can_update: false,
        can_delete: false,
      })
      .execute();

    app = await buildApp({
      db,
      dataDb,
      devUsers: [{ token: ADMIN_TOKEN, id: "m22-admin", roles: ["admin"] }],
    });
    await app.ready();

    // Add O2M fields on orderModel via planModelChange + applyModelChange
    const orderDesired = {
      label: orderModel.label,
      apiName: orderModel.apiName,
      scope: orderModel.scope,
      fields: [
        ...orderModel.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "new-tasks",
          apiName: "tasks",
          label: "Tasks",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: {
            targetModelId: taskModelId,
            inverseFieldId: taskOrderField.id,
            domain: { field: "active" as const, op: "eq" as const, value: true },
            allowLinkExisting: true,
            allowCreateNew: true,
            allowReassign: false,
          },
        },
        {
          clientKey: "new-strict-tasks",
          apiName: "strict_tasks",
          label: "Strict Tasks",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: {
            targetModelId: taskModelId,
            inverseFieldId: taskReqOrderField.id,
            allowLinkExisting: true,
            allowCreateNew: false,
            allowReassign: true,
          },
        },
      ],
    };
    const orderPlan = await planModelChange(db, orderModelId, orderDesired);
    await applyModelChange(db, orderModelId, orderDesired, orderPlan.planHash, false, {
      appliedBy: "admin",
    });

    // Mark required_order as required on taskModel
    const taskDesired = {
      label: taskModel.label,
      apiName: taskModel.apiName,
      scope: taskModel.scope,
      fields: taskModel.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.id === taskReqOrderField.id ? true : f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const taskPlan = await planModelChange(db, taskModelId, taskDesired);
    await applyModelChange(db, taskModelId, taskDesired, taskPlan.planHash, false, {
      appliedBy: "admin",
    });

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "m22-viewer@example.com", password: "m22-password-123" },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookie = loginRes.headers["set-cookie"];
    const cookieStr = Array.isArray(setCookie) ? (setCookie[0] ?? "") : (setCookie ?? "");
    const match = /erp_session=([^;]+)/.exec(cookieStr);
    if (!match?.[1]) throw new Error("Missing session cookie");
    restrictedSessionToken = match[1];

    // Seed customers
    const c1 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/customer`,
      headers: adminHeaders(companyAId),
      payload: { name: "Acme Gold", active: true, tier: "gold" },
    });
    customerIdActive = (c1.json() as { data: { id: string } }).data.id;

    const c2 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/customer`,
      headers: adminHeaders(companyAId),
      payload: { name: "Dormant Corp", active: false, tier: "silver" },
    });
    customerIdInactive = (c2.json() as { data: { id: string } }).data.id;

    const c3 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/customer`,
      headers: adminHeaders(companyBId),
      payload: { name: "CompanyB Gold", active: true, tier: "gold" },
    });
    customerIdCompanyB = (c3.json() as { data: { id: string } }).data.id;

    // Seed tags
    const tg1 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/tag`,
      headers: adminHeaders(companyAId),
      payload: { name: "VIP", active: true },
    });
    tagActiveId = (tg1.json() as { data: { id: string } }).data.id;

    const tg2 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/tag`,
      headers: adminHeaders(companyAId),
      payload: { name: "Legacy", active: false },
    });
    tagArchivedId = (tg2.json() as { data: { id: string } }).data.id;

    // Seed other order + tasks
    const otherOrderRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: { code: "ORD-OTHER", customer: customerIdActive },
    });
    const otherOrderId = (otherOrderRes.json() as { data: { id: string } }).data.id;

    const t1 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/task`,
      headers: adminHeaders(companyAId),
      payload: { title: "Orphan Active Task", active: true, required_order: otherOrderId },
    });
    taskOrphanActiveId = (t1.json() as { data: { id: string } }).data.id;

    const t2 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/task`,
      headers: adminHeaders(companyAId),
      payload: { title: "Orphan Inactive Task", active: false, required_order: otherOrderId },
    });
    taskOrphanInactiveId = (t2.json() as { data: { id: string } }).data.id;

    const t3 = await app.inject({
      method: "POST",
      url: `/data/${appApi}/task`,
      headers: adminHeaders(companyAId),
      payload: {
        title: "Assigned Task",
        active: true,
        order: otherOrderId,
        required_order: otherOrderId,
      },
    });
    taskAssignedToOtherId = (t3.json() as { data: { id: string } }).data.id;

    const otherOrderBRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyBId),
      payload: { code: "ORD-B", customer: customerIdCompanyB },
    });
    const otherOrderBId = (otherOrderBRes.json() as { data: { id: string } }).data.id;
    const tB = await app.inject({
      method: "POST",
      url: `/data/${appApi}/task`,
      headers: adminHeaders(companyBId),
      payload: { title: "Company B Task", active: true, required_order: otherOrderBId },
    });
    taskCompanyBId = (tB.json() as { data: { id: string } }).data.id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await dataDb?.destroy();
    await db?.destroy();
    await container?.stop();
  });

  it("D137: POST /data/:app/:model/relation-options/:fieldApiName enforces read permission, company scope, and O2M allowReassign", async () => {
    // 1. Viewer lacks read permission on customer -> 403
    const deniedRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/relation-options/customer`,
      headers: cookieHeaders(restrictedSessionToken, companyAId),
      payload: {},
    });
    expect(deniedRes.statusCode).toBe(403);

    // 2. O2M tasks (allowReassign=false, static domain active=true): returns only orphan active task
    const o2mRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/relation-options/tasks`,
      headers: adminHeaders(companyAId),
      payload: {},
    });
    expect(o2mRes.statusCode).toBe(200);
    const o2mBody = o2mRes.json() as {
      items: Array<{ id: string; label: string }>;
      total: number;
      hasMore: boolean;
    };
    const ids = o2mBody.items.map((i) => i.id);
    expect(ids).toContain(taskOrphanActiveId);
    expect(ids).not.toContain(taskOrphanInactiveId);
    expect(ids).not.toContain(taskAssignedToOtherId);
    expect(ids).not.toContain(taskCompanyBId);

    // 3. O2M strict_tasks (allowReassign=true): includes tasks assigned to other orders
    const reassignRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/relation-options/strict_tasks`,
      headers: adminHeaders(companyAId),
      payload: {},
    });
    expect(reassignRes.statusCode).toBe(200);
    const reassignIds = (reassignRes.json() as { items: Array<{ id: string }> }).items.map(
      (i) => i.id,
    );
    expect(reassignIds).toContain(taskAssignedToOtherId);
  });

  it("D138: resolveEffectiveRelationDomain and relation-options compose static + dynamic domains with AND and support search/paging", async () => {
    const composed = resolveEffectiveRelationDomain(
      { field: "active", op: "eq", value: true },
      { field: "tier", op: "eq", value: "gold" },
    );
    expect(composed).toEqual({
      and: [
        { field: "active", op: "eq", value: true },
        { field: "tier", op: "eq", value: "gold" },
      ],
    });

    // Add a second active customer with tier="silver"
    const silverRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/customer`,
      headers: adminHeaders(companyAId),
      payload: { name: "Silver Active", active: true, tier: "silver" },
    });
    const silverId = (silverRes.json() as { data: { id: string } }).data.id;

    // Query customer with dynamicDomain tier=gold -> excludes Dormant Corp (active=false) and Silver Active (tier=silver)
    const optRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/relation-options/customer`,
      headers: adminHeaders(companyAId),
      payload: {
        q: "Acme",
        limit: 10,
        offset: 0,
        dynamicDomain: { field: "tier", op: "eq", value: "gold" },
      },
    });
    expect(optRes.statusCode).toBe(200);
    const optBody = optRes.json() as {
      items: Array<{ id: string }>;
      total: number;
      hasMore: boolean;
    };
    expect(optBody.total).toBe(1);
    expect(optBody.hasMore).toBe(false);
    expect(optBody.items.map((i) => i.id)).toEqual([customerIdActive]);
    expect(optBody.items.map((i) => i.id)).not.toContain(silverId);
    expect(optBody.items.map((i) => i.id)).not.toContain(customerIdInactive);
  });

  it("D139: OneToManyMutation link links existing orphan child records and rejects already-assigned when allowReassign is false", async () => {
    const ordRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-LINK-1",
        customer: customerIdActive,
        tasks: { link: [taskOrphanActiveId] },
      },
    });
    expect(ordRes.statusCode).toBe(201);
    const ordData = (ordRes.json() as { data: { id: string; tasks: Array<{ id: string }> } }).data;
    expect(ordData.tasks.map((t) => t.id)).toContain(taskOrphanActiveId);

    // Attempting to link taskAssignedToOtherId (already assigned to another order) fails when allowReassign=false
    const conflictRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-LINK-FAIL",
        customer: customerIdActive,
        tasks: { link: [taskAssignedToOtherId] },
      },
    });
    expect(conflictRes.statusCode).toBe(400);
  });

  it("D140: OneToManyMutation unlink sets inverse FK to NULL when nullable and returns 422 RELATION_UNLINK_NOT_NULLABLE when required", async () => {
    const ordRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-UNLINK-1",
        customer: customerIdActive,
        tasks: { create: [{ title: "Temp Linked Task", active: true, required_order: null }] },
      },
    });
    // Note: required_order is required, so let's create with a valid required_order by linking taskOrphanActiveId
    expect(ordRes.statusCode).toBe(400);

    const ord2Res = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-UNLINK-2",
        customer: customerIdActive,
      },
    });
    expect(ord2Res.statusCode).toBe(201);
    const ord2Id = (ord2Res.json() as { data: { id: string } }).data.id;

    // Update taskOrphanActiveId to point to ord2Id via link
    const linkRes = await app.inject({
      method: "PATCH",
      url: `/data/${appApi}/order/${ord2Id}`,
      headers: adminHeaders(companyAId),
      payload: { tasks: { unlink: [taskOrphanActiveId] } },
    });
    // taskOrphanActiveId belongs to ORD-LINK-1, not ord2Id -> 404
    expect(linkRes.statusCode).toBe(404);

    // Unlink taskOrphanActiveId from its actual parent (get its parent first)
    const taskGet = await app.inject({
      method: "GET",
      url: `/data/${appApi}/task/${taskOrphanActiveId}`,
      headers: adminHeaders(companyAId),
    });
    const actualParentId = (taskGet.json() as { data: { order: string } }).data.order;

    const unlinkOk = await app.inject({
      method: "PATCH",
      url: `/data/${appApi}/order/${actualParentId}`,
      headers: adminHeaders(companyAId),
      payload: { tasks: { unlink: [taskOrphanActiveId] } },
    });
    expect(unlinkOk.statusCode).toBe(200);
    expect(
      (unlinkOk.json() as { data: { tasks: Array<{ id: string }> } }).data.tasks.map((t) => t.id),
    ).not.toContain(taskOrphanActiveId);

    // Confirm task still exists with order = null
    const taskAfter = await app.inject({
      method: "GET",
      url: `/data/${appApi}/task/${taskOrphanActiveId}`,
      headers: adminHeaders(companyAId),
    });
    expect(taskAfter.statusCode).toBe(200);
    expect((taskAfter.json() as { data: { order: string | null } }).data.order).toBeNull();

    // Now test unlink on strict_tasks (where required_order is required) -> 422 RELATION_UNLINK_NOT_NULLABLE
    const strictTaskGet = await app.inject({
      method: "GET",
      url: `/data/${appApi}/task/${taskAssignedToOtherId}`,
      headers: adminHeaders(companyAId),
    });
    const strictParentId = (strictTaskGet.json() as { data: { required_order: string } }).data
      .required_order;

    const unlinkBlocked = await app.inject({
      method: "PATCH",
      url: `/data/${appApi}/order/${strictParentId}`,
      headers: adminHeaders(companyAId),
      payload: { strict_tasks: { unlink: [taskAssignedToOtherId] } },
    });
    expect(unlinkBlocked.statusCode).toBe(422);
    expect((unlinkBlocked.json() as { error: { code: string } }).error.code).toBe(
      "RELATION_UNLINK_NOT_NULLABLE",
    );
  });

  it("D141: Static config.domain is enforced on POST/PATCH for M2O, O2M link, and M2M ids returning 422 RELATION_DOMAIN_VIOLATION", async () => {
    // 1. M2O out-of-domain customer (active=false) -> 422
    const m2oFail = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: { code: "ORD-BAD-M2O", customer: customerIdInactive },
    });
    expect(m2oFail.statusCode).toBe(422);
    expect((m2oFail.json() as { error: { code: string } }).error.code).toBe(
      "RELATION_DOMAIN_VIOLATION",
    );

    // 2. O2M link out-of-domain task (active=false) -> 422
    const o2mFail = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-BAD-O2M",
        customer: customerIdActive,
        tasks: { link: [taskOrphanInactiveId] },
      },
    });
    expect(o2mFail.statusCode).toBe(422);
    expect((o2mFail.json() as { error: { code: string } }).error.code).toBe(
      "RELATION_DOMAIN_VIOLATION",
    );

    // 3. M2M out-of-domain tag (active=false) -> 422
    const m2mFail = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-BAD-M2M",
        customer: customerIdActive,
        tags: [tagActiveId, tagArchivedId],
      },
    });
    expect(m2mFail.statusCode).toBe(422);
    expect((m2mFail.json() as { error: { code: string } }).error.code).toBe(
      "RELATION_DOMAIN_VIOLATION",
    );
  });

  it("D142: QuickJS on_load and field_change scripts support ui.setFieldOverride(field, { domain }) returning FilterNode", async () => {
    const createScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: orderModelId,
        name: "m22_dynamic_domain_onload",
        label: "M22 Dynamic Domain OnLoad",
        trigger: "on_load",
        sourceTs: `
          ui.setFieldOverride("customer", {
            domain: { field: "tier", op: "eq", value: "gold" },
          });
          return {};
        `,
      },
    });
    expect(createScriptRes.statusCode).toBe(201);

    const onLoadRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/on-load`,
      headers: adminHeaders(companyAId),
      payload: { values: {} },
    });
    expect(onLoadRes.statusCode).toBe(200);
    const body = onLoadRes.json() as {
      fieldOverrides: Record<string, { domain?: unknown }>;
    };
    expect(body.fieldOverrides.customer?.domain).toEqual({
      field: "tier",
      op: "eq",
      value: "gold",
    });
  });

  it("D143: .smapp export, plan, and apply round-trip domain and O2M flags", async () => {
    const exported = (await exportAppPackage(db, appId, {})).package;
    const orderModelPkg = exported.models.find((m) => m.apiName === "order");
    expect(orderModelPkg).toBeDefined();

    const customerFieldPkg = orderModelPkg?.fields.find((f) => f.apiName === "customer");
    const tasksFieldPkg = orderModelPkg?.fields.find((f) => f.apiName === "tasks");
    expect(customerFieldPkg?.relation?.domain).toEqual({
      field: "active",
      op: "eq",
      value: true,
    });
    expect(tasksFieldPkg?.relation?.domain).toEqual({ field: "active", op: "eq", value: true });
    expect(tasksFieldPkg?.relation?.allowLinkExisting).toBe(true);
    expect(tasksFieldPkg?.relation?.allowCreateNew).toBe(true);
    expect(tasksFieldPkg?.relation?.allowReassign).toBe(false);

    // Re-plan as an upgrade with modified O2M flags -> valid plan
    const cloned = structuredClone(exported);
    cloned.manifest.version = "1.0.1";
    const clonedOrder = cloned.models.find((m) => m.apiName === "order");
    const clonedTasks = clonedOrder?.fields.find((f) => f.apiName === "tasks");
    if (clonedTasks?.relation) {
      clonedTasks.relation.allowReassign = true;
    }

    const planRes = await planAppPackage(db, { package: cloned });
    expect(planRes.mode).toBe("upgrade");
    const applyRes = await applyAppPackage(db, {
      package: cloned,
      acknowledgeDestructive: false,
      actorId: "admin",
    });
    expect(applyRes.install.appId).toBe(appId);

    const reExported = (await exportAppPackage(db, appId, {})).package;
    const reTasks = reExported.models
      .find((m) => m.apiName === "order")
      ?.fields.find((f) => f.apiName === "tasks");
    expect(reTasks?.relation?.allowReassign).toBe(true);
  });

  it("D144: Cross-company records never leak in relation-options and cannot be linked via O2M", async () => {
    const optRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order/relation-options/customer`,
      headers: adminHeaders(companyAId),
      payload: {},
    });
    expect(optRes.statusCode).toBe(200);
    const ids = (optRes.json() as { items: Array<{ id: string }> }).items.map((i) => i.id);
    expect(ids).not.toContain(customerIdCompanyB);

    const linkCrossCompany = await app.inject({
      method: "POST",
      url: `/data/${appApi}/order`,
      headers: adminHeaders(companyAId),
      payload: {
        code: "ORD-CROSS-CO",
        customer: customerIdActive,
        tasks: { link: [taskCompanyBId] },
      },
    });
    expect(linkCrossCompany.statusCode).toBe(404);
  });
});
