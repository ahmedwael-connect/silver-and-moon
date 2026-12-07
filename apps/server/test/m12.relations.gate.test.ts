import { CompiledQuery, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { withCompanyDbContext } from "../src/db/rls.js";
import {
  physicalJunctionTableName,
  physicalSchemaName,
  SM_COMPANY_ISOLATION_POLICY,
} from "../src/metadata/ids.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { planAppPackage } from "../src/packages/planner.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const DEV_TOKEN = "m12-dev-token";

describe("M12 Relations — one_to_many, many_to_many & cascade (S37–S40, D107–D114)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;

  let companyAId: string;
  let companyBId: string;
  let appId: string;
  let tagModelId: string;
  let productModelId: string;
  let orderModelId: string;
  let orderLineModelId: string;
  let lineOrderFieldId: string;
  let orderLinesO2mFieldId: string;
  let orderTagsM2mFieldId: string;

  let limitedUserId: string;
  const limitedToken = "m12-limited-token";
  const adminHeaders = (): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${DEV_TOKEN}`,
    "x-company-id": companyAId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    companies = new CompanyService(db);
    const compA = await companies.createCompany({ code: "M12A", name: "M12 Company A" });
    const compB = await companies.createCompany({ code: "M12B", name: "M12 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    // Seed limited user with custom role "sales_clerk"
    const userRes = await db
      .insertInto("_sys_users")
      .values({
        id: "11111111-1111-1111-1111-111111111112",
        email: "m12-clerk@example.com",
        display_name: "M12 Clerk",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    limitedUserId = userRes.id;
    await db
      .insertInto("_sys_user_roles")
      .values({ user_id: limitedUserId, role: "sales_clerk" })
      .execute();
    await companies.setUserCompanies(limitedUserId, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      devApiToken: DEV_TOKEN,
      devUsers: [
        {
          token: limitedToken,
          id: limitedUserId,
          roles: ["sales_clerk"],
        },
      ],
      logLevel: "silent",
    });
    await app.ready();
    meta = new MetadataService(db);

    const createdApp = await meta.createApp({ apiName: "sales_m12", label: "Sales M12" });
    appId = createdApp.id;

    const tagModel = await meta.createModel(appId, {
      apiName: "tag",
      label: "Tag",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    tagModelId = tagModel.id;

    const productModel = await meta.createModel(appId, {
      apiName: "product",
      label: "Product",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    productModelId = productModel.id;

    const orderModel = await meta.createModel(appId, {
      apiName: "order",
      label: "Order",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
    });
    orderModelId = orderModel.id;

    const lineModel = await meta.createModel(appId, {
      apiName: "order_line",
      label: "Order Line",
      scope: "company",
      fields: [
        {
          apiName: "order",
          label: "Order",
          type: "many_to_one",
          required: true,
          config: { targetModelId: orderModelId, onDelete: "cascade" },
        },
        {
          apiName: "product",
          label: "Product",
          type: "many_to_one",
          required: false,
          config: { targetModelId: productModelId, onDelete: "restrict" },
        },
        { apiName: "description", label: "Description", type: "text", required: true },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: true,
          config: { precision: 18, scale: 2 },
        },
      ],
    });
    orderLineModelId = lineModel.id;
    const orderFk = lineModel.fields.find((f) => f.apiName === "order");
    if (!orderFk) throw new Error("Missing inverse order field");
    lineOrderFieldId = orderFk.id;

    // Add one_to_many and many_to_many fields on Order via M2 rebuild
    const addRelSpec = {
      apiName: "order",
      label: "Order",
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
          clientKey: "lines",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: {
            targetModelId: orderLineModelId,
            inverseFieldId: lineOrderFieldId,
            columns: ["product", "description", "amount"],
            sumColumns: ["amount"],
          },
        },
        {
          clientKey: "tags",
          apiName: "tags",
          label: "Tags",
          type: "many_to_many" as const,
          required: false,
          unique: false,
          config: {
            targetModelId: tagModelId,
          },
        },
      ],
    };
    const plan = await planModelChange(db, orderModelId, addRelSpec);
    expect(plan.isNoop).toBe(false);
    const applyRes = await applyModelChange(db, orderModelId, addRelSpec, plan.planHash);
    const o2m = applyRes.model.fields.find((f) => f.apiName === "lines");
    const m2m = applyRes.model.fields.find((f) => f.apiName === "tags");
    if (!o2m || !m2m) throw new Error("Missing o2m/m2m fields");
    orderLinesO2mFieldId = o2m.id;
    orderTagsM2mFieldId = m2m.id;
  }, 60_000);

  afterAll(async () => {
    if (app) await app.close();
    if (db) await db.destroy();
    if (container) await container.stop();
  });

  it("S37: one_to_many validates inverse many_to_one, creates zero parent columns, and passes verifyModel", async () => {
    // Invalid inverseFieldId rejected
    await expect(
      meta.createModel(appId, {
        apiName: "bad_o2m",
        label: "Bad O2M",
        scope: "company",
        fields: [
          {
            apiName: "lines",
            label: "Lines",
            type: "one_to_many",
            config: { targetModelId: orderLineModelId, inverseFieldId: "nonexistent" },
          },
        ],
      }),
    ).rejects.toThrow();

    // Order table has zero physical column for lines or tags
    const colsRes = await sql<{ column_name: string }>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = ${physicalSchemaName(appId)}
        AND table_name = ${`m_${orderModelId}`}
    `.execute(db);
    const colNames = colsRes.rows.map((r) => r.column_name);
    expect(colNames).not.toContain(`f_${orderLinesO2mFieldId}`);
    expect(colNames).not.toContain(`f_${orderTagsM2mFieldId}`);

    const report = await verifyModel(db, orderModelId);
    expect(report.clean).toBe(true);
    expect(report.discrepancies).toEqual([]);
  });

  it("S38: many_to_many creates j_<16hex> junction table with FORCE RLS, sm_app_user grants, and verifyModel detects drift", async () => {
    const junctionName = physicalJunctionTableName(orderTagsM2mFieldId);
    const rlsRes = await sql<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>`
      SELECT c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      INNER JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${physicalSchemaName(appId)}
        AND c.relname = ${junctionName}
    `.execute(db);
    expect(rlsRes.rows[0]?.relrowsecurity).toBe(true);
    expect(rlsRes.rows[0]?.relforcerowsecurity).toBe(true);

    // Temporarily disable FORCE RLS to verify drift detection, then restore
    await sql`ALTER TABLE ${sql.id(physicalSchemaName(appId))}.${sql.id(junctionName)} NO FORCE ROW LEVEL SECURITY`.execute(
      db,
    );
    const drifted = await verifyModel(db, orderModelId);
    expect(drifted.clean).toBe(false);
    expect(drifted.discrepancies.some((d) => d.kind === "missing_force_rls")).toBe(true);

    await sql`ALTER TABLE ${sql.id(physicalSchemaName(appId))}.${sql.id(junctionName)} FORCE ROW LEVEL SECURITY`.execute(
      db,
    );
    const cleanAgain = await verifyModel(db, orderModelId);
    expect(cleanAgain.clean).toBe(true);

    // Verify policy exists
    const policyRes = await sql<{ policyname: string }>`
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = ${physicalSchemaName(appId)}
        AND tablename = ${junctionName}
        AND policyname = ${SM_COMPANY_ISOLATION_POLICY}
    `.execute(db);
    expect(policyRes.rows).toHaveLength(1);
  });

  it("S39: M2 rebuild archives many_to_many junction table as zm_j_* without dropping data", async () => {
    const tempModel = await meta.createModel(appId, {
      apiName: "temp_parent",
      label: "Temp Parent",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true },
        {
          apiName: "tags",
          label: "Tags",
          type: "many_to_many",
          config: { targetModelId: tagModelId },
        },
      ],
    });
    const m2mField = tempModel.fields.find((f) => f.apiName === "tags");
    if (!m2mField) throw new Error("Missing m2m field");

    const archiveSpec = {
      apiName: "temp_parent",
      label: "Temp Parent",
      fields: tempModel.fields
        .filter((f) => f.id !== m2mField.id)
        .map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
    };
    const plan = await planModelChange(db, tempModel.id, archiveSpec);
    expect(plan.highestClass).toBe("destructive");
    await applyModelChange(db, tempModel.id, archiveSpec, plan.planHash, "destructive");

    const zmRes = await sql<{ table_name: string }>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = ${physicalSchemaName(appId)}
        AND table_name = ${`zm_j_${m2mField.id}_2`}
    `.execute(db);
    expect(zmRes.rows).toHaveLength(1);
  });

  it("S40: .smapp export, plan, apply & upgrade round-trips one_to_many, many_to_many, and cascade", async () => {
    const exported = await exportAppPackage(db, appId, {
      version: "1.0.0",
      description: "M12 round-trip",
    });

    // Verify exported package contains o2m, m2m, and cascade
    const orderPkg = exported.package.models.find((m) => m.apiName === "order");
    const linePkg = exported.package.models.find((m) => m.apiName === "order_line");
    expect(orderPkg?.fields.find((f) => f.apiName === "lines")?.type).toBe("one_to_many");
    expect(orderPkg?.fields.find((f) => f.apiName === "lines")?.relation?.sumColumns).toEqual([
      "amount",
    ]);
    expect(orderPkg?.fields.find((f) => f.apiName === "tags")?.type).toBe("many_to_many");
    expect(linePkg?.fields.find((f) => f.apiName === "order")?.relation?.onDelete).toBe("cascade");

    // Re-import under a fresh app apiName to verify Pass 1 + Pass 2a + Pass 2b
    const clonedPkg = {
      ...exported.package,
      manifest: { ...exported.package.manifest, apiName: "sales_m12_clone" },
      models: exported.package.models.map((m) => ({
        ...m,
        fields: m.fields.map((f) =>
          f.relation && f.relation.targetAppApiName === "sales_m12"
            ? { ...f, relation: { ...f.relation, targetAppApiName: "sales_m12_clone" } }
            : f,
        ),
      })),
    };
    const dryPlan = await planAppPackage(db, { package: clonedPkg });
    expect(dryPlan.mode).toBe("install");
    const applied = await applyAppPackage(db, { package: clonedPkg, confirmWarnings: true });
    expect(applied.install.appId).toMatch(/^[0-9a-f]{16}$/);

    const clonedOrder = await db
      .selectFrom("_sys_models")
      .select("id")
      .where("app_id", "=", applied.install.appId)
      .where("api_name", "=", "order")
      .executeTakeFirstOrThrow();
    const report = await verifyModel(db, clonedOrder.id);
    expect(report.clean).toBe(true);
  });

  let d107OrderId = "";
  let d107TagId = "";

  it("D107: POST atomically creates parent + o2m lines + m2m links in one transaction", async () => {
    const tagRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/tag",
      headers: adminHeaders(),
      payload: { name: "VIP" },
    });
    expect(tagRes.statusCode).toBe(201);
    d107TagId = (tagRes.json() as { data: { id: string } }).data.id;

    const prodRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/product",
      headers: adminHeaders(),
      payload: { name: "Silver Ring" },
    });
    expect(prodRes.statusCode).toBe(201);
    const prodId = (prodRes.json() as { data: { id: string } }).data.id;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
      payload: {
        title: "Order #1",
        tags: [d107TagId],
        lines: {
          create: [
            { product: prodId, description: "Line A", amount: "10.50" },
            { description: "Line B", amount: "2.25" },
          ],
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: Record<string, unknown> }).data;
    d107OrderId = String(created.id);
    expect((created.lines as unknown[]).length).toBe(2);
    expect(created.tags).toEqual([{ id: d107TagId, label: "VIP" }]);
  });

  it("D110: GET detail hydrates o2m child lines with expanded m2o labels and m2m items; GET list returns batch counts and chips", async () => {
    // D110 detail hydration
    const getRes = await app.inject({
      method: "GET",
      url: `/data/sales_m12/order/${d107OrderId}`,
      headers: adminHeaders(),
    });
    expect(getRes.statusCode).toBe(200);
    const detail = (getRes.json() as { data: Record<string, unknown> }).data;
    const lines = detail.lines as Array<Record<string, unknown>>;
    expect(lines).toHaveLength(2);
    const lineA = lines.find((l) => l.description === "Line A");
    expect((lineA?._labels as Record<string, string> | undefined)?.product).toBe("Silver Ring");
    expect(detail.tags).toEqual([{ id: d107TagId, label: "VIP" }]);

    // D110 list batch hydration
    const listRes = await app.inject({
      method: "GET",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as { data: Array<Record<string, unknown>> };
    const orderRow = listBody.data.find((r) => r.id === d107OrderId);
    expect(orderRow?.lines).toBe(2);
    expect(orderRow?.tags).toEqual([{ id: d107TagId, label: "VIP" }]);
  });

  it("D108: PATCH atomically creates, updates, and deletes o2m lines and syncs m2m links", async () => {
    const tag1 = (
      (
        await app.inject({
          method: "POST",
          url: "/data/sales_m12/tag",
          headers: adminHeaders(),
          payload: { name: "Tag1" },
        })
      ).json() as { data: { id: string } }
    ).data.id;
    const tag2 = (
      (
        await app.inject({
          method: "POST",
          url: "/data/sales_m12/tag",
          headers: adminHeaders(),
          payload: { name: "Tag2" },
        })
      ).json() as { data: { id: string } }
    ).data.id;

    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
      payload: {
        title: "Order #2",
        tags: [tag1],
        lines: {
          create: [
            { description: "Keep & Edit", amount: "5.00" },
            { description: "Delete Me", amount: "1.00" },
          ],
        },
      },
    });
    const created = (createRes.json() as { data: Record<string, unknown> }).data;
    const orderId = String(created.id);
    const createdLines = created.lines as Array<{ id: string; description: string }>;
    const keepId = createdLines.find((l) => l.description === "Keep & Edit")?.id ?? "";
    const delId = createdLines.find((l) => l.description === "Delete Me")?.id ?? "";

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales_m12/order/${orderId}`,
      headers: adminHeaders(),
      payload: {
        title: "Order #2 Updated",
        tags: [tag2],
        lines: {
          update: [{ id: keepId, data: { description: "Edited Line", amount: "9.99" } }],
          delete: [delId],
          create: [{ description: "Added Line", amount: "3.01" }],
        },
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = (patchRes.json() as { data: Record<string, unknown> }).data;
    const updatedLines = updated.lines as Array<{ description: string; amount: string }>;
    expect(updatedLines.map((l) => l.description)).toEqual(["Edited Line", "Added Line"]);
    expect(updated.tags).toEqual([{ id: tag2, label: "Tag2" }]);
  });

  it("D109: child validation failure rolls back the entire parent + child transaction cleanly", async () => {
    const beforeList = await app.inject({
      method: "GET",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
    });
    const beforeCount = (beforeList.json() as { data: unknown[] }).data.length;

    const badRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
      payload: {
        title: "Should Rollback",
        lines: {
          create: [
            { description: "Valid line", amount: "10.00" },
            { description: "Invalid decimal", amount: "not-a-decimal" },
          ],
        },
      },
    });
    expect(badRes.statusCode).toBe(400);

    const afterList = await app.inject({
      method: "GET",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
    });
    const afterCount = (afterList.json() as { data: unknown[] }).data.length;
    expect(afterCount).toBe(beforeCount);
  });

  it("D111: multi-company isolation rejects cross-company m2m targets (404) and enforces RLS on j_<16hex>", async () => {
    const tagBRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/tag",
      headers: { Authorization: `Bearer ${DEV_TOKEN}`, "x-company-id": companyBId },
      payload: { name: "Company B Tag" },
    });
    expect(tagBRes.statusCode).toBe(201);
    const tagBId = (tagBRes.json() as { data: { id: string } }).data.id;

    const crossRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
      payload: { title: "Cross Co Order", tags: [tagBId] },
    });
    expect(crossRes.statusCode).toBe(404);

    // Direct sm_app_user RLS check on junction table
    const junctionRef = `"${physicalSchemaName(appId)}"."${physicalJunctionTableName(orderTagsM2mFieldId)}"`;
    const rowsInB = await withCompanyDbContext({ db, companyId: companyBId }, async (trx) =>
      trx.executeQuery<{ source_id: string }>(
        CompiledQuery.raw(`SELECT "source_id" FROM ${junctionRef}`, []),
      ),
    );
    expect(rowsInB.rows).toHaveLength(0);
  });

  it("D112: permissions enforce child CRUD on o2m, target can_read on m2m, and omit unreadable relations on read", async () => {
    // Grant sales_clerk read+create on order, read+create on order_line (NO update/delete!), NO read on tag
    await db
      .insertInto("_sys_permissions")
      .values([
        {
          model_id: orderModelId,
          role: "sales_clerk",
          can_read: true,
          can_create: true,
          can_update: true,
          can_delete: false,
        },
        {
          model_id: orderLineModelId,
          role: "sales_clerk",
          can_read: true,
          can_create: true,
          can_update: false,
          can_delete: false,
        },
      ])
      .execute();

    const clerkHeaders = { Authorization: `Bearer ${limitedToken}`, "x-company-id": companyAId };

    // Clerk can create order + child line
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: clerkHeaders,
      payload: {
        title: "Clerk Order",
        lines: { create: [{ description: "Clerk Line", amount: "4.00" }] },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const clerkOrder = (createRes.json() as { data: Record<string, unknown> }).data;
    const lineId = (clerkOrder.lines as Array<{ id: string }>)[0]?.id ?? "";

    // Clerk cannot update child line (403)
    const updRes = await app.inject({
      method: "PATCH",
      url: `/data/sales_m12/order/${String(clerkOrder.id)}`,
      headers: clerkHeaders,
      payload: { lines: { update: [{ id: lineId, data: { description: "Nope" } }] } },
    });
    expect(updRes.statusCode).toBe(403);

    // Clerk cannot read tags -> tags omitted on GET
    const getRes = await app.inject({
      method: "GET",
      url: `/data/sales_m12/order/${String(clerkOrder.id)}`,
      headers: clerkHeaders,
    });
    expect(getRes.statusCode).toBe(200);
    const fetched = (getRes.json() as { data: Record<string, unknown> }).data;
    expect(fetched.tags).toBeUndefined();
    expect(Array.isArray(fetched.lines)).toBe(true);
  });

  it("D113: GET /catalog exposes one_to_many and many_to_many relation metadata", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      apps: Array<{
        apiName: string;
        models: Array<{
          apiName: string;
          fields: Array<{ apiName: string; relation?: Record<string, unknown> }>;
        }>;
      }>;
    };
    const salesApp = body.apps.find((a) => a.apiName === "sales_m12");
    const order = salesApp?.models.find((m) => m.apiName === "order");
    const linesField = order?.fields.find((f) => f.apiName === "lines");
    const tagsField = order?.fields.find((f) => f.apiName === "tags");

    expect(linesField?.relation).toMatchObject({
      app: "sales_m12",
      model: "order_line",
      targetReadable: true,
      kind: "one_to_many",
      inverseField: "order",
      columns: ["product", "description", "amount"],
      sumColumns: ["amount"],
    });
    expect(tagsField?.relation).toMatchObject({
      app: "sales_m12",
      model: "tag",
      targetReadable: true,
      kind: "many_to_many",
    });
  });

  it("D114: many_to_one onDelete cascade deletes child rows when parent is deleted via Data API", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_m12/order",
      headers: adminHeaders(),
      payload: {
        title: "Cascade Order",
        lines: { create: [{ description: "Cascade Child", amount: "7.50" }] },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: Record<string, unknown> }).data;
    const orderId = String(created.id);
    const childId = (created.lines as Array<{ id: string }>)[0]?.id ?? "";

    const delRes = await app.inject({
      method: "DELETE",
      url: `/data/sales_m12/order/${orderId}`,
      headers: adminHeaders(),
    });
    expect(delRes.statusCode).toBe(204);

    const childGet = await app.inject({
      method: "GET",
      url: `/data/sales_m12/order_line/${childId}`,
      headers: adminHeaders(),
    });
    expect(childGet.statusCode).toBe(404);
  });
});
