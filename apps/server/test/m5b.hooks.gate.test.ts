import type { FieldType, ModelScope, ScriptTrigger } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";
const WORKER_TOKEN = "worker-token-for-m5b-hooks-tests-123456";

interface FieldSpec {
  apiName: string;
  label: string;
  type: FieldType;
  required?: boolean;
}

async function setupModel(
  _db: DbClient,
  meta: MetadataService,
  params: {
    appId: string;
    apiName: string;
    label: string;
    scope?: ModelScope;
    fields: FieldSpec[];
  },
): Promise<{ id: string }> {
  return meta.createModel(params.appId, {
    apiName: params.apiName,
    label: params.label,
    scope: params.scope ?? "shared",
    fields: params.fields.map((f) => ({
      apiName: f.apiName,
      label: f.label,
      type: f.type,
      required: f.required ?? false,
      ...(f.type === "decimal" ? { config: { precision: 12, scale: 2 } } : {}),
    })),
  });
}

async function createHookScript(
  app: FastifyInstance,
  params: {
    appId: string;
    modelId: string;
    name: string;
    trigger: ScriptTrigger;
    sourceTs: string;
    enabled?: boolean;
  },
): Promise<{ id: string }> {
  const res = await app.inject({
    method: "POST",
    url: "/meta/scripts",
    headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    payload: {
      appId: params.appId,
      modelId: params.modelId,
      name: params.name,
      label: params.name,
      trigger: params.trigger,
      sourceTs: params.sourceTs,
      enabled: params.enabled ?? true,
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json<{ id: string }>();
}

describe("M5b Data Engine SDK & Transactional Lifecycle Hooks (T17-T28)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;
  let companies: CompanyService;
  let users: UserService;
  let workerUserId: string;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    meta = new MetadataService(db);
    companies = new CompanyService(db);
    users = new UserService(db, 1024);

    const worker = await users.createUser({
      email: "m5b-worker@example.com",
      displayName: "M5b Worker",
      password: "worker-password-1234",
      roles: ["worker"],
      companyIds: [],
    });
    workerUserId = worker.id;

    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [{ token: WORKER_TOKEN, id: workerUserId, roles: ["worker"] }],
      scryptN: 1024,
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("T17: before_create mutates returned fields with Decimal and blocks system field overrides", async () => {
    const appRec = await meta.createApp({ apiName: "app17", label: "App 17" });
    const orderModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "order",
      label: "Order",
      fields: [
        { apiName: "qty", label: "Qty", type: "number", required: true },
        { apiName: "price", label: "Price", type: "decimal", required: true },
        { apiName: "total", label: "Total", type: "decimal", required: false },
      ],
    });

    await createHookScript(app, {
      appId: appRec.id,
      modelId: orderModel.id,
      name: "calc_total",
      trigger: "before_create",
      sourceTs: `
        const r = ctx.record as { qty: number; price: string };
        const total = Decimal(String(r.qty)).mul(r.price).toFixed(2);
        return { total };
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app17/order",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { qty: 3, price: "19.99" },
    });
    expect(res.statusCode).toBe(201);
    const created = res.json<{ data: { id: string; total: string } }>().data;
    expect(created.total).toBe("59.97");

    // Attempt to override a system field -> rejected
    const badModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "bad_order",
      label: "Bad Order",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
    });
    await createHookScript(app, {
      appId: appRec.id,
      modelId: badModel.id,
      name: "override_id",
      trigger: "before_create",
      sourceTs: `return { id: "00000000-0000-0000-0000-000000000000" };`,
    });

    const badRes = await app.inject({
      method: "POST",
      url: "/data/app17/bad_order",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "ORD-1" },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json<{ error: { code: string } }>().error.code).toBe("INVALID_INPUT");

    const listRes = await app.inject({
      method: "GET",
      url: "/data/app17/bad_order",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.json<{ data: unknown[] }>().data).toHaveLength(0);
  }, 30_000);

  it("T18: before_create abort() rolls back transaction and preserves execution log", async () => {
    const appRec = await meta.createApp({ apiName: "app18", label: "App 18" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "invoice",
      label: "Invoice",
      fields: [{ apiName: "amount", label: "Amount", type: "decimal", required: true }],
    });

    const script = await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "check_limit",
      trigger: "before_create",
      sourceTs: `
        const amt = Decimal(String((ctx.record as { amount: string }).amount));
        if (amt.gt("1000")) {
          log.warn("Limit exceeded for amount", amt.toString());
          abort("CREDIT_LIMIT", "Amount exceeds credit limit", [
            { field: "amount", code: "TOO_HIGH", message: "Max 1000 allowed" },
          ]);
        }
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app18/invoice",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { amount: "1500.00" },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json<{
      error: { code: string; message: string; details?: Array<{ field?: string; code: string }> };
    }>();
    expect(body.error.code).toBe("CREDIT_LIMIT");
    expect(body.error.message).toBe("Amount exceeds credit limit");
    expect(body.error.details?.[0]).toMatchObject({ field: "amount", code: "TOO_HIGH" });

    // Record was rolled back
    const listRes = await app.inject({
      method: "GET",
      url: "/data/app18/invoice",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.json<{ data: unknown[] }>().data).toHaveLength(0);

    // Log survived rollback
    const logsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${script.id}/logs`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(logsRes.statusCode).toBe(200);
    const logs = logsRes.json<{
      data: Array<{ status: string; errorCode: string | null; logs: Array<{ message: string }> }>;
    }>().data;
    expect(logs).toHaveLength(1);
    expect(logs[0]?.status).toBe("aborted");
    expect(logs[0]?.errorCode).toBe("CREDIT_LIMIT");
    expect(logs[0]?.logs[0]?.message).toContain("1500");
  });

  it("T19: multiple before_create hooks execute sequentially in alphabetical name order", async () => {
    const appRec = await meta.createApp({ apiName: "app19", label: "App 19" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "doc",
      label: "Doc",
      fields: [{ apiName: "trace", label: "Trace", type: "text", required: false }],
    });

    // Create in reverse alphabetical order to verify sorting by name ASC
    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "c_third",
      trigger: "before_create",
      sourceTs: `return { trace: String((ctx.record as { trace?: string }).trace ?? "") + "C" };`,
    });
    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "a_first",
      trigger: "before_create",
      sourceTs: `return { trace: String((ctx.record as { trace?: string }).trace ?? "") + "A" };`,
    });
    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "b_second",
      trigger: "before_create",
      sourceTs: `return { trace: String((ctx.record as { trace?: string }).trace ?? "") + "B" };`,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app19/doc",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { trace: "" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ data: { trace: string } }>().data.trace).toBe("ABC");
  });

  it("T20: before_update receives ctx.record and ctx.previous and mutates update fields", async () => {
    const appRec = await meta.createApp({ apiName: "app20", label: "App 20" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "line",
      label: "Line",
      fields: [
        { apiName: "qty", label: "Qty", type: "number", required: true },
        { apiName: "price", label: "Price", type: "decimal", required: true },
        { apiName: "total", label: "Total", type: "decimal", required: false },
        { apiName: "prev_qty", label: "Prev Qty", type: "number", required: false },
      ],
    });

    const createRes = await app.inject({
      method: "POST",
      url: "/data/app20/line",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { qty: 2, price: "10.00", total: "20.00" },
    });
    const created = createRes.json<{ data: { id: string } }>().data;

    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "recalc_on_update",
      trigger: "before_update",
      sourceTs: `
        const rec = ctx.record as { qty: number; price: string };
        const prev = ctx.previous as { qty: number };
        return {
          total: Decimal(String(rec.qty)).mul(rec.price).toFixed(2),
          prev_qty: prev.qty,
        };
      `,
    });

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/app20/line/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { qty: 5 },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json<{ data: { total: string; prev_qty: number } }>().data;
    expect(updated.total).toBe("50.00");
    expect(updated.prev_qty).toBe(2);
  });

  it("T21: after_create uses db.create to create a secondary record atomically", async () => {
    const appRec = await meta.createApp({ apiName: "app21", label: "App 21" });
    const parentModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "payment",
      label: "Payment",
      fields: [{ apiName: "amount", label: "Amount", type: "decimal", required: true }],
    });
    await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "ledger",
      label: "Ledger",
      fields: [
        { apiName: "ref_id", label: "Ref ID", type: "text", required: true },
        { apiName: "amount", label: "Amount", type: "decimal", required: true },
      ],
    });

    await createHookScript(app, {
      appId: appRec.id,
      modelId: parentModel.id,
      name: "post_ledger",
      trigger: "after_create",
      sourceTs: `
        const rec = ctx.record as { id: string; amount: string };
        db.create("app21", "ledger", { ref_id: rec.id, amount: rec.amount });
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app21/payment",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { amount: "250.50" },
    });
    expect(res.statusCode).toBe(201);
    const payment = res.json<{ data: { id: string } }>().data;

    const ledgerRes = await app.inject({
      method: "GET",
      url: "/data/app21/ledger",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const ledgers = ledgerRes.json<{ data: Array<{ ref_id: string; amount: string }> }>().data;
    expect(ledgers).toHaveLength(1);
    expect(ledgers[0]?.ref_id).toBe(payment.id);
    expect(ledgers[0]?.amount).toBe("250.50");
  });

  it("T22: after_create failure rolls back both primary and secondary records while preserving error logs", async () => {
    const appRec = await meta.createApp({ apiName: "app22", label: "App 22" });
    const parentModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "payment",
      label: "Payment",
      fields: [{ apiName: "amount", label: "Amount", type: "decimal", required: true }],
    });
    await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "ledger",
      label: "Ledger",
      fields: [{ apiName: "ref_id", label: "Ref ID", type: "text", required: true }],
    });

    const script = await createHookScript(app, {
      appId: appRec.id,
      modelId: parentModel.id,
      name: "post_and_fail",
      trigger: "after_create",
      sourceTs: `
        const rec = ctx.record as { id: string };
        db.create("app22", "ledger", { ref_id: rec.id });
        log.error("Simulating post-create failure");
        throw new Error("Downstream posting error");
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app22/payment",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { amount: "99.00" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe("SCRIPT_RUNTIME_ERROR");

    // Both primary and secondary records rolled back
    const payments = await app.inject({
      method: "GET",
      url: "/data/app22/payment",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(payments.json<{ data: unknown[] }>().data).toHaveLength(0);

    const ledgers = await app.inject({
      method: "GET",
      url: "/data/app22/ledger",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(ledgers.json<{ data: unknown[] }>().data).toHaveLength(0);

    // Error log preserved
    const logsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${script.id}/logs`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const logs = logsRes.json<{ data: Array<{ status: string; errorMessage: string | null }> }>()
      .data;
    expect(logs).toHaveLength(1);
    expect(logs[0]?.status).toBe("error");
    expect(logs[0]?.errorMessage).toContain("Downstream posting error");
  });

  it("T23: before_delete and after_delete execute with previous/record and roll back on failure", async () => {
    const appRec = await meta.createApp({ apiName: "app23", label: "App 23" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "item",
      label: "Item",
      fields: [{ apiName: "locked", label: "Locked", type: "boolean", required: true }],
    });
    await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "audit",
      label: "Audit",
      fields: [{ apiName: "deleted_id", label: "Deleted ID", type: "text", required: true }],
    });

    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "guard_locked",
      trigger: "before_delete",
      sourceTs: `
        const prev = ctx.previous as { locked: boolean };
        if (prev.locked) {
          abort("ITEM_LOCKED", "Cannot delete locked item");
        }
      `,
    });
    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "audit_delete",
      trigger: "after_delete",
      sourceTs: `
        if (ctx.record !== null) {
          throw new Error("Expected ctx.record to be null in after_delete");
        }
        const prev = ctx.previous as { id: string };
        db.create("app23", "audit", { deleted_id: prev.id });
      `,
    });

    const lockedRec = (
      await app.inject({
        method: "POST",
        url: "/data/app23/item",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { locked: true },
      })
    ).json<{ data: { id: string } }>().data;

    const delLocked = await app.inject({
      method: "DELETE",
      url: `/data/app23/item/${lockedRec.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delLocked.statusCode).toBe(400);
    expect(delLocked.json<{ error: { code: string } }>().error.code).toBe("ITEM_LOCKED");

    // Unlocked item deletes and writes audit via after_delete
    const unlockedRec = (
      await app.inject({
        method: "POST",
        url: "/data/app23/item",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { locked: false },
      })
    ).json<{ data: { id: string } }>().data;

    const delUnlocked = await app.inject({
      method: "DELETE",
      url: `/data/app23/item/${unlockedRec.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delUnlocked.statusCode).toBe(204);

    const audits = await app.inject({
      method: "GET",
      url: "/data/app23/audit",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(audits.json<{ data: Array<{ deleted_id: string }> }>().data[0]?.deleted_id).toBe(
      unlockedRec.id,
    );
  });

  it("T24: db.get, db.getMany, and db.query work synchronously inside QuickJS", async () => {
    const appRec = await meta.createApp({ apiName: "app24", label: "App 24" });
    await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "product",
      label: "Product",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true },
        { apiName: "price", label: "Price", type: "decimal", required: true },
      ],
    });
    const orderModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "summary",
      label: "Summary",
      fields: [{ apiName: "report", label: "Report", type: "text", required: false }],
    });

    const p1 = (
      await app.inject({
        method: "POST",
        url: "/data/app24/product",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { sku: "SKU-A", price: "10.00" },
      })
    ).json<{ data: { id: string } }>().data;
    const p2 = (
      await app.inject({
        method: "POST",
        url: "/data/app24/product",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { sku: "SKU-B", price: "25.00" },
      })
    ).json<{ data: { id: string } }>().data;

    await createHookScript(app, {
      appId: appRec.id,
      modelId: orderModel.id,
      name: "build_report",
      trigger: "before_create",
      sourceTs: `
        const one = db.get("app24", "product", ${JSON.stringify(p1.id)}) as { sku: string };
        const many = db.getMany("app24", "product", [${JSON.stringify(p1.id)}, ${JSON.stringify(p2.id)}]) as Array<{ sku: string }>;
        const queried = db.query("app24", "product", {
          filter: { field: "price", op: "gt", value: "15" },
          sort: "-sku",
          limit: 1,
          fields: ["id", "sku"],
        }) as { data: Array<{ sku: string }> };
        return { report: one.sku + "|" + String(many.length) + "|" + queried.data[0]?.sku };
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app24/summary",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {},
    });
    expect(res.statusCode).toBe(201);
    expect(res.json<{ data: { report: string } }>().data.report).toBe("SKU-A|2|SKU-B");
  });

  it("T25: db.* enforces invoking user permissions and company isolation", async () => {
    const coA = await companies.createCompany({ name: "Co A 25", code: "CA25" });
    const coB = await companies.createCompany({ name: "Co B 25", code: "CB25" });
    await users.createUser({
      email: "m5b-worker25@example.com",
      displayName: "M5b Worker 25",
      password: "worker-password-1234",
      roles: ["worker"],
      companyIds: [coA.id, coB.id],
      defaultCompanyId: coA.id,
    });

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m5b-worker25@example.com", password: "worker-password-1234" },
    });
    expect(loginRes.statusCode).toBe(200);
    const { token: worker25Token } = loginRes.json<{ token: string }>();
    expect(worker25Token).toBeTruthy();
    const workerHeaders = {
      authorization: `Bearer ${worker25Token}`,
    };

    const appRec = await meta.createApp({ apiName: "app25", label: "App 25" });
    const entryModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "entry",
      label: "Entry",
      scope: "company",
      fields: [{ apiName: "target_id", label: "Target ID", type: "text", required: true }],
    });
    const secretModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "secret",
      label: "Secret",
      scope: "company",
      fields: [{ apiName: "val", label: "Val", type: "text", required: true }],
    });

    // Grant worker create on entryModel, NO read on secretModel initially
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "worker",
        modelId: entryModel.id,
        canRead: true,
        canCreate: true,
        canUpdate: false,
        canDelete: false,
      },
    });

    // Admin creates a secret in Company A
    const secRes = await app.inject({
      method: "POST",
      url: "/data/app25/secret",
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": coA.id,
      },
      payload: { val: "top-secret" },
    });
    const secretId = secRes.json<{ data: { id: string } }>().data.id;

    await createHookScript(app, {
      appId: appRec.id,
      modelId: entryModel.id,
      name: "read_secret",
      trigger: "before_create",
      sourceTs: `
        const targetId = (ctx.record as { target_id: string }).target_id;
        db.get("app25", "secret", targetId);
      `,
    });

    // 1. Worker lacks read permission on secret -> 403 PERMISSION_DENIED
    const deniedRes = await app.inject({
      method: "POST",
      url: "/data/app25/entry",
      headers: {
        ...workerHeaders,
        "x-company-id": coA.id,
      },
      payload: { target_id: secretId },
    });
    expect(deniedRes.statusCode).toBe(403);
    expect(deniedRes.json<{ error: { code: string } }>().error.code).toBe("PERMISSION_DENIED");

    // 2. Grant worker read on secret, but call from Company B -> 404 RECORD_NOT_FOUND
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "worker",
        modelId: secretModel.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });

    const crossCompanyRes = await app.inject({
      method: "POST",
      url: "/data/app25/entry",
      headers: {
        ...workerHeaders,
        "x-company-id": coB.id,
      },
      payload: { target_id: secretId },
    });
    expect(crossCompanyRes.statusCode).toBe(404);
    expect(crossCompanyRes.json<{ error: { code: string } }>().error.code).toBe("RECORD_NOT_FOUND");
  });

  it("T26: recursive hook chain exceeding maxDepth (10) fails with SCRIPT_RECURSION_LIMIT and rolls back", async () => {
    const appRec = await meta.createApp({ apiName: "app26", label: "App 26" });
    const nodeModel = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "node",
      label: "Node",
      fields: [{ apiName: "step", label: "Step", type: "number", required: true }],
    });

    await createHookScript(app, {
      appId: appRec.id,
      modelId: nodeModel.id,
      name: "spawn_child",
      trigger: "after_create",
      sourceTs: `
        const rec = ctx.record as { step: number };
        db.create("app26", "node", { step: rec.step + 1 });
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app26/node",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { step: 1 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "SCRIPT_RECURSION_LIMIT" } });

    const listRes = await app.inject({
      method: "GET",
      url: "/data/app26/node",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.json<{ data: unknown[] }>().data).toHaveLength(0);
  }, 30_000);

  it("T27: script exceeding maxDbCalls (50) fails with SCRIPT_DB_LIMIT and rolls back", async () => {
    const appRec = await meta.createApp({ apiName: "app27", label: "App 27" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "batch",
      label: "Batch",
      fields: [{ apiName: "label", label: "Label", type: "text", required: true }],
    });

    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "too_many_queries",
      trigger: "before_create",
      sourceTs: `
        for (let i = 0; i < 55; i += 1) {
          db.query("app27", "batch", { limit: 1 });
        }
      `,
    });

    const res = await app.inject({
      method: "POST",
      url: "/data/app27/batch",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { label: "test" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe("SCRIPT_DB_LIMIT");
  });

  it("T28: request exceeding maxHooks (20) fails with SCRIPT_HOOK_BUDGET_EXCEEDED and disabled scripts are skipped", async () => {
    const appRec = await meta.createApp({ apiName: "app28", label: "App 28" });
    const model = await setupModel(db, meta, {
      appId: appRec.id,
      apiName: "ticket",
      label: "Ticket",
      fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
    });

    // Disabled script that would abort if executed — must be skipped
    await createHookScript(app, {
      appId: appRec.id,
      modelId: model.id,
      name: "disabled_abort",
      trigger: "before_create",
      enabled: false,
      sourceTs: `abort("SHOULD_NOT_RUN", "Disabled script ran");`,
    });

    // Create 21 enabled before_create scripts -> exceeds maxHooks = 20
    for (let i = 1; i <= 21; i += 1) {
      await createHookScript(app, {
        appId: appRec.id,
        modelId: model.id,
        name: `hook_${String(i).padStart(2, "0")}`,
        trigger: "before_create",
        sourceTs: `return null;`,
      });
    }

    const res = await app.inject({
      method: "POST",
      url: "/data/app28/ticket",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { title: "Budget test" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json<{ error: { code: string } }>().error.code).toBe("SCRIPT_HOOK_BUDGET_EXCEEDED");
  }, 30_000);
});
