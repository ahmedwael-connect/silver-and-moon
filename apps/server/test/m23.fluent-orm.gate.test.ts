import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m23-admin-token";
const CLERK_TOKEN = "m23-clerk-token";

describe("M23 Fluent ORM SDK v3 — Server Gate (D145–D152)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;

  let companyAId: string;
  let companyBId: string;
  let appId: string;
  let customerModelId: string;
  let tagModelId: string;
  let orderModelId: string;
  let lineModelId: string;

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

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    companies = new CompanyService(db);
    const compA = await companies.createCompany({ code: "M23A", name: "M23 Company A" });
    const compB = await companies.createCompany({ code: "M23B", name: "M23 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    const adminRow = await db
      .insertInto("_sys_users")
      .values({
        id: "23232323-2323-2323-2323-232323232301",
        email: "m23-admin@example.com",
        display_name: "M23 Admin",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    const clerkRow = await db
      .insertInto("_sys_users")
      .values({
        id: "23232323-2323-2323-2323-232323232302",
        email: "m23-clerk@example.com",
        display_name: "M23 Clerk",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    await db
      .insertInto("_sys_user_roles")
      .values([
        { user_id: adminRow.id, role: "admin" },
        { user_id: clerkRow.id, role: "clerk" },
      ])
      .execute();

    await companies.setUserCompanies(adminRow.id, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });
    await companies.setUserCompanies(clerkRow.id, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: ADMIN_TOKEN, id: adminRow.id, roles: ["admin"] },
        { token: CLERK_TOKEN, id: clerkRow.id, roles: ["clerk"] },
      ],
    });

    meta = new MetadataService(db);

    const createdApp = await meta.createApp({
      apiName: "shop",
      label: "Shop",
    });
    appId = createdApp.id;

    const customerModel = await meta.createModel(appId, {
      apiName: "customer",
      label: "Customer",
      scope: "company",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: true },
        { apiName: "name", label: "Name", type: "text", required: true },
        { apiName: "tier", label: "Tier", type: "text", required: false },
      ],
    });
    customerModelId = customerModel.id;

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
      fields: [
        { apiName: "order_no", label: "Order No", type: "text", required: true },
        {
          apiName: "customer_id",
          label: "Customer",
          type: "many_to_one",
          required: false,
          config: { targetModelId: customerModelId, onDelete: "restrict" },
        },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: true,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "confirmed", label: "Confirmed" },
              { value: "paid", label: "Paid" },
            ],
          },
        },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: false,
          config: { precision: 12, scale: 2 },
        },
        {
          apiName: "tag_ids",
          label: "Tags",
          type: "many_to_many",
          required: false,
          config: { targetModelId: tagModelId },
        },
      ],
    });
    orderModelId = orderModel.id;

    const lineModel = await meta.createModel(appId, {
      apiName: "order_line",
      label: "Order Line",
      scope: "company",
      fields: [
        {
          apiName: "order_id",
          label: "Order",
          type: "many_to_one",
          required: true,
          config: { targetModelId: orderModelId, onDelete: "cascade" },
        },
        { apiName: "sku", label: "SKU", type: "text", required: true },
        { apiName: "qty", label: "Qty", type: "number", required: true },
      ],
    });
    lineModelId = lineModel.id;

    // Add inverse one_to_many "lines" on order
    const orderDetail = (
      await app.inject({
        method: "GET",
        url: `/meta/models/${orderModelId}`,
        headers: adminHeaders(),
      })
    ).json<{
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
    }>();
    const lineDetail = (
      await app.inject({
        method: "GET",
        url: `/meta/models/${lineModelId}`,
        headers: adminHeaders(),
      })
    ).json<{ fields: Array<{ id: string; apiName: string }> }>();
    const inverseField = lineDetail.fields.find((f) => f.apiName === "order_id");
    expect(inverseField).toBeDefined();
    if (!inverseField) throw new Error("order_id inverse field missing");
    const desiredSpec = {
      apiName: "order",
      label: "Order",
      fields: [
        ...orderDetail.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "lines",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many",
          required: false,
          unique: false,
          config: {
            targetModelId: lineModelId,
            inverseFieldId: inverseField.id,
          },
        },
      ],
    };
    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${orderModelId}/plan`,
      headers: adminHeaders(),
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const planBody = planRes.json<{ planHash: string }>();
    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${orderModelId}/apply`,
      headers: adminHeaders(),
      payload: {
        baseRevision: orderDetail.revision,
        planHash: planBody.planHash,
        desiredSpec,
        acknowledgements: [],
      },
    });
    expect(applyRes.statusCode).toBe(200);

    const statusField = orderDetail.fields.find((f) => f.apiName === "status");
    if (!statusField) throw new Error("status field missing");

    // Workflow on order: draft -> confirmed (with guard amount > 0) -> paid
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/workflow`,
      headers: adminHeaders(),
      payload: {
        fieldId: statusField.id,
        initialState: "draft",
        lockedStates: ["paid"],
        enabled: true,
        transitions: [
          {
            name: "confirm",
            label: "Confirm",
            fromStates: ["draft"],
            toState: "confirmed",
            guardExpr: "amount > 0",
            allowedRoles: ["admin", "clerk"],
          },
          {
            name: "mark_paid",
            label: "Mark Paid",
            fromStates: ["confirmed"],
            toState: "paid",
            allowedRoles: ["admin"],
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Grant clerk permissions on customer, order, order_line (NOT tag!)
    for (const modelId of [customerModelId, orderModelId, lineModelId]) {
      const permRes = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: adminHeaders(),
        payload: {
          modelId,
          role: "clerk",
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: false,
        },
      });
      expect(permRes.statusCode).toBe(200);
    }
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await container.stop();
  });

  async function runActionScript(
    name: string,
    sourceTs: string,
    modelId = orderModelId,
    headers: Record<string, string> = adminHeaders(),
    recordId?: string,
  ): Promise<{ statusCode: number; body: Record<string, unknown> }> {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId,
        name,
        label: name,
        trigger: "action",
        sourceTs,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const script = scriptRes.json<{ id: string }>();

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId,
        name,
        label: name,
        scriptId: script.id,
        placement: recordId ? "form" : "list",
      },
    });
    expect(actionRes.statusCode).toBe(201);

    const execUrl = recordId
      ? `/data/shop/order/${recordId}/actions/${name}`
      : `/data/shop/order/actions/${name}`;
    const execRes = await app.inject({
      method: "POST",
      url: execUrl,
      headers,
      payload: {},
    });
    return { statusCode: execRes.statusCode, body: execRes.json<Record<string, unknown>>() };
  }

  it("D145: fluent query builder supports where, orWhere, orderBy, limit, offset, all, first, find, findMany, count, exists, and env.current/env.model", async () => {
    const c1 = (
      await app.inject({
        method: "POST",
        url: "/data/shop/customer",
        headers: adminHeaders(),
        payload: { code: "C01", name: "Alpha", tier: "gold" },
      })
    ).json<{ data: { id: string } }>().data;
    const c2 = (
      await app.inject({
        method: "POST",
        url: "/data/shop/customer",
        headers: adminHeaders(),
        payload: { code: "C02", name: "Beta", tier: "silver" },
      })
    ).json<{ data: { id: string } }>().data;
    const c3 = (
      await app.inject({
        method: "POST",
        url: "/data/shop/customer",
        headers: adminHeaders(),
        payload: { code: "C03", name: "Gamma", tier: null },
      })
    ).json<{ data: { id: string } }>().data;

    const { statusCode, body } = await runActionScript(
      "d145_query",
      `
      const goldOrGamma = env.shop.customer
        .where({ tier: "gold" })
        .orWhere({ name: { startsWith: "Gam" } })
        .orderBy("code", "asc")
        .all();

      const paged = env.current.customer
        .where({ code: { in: ["C01", "C02", "C03"] } })
        .orderBy("code", "desc")
        .limit(1)
        .offset(1)
        .first();

      const found = env.model("customer").find(${JSON.stringify(c2.id)});
      const missing = env.model("customer").find("00000000-0000-0000-0000-000000000000");
      const many = env.shop.customer.findMany([${JSON.stringify(c1.id)}, ${JSON.stringify(c3.id)}]);
      const nullTierCount = env.shop.customer.where({ tier: { isNull: true } }).count();
      const hasAlpha = env.shop.customer.where({ name: { contains: "lph" } }).exists();

      return {
        goldOrGammaCodes: goldOrGamma.map((r) => r.code),
        pagedCode: paged ? paged.code : null,
        foundCode: found ? found.code : null,
        missing,
        manyCount: many.length,
        nullTierCount,
        hasAlpha,
      };
      `,
    );

    expect(statusCode === 200 ? 200 : body).toBe(200);
    expect(body.result).toEqual({
      goldOrGammaCodes: ["C01", "C03"],
      pagedCode: "C02",
      foundCode: "C02",
      missing: null,
      manyCount: 2,
      nullTierCount: 1,
      hasAlpha: true,
    });
  });

  it("D146: fluent aggregations (sum, avg, min, max) and updateWhere work accurately", async () => {
    await app.inject({
      method: "POST",
      url: "/data/shop/order",
      headers: adminHeaders(),
      payload: { order_no: "ORD-101", status: "draft", amount: "100.00" },
    });
    await app.inject({
      method: "POST",
      url: "/data/shop/order",
      headers: adminHeaders(),
      payload: { order_no: "ORD-102", status: "draft", amount: "200.00" },
    });

    const { statusCode, body } = await runActionScript(
      "d146_agg_update",
      `
      const q = env.current.order.where({ order_no: { startsWith: "ORD-10" } });
      const total = q.sum("amount");
      const average = q.avg("amount");
      const minVal = q.min("amount");
      const maxVal = q.max("amount");
      const updated = q.updateWhere({ amount: "250.00" });
      const newTotal = q.sum("amount");
      return { total, average, minVal, maxVal, updatedCount: updated.length, newTotal };
      `,
    );

    expect(statusCode === 200 ? 200 : body).toBe(200);
    expect(body.result).toMatchObject({
      updatedCount: 2,
    });
    const res = body.result as Record<string, unknown>;
    expect(Number(res.total)).toBe(300);
    expect(Number(res.average)).toBe(150);
    expect(Number(res.minVal)).toBe(100);
    expect(Number(res.maxVal)).toBe(200);
    expect(Number(res.newTotal)).toBe(500);
  });

  it("D147: batched include() hydrates M2O, O2M, and M2M and enforces ORM_MAX_INCLUDE_FIELDS=5 and target read permission", async () => {
    const cust = (
      await app.inject({
        method: "POST",
        url: "/data/shop/customer",
        headers: adminHeaders(),
        payload: { code: "INC-C1", name: "Include Customer" },
      })
    ).json<{ data: { id: string } }>().data;

    const tag = (
      await app.inject({
        method: "POST",
        url: "/data/shop/tag",
        headers: adminHeaders(),
        payload: { name: "VIP" },
      })
    ).json<{ data: { id: string } }>().data;

    const orderRes = await app.inject({
      method: "POST",
      url: "/data/shop/order",
      headers: adminHeaders(),
      payload: {
        order_no: "INC-O1",
        customer_id: cust.id,
        status: "draft",
        amount: "50.00",
        tag_ids: [tag.id],
        lines: { create: [{ sku: "SKU-1", qty: 3 }] },
      },
    });
    expect(orderRes.statusCode === 201 ? 201 : orderRes.json()).toBe(201);
    const order = orderRes.json<{ data: { id: string } }>().data;

    const okRes = await runActionScript(
      "d147_include_ok",
      `
      const rows = env.shop.order
        .where({ id: ${JSON.stringify(order.id)} })
        .include("customer_id", "lines", "tag_ids")
        .all();
      const first = rows[0];
      return {
        customerName: first.customer_id.name,
        lineSku: first.lines[0].sku,
        lineQty: first.lines[0].qty,
        tagName: first.tag_ids[0].name,
      };
      `,
    );
    expect(okRes.statusCode === 200 ? 200 : okRes.body).toBe(200);
    expect(okRes.body.result).toEqual({
      customerName: "Include Customer",
      lineSku: "SKU-1",
      lineQty: 3,
      tagName: "VIP",
    });

    // Enforce ORM_MAX_INCLUDE_FIELDS = 5
    const capRes = await runActionScript(
      "d147_include_cap",
      `
      return env.shop.order
        .include("a", "b", "c", "d", "e", "f")
        .all();
      `,
    );
    expect(capRes.statusCode).toBe(400);
    expect((capRes.body.error as { code: string }).code).toBe("INVALID_INPUT");

    // Enforce target read permission: clerk has NO read permission on tag
    const permRes = await runActionScript(
      "d147_include_perm",
      `
      return env.shop.order.include("tag_ids").all();
      `,
      orderModelId,
      clerkHeaders(),
    );
    expect(permRes.statusCode).toBe(403);
    expect((permRes.body.error as { code: string }).code).toBe("PERMISSION_DENIED");
  });

  it("D148: fluent create, update, delete, upsert, and backward-compatible db.* work together", async () => {
    const { statusCode, body } = await runActionScript(
      "d148_mutations",
      `
      const c1 = env.shop.customer.upsert({ code: "UPS-1" }, { name: "Upsert Initial", tier: "bronze" });
      const c2 = env.shop.customer.upsert({ code: "UPS-1" }, { name: "Upsert Updated", tier: "gold" });
      const o1 = env.shop.order.create({ order_no: "MUT-1", customer_id: c1.id, status: "draft", amount: "10.00" });
      const o1Upd = env.shop.order.update(o1.id, { amount: "20.00" });
      const legacyGet = db.get("shop", "order", o1.id);
      env.shop.order.delete(o1.id);
      const afterDel = env.shop.order.find(o1.id);
      return {
        sameId: c1.id === c2.id,
        updatedName: c2.name,
        o1Amount: o1Upd.amount,
        legacyAmount: legacyGet ? legacyGet.amount : null,
        afterDel,
      };
      `,
    );

    expect(statusCode === 200 ? 200 : body).toBe(200);
    expect(body.result).toEqual({
      sameId: true,
      updatedName: "Upsert Updated",
      o1Amount: "20.00",
      legacyAmount: "20.00",
      afterDel: null,
    });
  });

  it("D149: logNote() and scheduleActivity() run atomically and roll back on abort()", async () => {
    const order = (
      await app.inject({
        method: "POST",
        url: "/data/shop/order",
        headers: adminHeaders(),
        payload: { order_no: "ACT-1", status: "draft", amount: "75.00" },
      })
    ).json<{ data: { id: string } }>().data;

    const okRes = await runActionScript(
      "d149_chatter_ok",
      `
      const note = env.current.order.logNote(ctx.record.id, "Reviewed by ORM");
      const act = env.current.order.scheduleActivity(ctx.record.id, {
        type: "todo",
        summary: "Send invoice",
        dueDays: 3
      });
      return { noteBody: note.body, actSummary: act.summary };
      `,
      orderModelId,
      adminHeaders(),
      order.id,
    );
    expect(okRes.statusCode === 200 ? 200 : okRes.body).toBe(200);
    expect(okRes.body.result).toEqual({
      noteBody: "Reviewed by ORM",
      actSummary: "Send invoice",
    });

    // Rollback on abort()
    const abortRes = await runActionScript(
      "d149_chatter_abort",
      `
      env.current.order.logNote(ctx.record.id, "Should be rolled back");
      abort("ROLLBACK_TEST", "Rolling back chatter note");
      `,
      orderModelId,
      adminHeaders(),
      order.id,
    );
    expect(abortRes.statusCode).toBe(400);

    const timelineRes = await app.inject({
      method: "GET",
      url: `/data/shop/order/${order.id}/chatter`,
      headers: adminHeaders(),
    });
    expect(timelineRes.statusCode).toBe(200);
    const items = timelineRes.json<{ items: Array<{ body?: string }> }>().items;
    expect(items.some((m) => m.body === "Reviewed by ORM")).toBe(true);
    expect(items.some((m) => m.body === "Should be rolled back")).toBe(false);
  });

  it("D150: transition() enforces workflow guards and allowedRoles atomically", async () => {
    const orderZero = (
      await app.inject({
        method: "POST",
        url: "/data/shop/order",
        headers: adminHeaders(),
        payload: { order_no: "WF-0", status: "draft", amount: "0.00" },
      })
    ).json<{ data: { id: string } }>().data;

    const guardFail = await runActionScript(
      "d150_guard_fail",
      `return env.current.order.transition(ctx.record.id, "confirm");`,
      orderModelId,
      adminHeaders(),
      orderZero.id,
    );
    expect(guardFail.statusCode === 409 ? 409 : guardFail.body).toBe(409);
    expect((guardFail.body.error as { code: string }).code).toBe("WORKFLOW_GUARD_FAILED");

    const orderOk = (
      await app.inject({
        method: "POST",
        url: "/data/shop/order",
        headers: adminHeaders(),
        payload: { order_no: "WF-1", status: "draft", amount: "99.00" },
      })
    ).json<{ data: { id: string } }>().data;

    // Clerk can confirm
    const confirmOk = await runActionScript(
      "d150_confirm_clerk",
      `return env.current.order.transition(ctx.record.id, "confirm");`,
      orderModelId,
      clerkHeaders(),
      orderOk.id,
    );
    expect(confirmOk.statusCode).toBe(200);
    expect((confirmOk.body.result as { status: string }).status).toBe("confirmed");

    // Clerk cannot mark_paid (admin-only)
    const paidForbidden = await runActionScript(
      "d150_paid_clerk",
      `return env.current.order.transition(ctx.record.id, "mark_paid");`,
      orderModelId,
      clerkHeaders(),
      orderOk.id,
    );
    expect(paidForbidden.statusCode).toBe(403);
    expect((paidForbidden.body.error as { code: string }).code).toBe("FORBIDDEN");
  });

  it("D151: env.* enforces RBAC and multi-company isolation", async () => {
    await app.inject({
      method: "POST",
      url: "/data/shop/customer",
      headers: adminHeaders(companyBId),
      payload: { code: "COMP-B", name: "Company B Secret" },
    });

    // Company A script cannot see Company B customer
    const isoRes = await runActionScript(
      "d151_iso",
      `return env.shop.customer.where({ code: "COMP-B" }).all();`,
      orderModelId,
      adminHeaders(companyAId),
    );
    expect(isoRes.statusCode).toBe(200);
    expect(isoRes.body.result).toEqual([]);

    // Clerk cannot read tag model
    const rbacRes = await runActionScript(
      "d151_rbac",
      `return env.shop.tag.all();`,
      orderModelId,
      clerkHeaders(companyAId),
    );
    expect(rbacRes.statusCode).toBe(403);
    expect((rbacRes.body.error as { code: string }).code).toBe("PERMISSION_DENIED");
  });

  it("D152: GET /meta/scripts/types emits declare const env: EnvApi with per-app and per-model handles", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?appId=${appId}&modelId=${orderModelId}&trigger=action`,
      headers: adminHeaders(),
    });
    expect(res.statusCode).toBe(200);
    const { dts } = res.json<{ dts: string }>();
    expect(dts).toContain("declare const env: EnvApi;");
    expect(dts).toContain("interface OrmQueryBuilder<TModel");
    expect(dts).toContain("interface OrmModelHandle<TModel");
    expect(dts).toContain("interface EnvApp_shop {");
    expect(dts).toContain("order: OrmModelHandle<Model_shop_order>;");
    expect(dts).toContain("type EnvCurrentApi = EnvApp_shop;");
  });
});
