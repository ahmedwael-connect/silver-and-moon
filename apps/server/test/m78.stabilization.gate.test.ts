import { AggregateQueryInputSchema, AggregateResultSchema, SmappPackageSchema } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { compileCustomViewTs } from "../src/custom-views/compiler.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";

interface RecordEnvelope {
  data: Record<string, unknown> & { id: string };
}

describe("M78 Live-Audit Stabilization Sweep — Server Gate (D397–D399)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;

  const authHeaders = (extra?: Record<string, string>): Record<string, string> => ({
    cookie: adminCookie,
    origin: APP_ORIGIN,
    "x-company-id": companyId,
    ...(extra ?? {}),
  });

  async function installStarterApp(apiName: string, userId: string): Promise<void> {
    const rawPkg = await getStarterAppPackage(apiName);
    expect(rawPkg, `Starter app ${apiName} package must exist`).not.toBeNull();
    const pkg = SmappPackageSchema.parse(rawPkg);
    await applyAppPackage(db, { package: pkg, applyPermissions: true }, { actorId: userId });
  }

  async function createRecord(
    appApiName: string,
    modelApiName: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown> & { id: string }> {
    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: authHeaders(),
      payload,
    });
    expect(res.statusCode, `POST /data/${appApiName}/${modelApiName}: ${res.body}`).toBe(201);
    return (res.json() as RecordEnvelope).data;
  }

  async function getRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
  ): Promise<Record<string, unknown> & { id: string }> {
    const res = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${id}`,
      headers: authHeaders(),
    });
    expect(res.statusCode, `GET /data/${appApiName}/${modelApiName}/${id}: ${res.body}`).toBe(200);
    return (res.json() as RecordEnvelope).data;
  }

  async function updateRecord(
    appApiName: string,
    modelApiName: string,
    id: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown> & { id: string }> {
    const res = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${id}`,
      headers: authHeaders(),
      payload,
    });
    expect(res.statusCode, `PATCH /data/${appApiName}/${modelApiName}/${id}: ${res.body}`).toBe(
      200,
    );
    return (res.json() as RecordEnvelope).data;
  }

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m78@example.com",
      displayName: "Admin M78",
      password: "Password123!",
      roles: ["admin"],
    });

    app = await buildApp({
      db,
      appOrigin: APP_ORIGIN,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });
    await app.ready();

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin-m78@example.com", password: "Password123!" },
    });
    expect(adminLogin.statusCode).toBe(200);
    const setCookie = adminLogin.headers["set-cookie"];
    const firstCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(firstCookie).toBeTruthy();
    adminCookie = String(firstCookie).split(";")[0] ?? "";

    const companyRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: { name: "M78 Test Co", code: "M78CO" },
    });
    expect(companyRes.statusCode).toBe(201);
    const compBody = companyRes.json() as { id?: string; data?: { id: string } };
    companyId = compBody.data?.id ?? compBody.id ?? "";
    expect(companyId).toBeTruthy();

    const membershipRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${admin.id}/companies`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        companyIds: [companyId],
        defaultCompanyId: companyId,
      },
    });
    expect(membershipRes.statusCode, membershipRes.body).toBe(200);

    // Install starter apps in dependency order
    await installStarterApp("contacts", admin.id);
    await installStarterApp("products", admin.id);
    await installStarterApp("sales", admin.id);
    await installStarterApp("accounting", admin.id);
    await installStarterApp("inventory", admin.id);
    await installStarterApp("purchase", admin.id);
    await installStarterApp("manufacturing", admin.id);
    await installStarterApp("pos", admin.id);
    await installStarterApp("crm", admin.id);
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await dbHandle.stop();
  });

  it("D397: Shop Floor compiles with sm.ui destructuring, POS Session Summary aggregate queries return HTTP 200, and Contacts/menu metadata are corrected", async () => {
    // 1. Shop Floor custom view destructures mount from sm.ui and compiles cleanly
    const mfgPkg = SmappPackageSchema.parse(await getStarterAppPackage("manufacturing"));
    const shopFloorView = mfgPkg.customViews.find((v) => v.apiName === "shop_floor");
    expect(shopFloorView).toBeDefined();
    const shopFloorSource = shopFloorView?.sourceTs ?? "";
    expect(shopFloorSource).toMatch(/const\s*\{[^}]*\bmount\b[^}]*\}\s*=\s*sm\.ui;/);
    const compiledShopFloor = await compileCustomViewTs(shopFloorSource);
    expect(compiledShopFloor).toContain("mount(ShopFloorApp, root)");

    // 2. POS Session Summary aggregate queries match AggregateQueryInputSchema and return HTTP 200
    const posPkg = SmappPackageSchema.parse(await getStarterAppPackage("pos"));
    const sessionSummary = posPkg.customViews.find((v) => v.apiName === "session_summary");
    expect(sessionSummary).toBeDefined();
    const summarySource = sessionSummary?.sourceTs ?? "";
    expect(summarySource).toContain("unwrapRecord");
    expect(summarySource).toContain('groupBy: [{ field: "payment_type" }]');
    expect(summarySource).toContain('groupBy: [{ field: "payment_method" }]');
    const compiledSummary = await compileCustomViewTs(summarySource);
    expect(compiledSummary).toContain("amount_sum");

    const session = await createRecord("pos", "pos_session", {
      name: "POS/2026/001",
      cashier_name: "Ahmed",
      status: "opening",
      opening_cash: "5000.00",
    });

    const payQuery = AggregateQueryInputSchema.parse({
      filter: { field: "session_id", op: "eq", value: session.id },
      groupBy: [{ field: "payment_type" }],
      metrics: [
        { fn: "sum", field: "amount", alias: "amount_sum" },
        { fn: "count", alias: "payment_count" },
      ],
    });
    const payRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_payment/aggregate",
      headers: authHeaders(),
      payload: payQuery,
    });
    expect(payRes.statusCode, payRes.body).toBe(200);
    expect(AggregateResultSchema.safeParse(payRes.json()).success).toBe(true);

    const orderQuery = AggregateQueryInputSchema.parse({
      filter: {
        and: [
          { field: "session_id", op: "eq", value: session.id },
          { field: "status", op: "eq", value: "paid" },
        ],
      },
      groupBy: [{ field: "payment_method" }],
      metrics: [
        { fn: "sum", field: "total", alias: "total_sum" },
        { fn: "count", alias: "order_count" },
      ],
    });
    const orderRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_order/aggregate",
      headers: authHeaders(),
      payload: orderQuery,
    });
    expect(orderRes.statusCode, orderRes.body).toBe(200);
    expect(AggregateResultSchema.safeParse(orderRes.json()).success).toBe(true);

    // 3. Contacts description & primary operational model ordering
    const contactsPkg = SmappPackageSchema.parse(await getStarterAppPackage("contacts"));
    expect(contactsPkg.manifest.description).toContain("Official Contacts starter app");
    expect(contactsPkg.manifest.description).not.toContain("Official CRM starter app");

    const crmPkg = SmappPackageSchema.parse(await getStarterAppPackage("crm"));
    expect(crmPkg.models[0]?.apiName).toBe("crm_lead");

    const acctPkg = SmappPackageSchema.parse(await getStarterAppPackage("accounting"));
    expect(acctPkg.models[0]?.apiName).toBe("invoice");

    const invPkg = SmappPackageSchema.parse(await getStarterAppPackage("inventory"));
    expect(invPkg.models[0]?.apiName).toBe("stock_picking");
  });

  it("D398: PO, SO, MO, and Product Variant recalculate header totals / unit_cost / effective_price on create & update", async () => {
    // 1. Product Variant effective_price = parent.list_price + price_extra
    const uomCategory = await createRecord("products", "uom_category", {
      name: "Units",
    });
    const uom = await createRecord("products", "uom", {
      name: "Each",
      category_id: uomCategory.id,
      uom_type: "reference",
      ratio: "1.000000",
      rounding: "0.0100",
    });
    const productCategory = await createRecord("products", "product_category", {
      name: "Furniture",
      costing_method: "avco",
      valuation_mode: "manual",
    });
    const product = await createRecord("products", "product", {
      name: "Oak Desk",
      default_code: "DESK-OAK-1",
      category_id: productCategory.id,
      uom_id: uom.id,
      list_price: "1000.00",
      standard_cost: "600.00",
    });

    const variant = await createRecord("products", "product_variant", {
      product_id: product.id,
      sku: "DESK-OAK-XL",
      variant_name: "Oak Desk XL",
      price_extra: "250.50",
    });
    expect(String(variant.effective_price)).toBe("1250.50");

    const updatedVariant = await updateRecord("products", "product_variant", variant.id, {
      price_extra: "300.25",
    });
    expect(String(updatedVariant.effective_price)).toBe("1300.25");

    // 2. Purchase Order reactive header recalculation with tax lookup
    const vendor = await createRecord("contacts", "partner", {
      name: "Cairo Wood Supply",
      is_vendor: true,
    });
    const vatTax = await createRecord("accounting", "tax", {
      name: "VAT 14% Purchase",
      tax_type: "purchase",
      amount_type: "percent",
      amount: "14.0000",
      price_include: false,
    });

    const po = await createRecord("purchase", "purchase_order", {
      vendor_id: vendor.id,
      order_date: "2026-12-27",
    });

    const poLine = await createRecord("purchase", "purchase_order_line", {
      order_id: po.id,
      product_id: product.id,
      description: "Oak Plank",
      qty_ordered: "2.0000",
      unit_price: "500.0000",
      discount_pct: "10.00",
      tax_id: vatTax.id,
    });
    // 2 * 500 * 0.90 = 900.00; tax 14% = 126.00; total = 1026.00
    expect(String(poLine.subtotal)).toBe("900.00");
    expect(String(poLine.tax_amount)).toBe("126.00");
    expect(String(poLine.line_total)).toBe("1026.00");

    const poAfterCreate = await getRecord("purchase", "purchase_order", po.id);
    expect(String(poAfterCreate.amount_untaxed)).toBe("900.00");
    expect(String(poAfterCreate.amount_tax)).toBe("126.00");
    expect(String(poAfterCreate.amount_total)).toBe("1026.00");

    await updateRecord("purchase", "purchase_order_line", poLine.id, {
      qty_ordered: "4.0000",
    });
    // 4 * 500 * 0.90 = 1800.00; tax 14% = 252.00; total = 2052.00
    const poAfterUpdate = await getRecord("purchase", "purchase_order", po.id);
    expect(String(poAfterUpdate.amount_untaxed)).toBe("1800.00");
    expect(String(poAfterUpdate.amount_tax)).toBe("252.00");
    expect(String(poAfterUpdate.amount_total)).toBe("2052.00");

    // 3. Sales Order reactive header recalculation on line create/update
    const customer = await createRecord("contacts", "contact", {
      full_name: "Nile Interiors",
      email: "nile-interiors-m78@example.com",
    });
    const so = await createRecord("sales", "sales_order", {
      title: "Oak Desk Order",
      customer_id: customer.id,
      status: "draft",
      order_date: "2026-12-27",
      quantity: 1,
      unit_price: "0.00",
      tax_rate: "14.00",
    });

    const soLine = await createRecord("sales", "sales_order_line", {
      order_id: so.id,
      description: "Oak Desk",
      quantity: 2,
      unit_price: "1000.00",
      discount_pct: "0.00",
    });
    expect(String(soLine.line_total)).toBe("2000.00");

    const soAfterCreate = await getRecord("sales", "sales_order", so.id);
    expect(String(soAfterCreate.subtotal)).toBe("2000.00");
    expect(String(soAfterCreate.tax_amount)).toBe("280.00");
    expect(String(soAfterCreate.total)).toBe("2280.00");

    await updateRecord("sales", "sales_order_line", soLine.id, {
      quantity: 3,
    });
    const soAfterUpdate = await getRecord("sales", "sales_order", so.id);
    expect(String(soAfterUpdate.subtotal)).toBe("3000.00");
    expect(String(soAfterUpdate.tax_amount)).toBe("420.00");
    expect(String(soAfterUpdate.total)).toBe("3420.00");

    // 4. Manufacturing Order unit_cost recalculation on update
    const mo = await createRecord("manufacturing", "mrp_production", {
      product_id: product.id,
      qty_producing: "4.0000",
      total_component_cost: "1000.00",
      total_operation_cost: "200.00",
    });
    expect(String(mo.unit_cost)).toBe("300.0000");

    const moUpdated = await updateRecord("manufacturing", "mrp_production", mo.id, {
      total_component_cost: "1400.00",
      total_operation_cost: "200.00",
    });
    expect(String(moUpdated.unit_cost)).toBe("400.0000");
  });

  it("D399: POST /data/:app/:model/aggregate resolves display labels for many_to_one groupBy fields alongside raw UUID values", async () => {
    const vendor = await createRecord("contacts", "partner", {
      name: "Delta Hardware Ltd",
      city: "Cairo",
      is_vendor: true,
    });
    await createRecord("purchase", "purchase_order", {
      vendor_id: vendor.id,
      order_date: "2026-12-27",
    });

    const aggRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order/aggregate",
      headers: authHeaders(),
      payload: {
        groupBy: [{ field: "vendor_id" }],
        metrics: [{ fn: "count", alias: "order_count" }],
      },
    });
    expect(aggRes.statusCode, aggRes.body).toBe(200);
    const parsed = AggregateResultSchema.parse(aggRes.json());
    const vendorRow = parsed.rows.find((r) => r.vendor_id === vendor.id);
    expect(vendorRow).toBeDefined();
    expect(Number(vendorRow?.order_count)).toBeGreaterThanOrEqual(1);
    expect(parsed.groupLabels?.vendor_id?.[vendor.id]).toBe("Delta Hardware Ltd (Cairo)");

    // Negative ACL check: a non-admin user with read on purchase_order but NO read on contacts.partner
    // must NOT receive partner display labels in groupLabels.
    const poModelRow = await db
      .selectFrom("_sys_models")
      .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
      .select("_sys_models.id")
      .where("_sys_apps.api_name", "=", "purchase")
      .where("_sys_models.api_name", "=", "purchase_order")
      .executeTakeFirstOrThrow();

    const partnerModelRow = await db
      .selectFrom("_sys_models")
      .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
      .select("_sys_models.id")
      .where("_sys_apps.api_name", "=", "contacts")
      .where("_sys_models.api_name", "=", "partner")
      .executeTakeFirstOrThrow();

    const limitedUserService = new UserService(db, 1024);
    const limitedUser = await limitedUserService.createUser({
      email: "po-reader-m78@example.com",
      displayName: "PO Reader",
      password: "Password123!",
      roles: ["po_reader_only"],
    });

    const limitedMembership = await app.inject({
      method: "PUT",
      url: `/admin/users/${limitedUser.id}/companies`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        companyIds: [companyId],
        defaultCompanyId: companyId,
      },
    });
    expect(limitedMembership.statusCode, limitedMembership.body).toBe(200);

    const grantPoRead = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        role: "po_reader_only",
        modelId: poModelRow.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(grantPoRead.statusCode, grantPoRead.body).toBe(200);

    const denyPartnerRead = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        role: "po_reader_only",
        modelId: partnerModelRow.id,
        canRead: false,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(denyPartnerRead.statusCode, denyPartnerRead.body).toBe(200);

    const limitedLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "po-reader-m78@example.com", password: "Password123!" },
    });
    expect(limitedLogin.statusCode).toBe(200);
    const limitedSetCookie = limitedLogin.headers["set-cookie"];
    const limitedFirstCookie = Array.isArray(limitedSetCookie)
      ? limitedSetCookie[0]
      : limitedSetCookie;
    const limitedCookie = String(limitedFirstCookie).split(";")[0] ?? "";

    const limitedAggRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order/aggregate",
      headers: {
        cookie: limitedCookie,
        origin: APP_ORIGIN,
        "x-company-id": companyId,
      },
      payload: {
        groupBy: [{ field: "vendor_id" }],
        metrics: [{ fn: "count", alias: "order_count" }],
      },
    });
    expect(limitedAggRes.statusCode, limitedAggRes.body).toBe(200);
    const limitedParsed = AggregateResultSchema.parse(limitedAggRes.json());
    expect(limitedParsed.rows.some((r) => r.vendor_id === vendor.id)).toBe(true);
    expect(limitedParsed.groupLabels?.vendor_id?.[vendor.id]).toBeUndefined();
    expect(JSON.stringify(limitedParsed.groupLabels ?? {})).not.toContain("Delta Hardware Ltd");
  });
});
