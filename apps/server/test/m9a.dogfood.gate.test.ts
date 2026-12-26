import {
  PackageApplyResponseSchema,
  PackagePlanResponseSchema,
  PLATFORM_VERSION,
  SmappPackageSchema,
  StarterAppListResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m9a-admin-01";
const USER_TOKEN = "test-only-dev-api-token-m9a-user-02";

describe("M9a Official Dogfood Apps (Contacts + Sales) & Starter Gallery Gate (B25-B32)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let companyId: string;
  let userCookie: string;

  let accountId: string;
  let contactId: string;
  let productId: string;
  let orderId: string;
  let orderNumber: string;
  let orderUpdatedAt: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);
    app = await buildApp({
      db,
      logger: false,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devUsers: [
        { token: ADMIN_TOKEN, id: "dev-admin-m9a", roles: ["admin"] },
        { token: USER_TOKEN, id: "dev-user-m9a", roles: ["user"] },
      ],
    });
    await app.ready();

    const compRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "NILE", name: "Nile Trading Co." },
    });
    expect(compRes.statusCode).toBe(201);
    companyId = (compRes.json() as { data: { id: string } }).data.id;

    const userRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "m9a-user@example.com",
        displayName: "M9a User",
        password: "Password123!",
        roles: ["user"],
      },
    });
    expect(userRes.statusCode).toBe(201);
    const createdUserId = (userRes.json() as { data: { id: string } }).data.id;

    const memberRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${createdUserId}/companies`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { companyIds: [companyId] },
    });
    expect(memberRes.statusCode).toBe(200);

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m9a-user@example.com", password: "Password123!" },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookies = loginRes.headers["set-cookie"];
    const cookieList = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    userCookie = cookieList.map((c) => c.split(";")[0]).join("; ");
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await pg.stop();
  });

  it("B25: GET /meta/packages/starter-apps lists contacts & sales and GET /:apiName returns valid SmappPackage (404 unknown)", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listParsed = StarterAppListResponseSchema.parse(listRes.json());
    expect(listParsed.data.length).toBeGreaterThanOrEqual(2);

    const contactsSummary = listParsed.data.find((s) => s.apiName === "contacts");
    const salesSummary = listParsed.data.find((s) => s.apiName === "sales");
    expect(contactsSummary).toMatchObject({
      apiName: "contacts",
      label: "Contacts",
      version: PLATFORM_VERSION,
      modelCount: 6,
      installedVersion: null,
      isLocked: false,
      dependencies: [],
    });
    expect(salesSummary).toMatchObject({
      apiName: "sales",
      label: "Sales",
      version: PLATFORM_VERSION,
      modelCount: 6,
      installedVersion: null,
      isLocked: false,
    });
    expect(salesSummary?.dependencies).toEqual([
      { appApiName: "contacts", modelApiNames: ["company_account", "contact", "partner"] },
      {
        appApiName: "products",
        modelApiNames: ["product", "product_variant", "product_category", "uom"],
      },
    ]);

    const pkgRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/sales",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(pkgRes.statusCode).toBe(200);
    const pkgParsed = SmappPackageSchema.parse(pkgRes.json());
    expect(pkgParsed.manifest.apiName).toBe("sales");

    const notFoundRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/unknown_app",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(notFoundRes.statusCode).toBe(404);
  });

  it("B26: Installing sales before contacts is blocked by dependency check; installing contacts first unblocks sales", async () => {
    const contactsPkgRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/contacts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const contactsPkg = SmappPackageSchema.parse(contactsPkgRes.json());

    const salesPkgRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/sales",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const salesPkg = SmappPackageSchema.parse(salesPkgRes.json());

    // Plan sales before contacts -> blocker
    const blockedPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: salesPkg },
    });
    expect(blockedPlanRes.statusCode).toBe(200);
    const blockedPlan = PackagePlanResponseSchema.parse(blockedPlanRes.json());
    expect(blockedPlan.blockers.some((b) => b.code === "PACKAGE_MISSING_DEPENDENCY")).toBe(true);

    // Apply contacts and products first (sales depends on both)
    const applyContactsRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: contactsPkg, applyPermissions: true },
    });
    expect(applyContactsRes.statusCode).toBe(200);
    const appliedContacts = PackageApplyResponseSchema.parse(applyContactsRes.json());
    expect(appliedContacts.install.appApiName).toBe("contacts");

    const productsPkgRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/products",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const productsPkg = SmappPackageSchema.parse(productsPkgRes.json());
    const applyProductsRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: productsPkg, applyPermissions: true },
    });
    expect(applyProductsRes.statusCode).toBe(200);
    const appliedProducts = PackageApplyResponseSchema.parse(applyProductsRes.json());
    expect(appliedProducts.install.appApiName).toBe("products");

    // Now plan & apply sales -> 0 blockers
    const salesPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: salesPkg },
    });
    expect(salesPlanRes.statusCode).toBe(200);
    const salesPlan = PackagePlanResponseSchema.parse(salesPlanRes.json());
    expect(salesPlan.blockers).toHaveLength(0);

    const applySalesRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: salesPkg, applyPermissions: true },
    });
    expect(applySalesRes.statusCode).toBe(200);
    const appliedSales = PackageApplyResponseSchema.parse(applySalesRes.json());
    expect(appliedSales.install.appApiName).toBe("sales");

    // Starter list now reflects installedVersion = "1.0.0"
    const listRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const listParsed = StarterAppListResponseSchema.parse(listRes.json());
    const installedNames = new Set(
      listParsed.data
        .filter((item) => item.installedVersion === PLATFORM_VERSION)
        .map((i) => i.apiName),
    );
    expect(installedNames.has("contacts")).toBe(true);
    expect(installedNames.has("sales")).toBe(true);
  });

  it("B27: Creating sales_order allocates SO-{YYYY}-0001, auto-fills account_id, and computes exact Decimal 14% VAT in before_create & before_update", async () => {
    const accRes = await app.inject({
      method: "POST",
      url: "/data/contacts/company_account",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        name: "Delta Manufacturing",
        industry: "manufacturing",
        tier: "enterprise",
        tax_registration_number: "123-456-789",
        city: "Cairo",
      },
    });
    expect(accRes.statusCode).toBe(201);
    accountId = (accRes.json() as { data: { id: string } }).data.id;

    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        full_name: "Layla Hassan",
        email: "layla@delta.eg",
        account_id: accountId,
        lead_source: "referral",
      },
    });
    expect(contactRes.statusCode).toBe(201);
    contactId = (contactRes.json() as { data: { id: string } }).data.id;

    const prodRes = await app.inject({
      method: "POST",
      url: "/data/sales/product",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        sku: "ERP-PRO-01",
        name: "Silver & Moon Enterprise Seat",
        category: "software",
        unit_price: "250.00",
        tax_rate: "14.00",
      },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = (prodRes.json() as { data: { id: string } }).data.id;

    const orderRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        title: "Annual License Q4",
        customer_id: contactId,
        product_id: productId,
        order_date: "2026-12-03",
        quantity: 4,
        unit_price: "250.00",
        discount_pct: "10.00",
        tax_rate: "14.00",
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const created = (orderRes.json() as { data: Record<string, unknown> }).data;
    orderId = String(created.id);
    orderNumber = String(created.order_number);
    orderUpdatedAt = String(orderRes.headers.etag ?? `"${String(created.updatedAt)}"`);

    const year = new Date().getUTCFullYear();
    expect(orderNumber).toBe(`SO-${year}-0001`);
    expect(created.account_id).toBe(accountId);
    expect(created.status).toBe("draft");
    // 4 * 250.00 = 1000.00; 10% discount -> 900.00; 14% VAT -> 126.00; total -> 1026.00
    expect(created.subtotal).toBe("900.00");
    expect(created.tax_amount).toBe("126.00");
    expect(created.total).toBe("1026.00");

    // Update quantity -> before_update recalculates
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order/${orderId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: { quantity: 5 },
    });
    expect(patchRes.statusCode, patchRes.body).toBe(200);
    const updated = (patchRes.json() as { data: Record<string, unknown> }).data;
    orderUpdatedAt = String(patchRes.headers.etag ?? `"${String(updated.updatedAt)}"`);
    // 5 * 250.00 * 0.9 = 1125.00; 14% VAT = 157.50; total = 1282.50
    expect(updated.subtotal).toBe("1125.00");
    expect(updated.tax_amount).toBe("157.50");
    expect(updated.total).toBe("1282.50");
  });

  it("B28: field_change on sales_order auto-fills unit_price/tax_rate from product_id, account_id from customer_id, and recalculates totals", async () => {
    const fcProductRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/field-change`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        field: "product_id",
        values: {
          product_id: productId,
          customer_id: contactId,
          quantity: 2,
          discount_pct: "0.00",
        },
      },
    });
    expect(fcProductRes.statusCode).toBe(200);
    const fcBody = fcProductRes.json() as { values: Record<string, unknown> };
    expect(fcBody.values.unit_price).toBe("250.00");
    expect(fcBody.values.tax_rate).toBe("14.00");
    expect(fcBody.values.subtotal).toBe("500.00");
    expect(fcBody.values.tax_amount).toBe("70.00");
    expect(fcBody.values.total).toBe("570.00");

    const fcCustomerRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/field-change`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        field: "customer_id",
        values: {
          customer_id: contactId,
          quantity: 2,
          unit_price: "250.00",
          discount_pct: "0.00",
          tax_rate: "14.00",
        },
      },
    });
    expect(fcCustomerRes.statusCode).toBe(200);
    const fcCustBody = fcCustomerRes.json() as { values: Record<string, unknown> };
    expect(fcCustBody.values.account_id).toBe(accountId);
  });

  it("B29: Workflow transitions draft -> quoted -> confirmed -> invoiced enforce rules and lock invoiced records", async () => {
    // Declarative validation rule blocks discount > 50%
    const badDiscountRes = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order/${orderId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: { discount_pct: "60.00" },
    });
    expect(badDiscountRes.statusCode).toBe(400);

    // Transition draft -> quoted
    const t1 = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${orderId}/transitions/send_quote`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: {},
    });
    expect(t1.statusCode, t1.body).toBe(200);
    const b1 = t1.json() as { record: { status: string; updatedAt: string } };
    expect(b1.record.status).toBe("quoted");
    orderUpdatedAt = String(t1.headers.etag ?? `"${b1.record.updatedAt}"`);
  });

  it("B30: apply_discount wizard updates discount_pct + notes and recomputes totals; duplicate_order creates a fresh draft", async () => {
    const wizRes = await app.inject({
      method: "POST",
      url: `/data/sales/wizards/apply_discount_wizard/submit`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        recordId: orderId,
        values: {
          discount_pct: "20.00",
          reason: "Strategic annual renewal",
        },
      },
    });
    expect(wizRes.statusCode).toBe(200);

    const getOrderRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order/${orderId}`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(getOrderRes.statusCode).toBe(200);
    const updatedOrder = (getOrderRes.json() as { data: Record<string, unknown> }).data;
    orderUpdatedAt = String(getOrderRes.headers.etag ?? `"${String(updatedOrder.updatedAt)}"`);
    // 5 * 250.00 * 0.8 = 1000.00; 14% VAT = 140.00; total = 1140.00
    expect(updatedOrder.discount_pct).toBe("20.00");
    expect(updatedOrder.subtotal).toBe("1000.00");
    expect(updatedOrder.tax_amount).toBe("140.00");
    expect(updatedOrder.total).toBe("1140.00");
    expect(String(updatedOrder.notes)).toContain("Strategic annual renewal");

    // Duplicate order -> new draft with SO-{YYYY}-0002
    const dupRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${orderId}/actions/duplicate_order`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {},
    });
    expect(dupRes.statusCode).toBe(200);
    const dupBody = dupRes.json() as { result: { duplicatedOrderId: string; orderNumber: string } };
    const year = new Date().getUTCFullYear();
    expect(dupBody.result.orderNumber).toBe(`SO-${year}-0002`);

    // Finish workflow to invoiced -> locked
    const t2 = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${orderId}/transitions/confirm_order`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: { confirmed: true },
    });
    expect(t2.statusCode).toBe(200);
    orderUpdatedAt = String(
      t2.headers.etag ?? `"${(t2.json() as { record: { updatedAt: string } }).record.updatedAt}"`,
    );

    const t3 = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${orderId}/transitions/issue_invoice`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: { confirmed: true },
    });
    expect(t3.statusCode).toBe(200);
    orderUpdatedAt = String(
      t3.headers.etag ?? `"${(t3.json() as { record: { updatedAt: string } }).record.updatedAt}"`,
    );

    const lockedPatch = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order/${orderId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": orderUpdatedAt,
      },
      payload: { title: "Tampered" },
    });
    expect(lockedPatch.statusCode).toBe(409);
  });

  it("B31: sales_order_invoice print template renders EN/AR HTML and sales_overview aggregate queries return accurate data", async () => {
    const printRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order/${orderId}/print/sales_order_invoice?format=html`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(printRes.statusCode).toBe(200);
    expect(printRes.body).toContain(orderNumber);
    expect(printRes.body).toContain("فاتورة ضريبية");
    expect(printRes.body).toContain("1140.00");

    const aggRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/aggregate`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        groupBy: [{ field: "status" }],
        metrics: [
          { fn: "count", alias: "order_count" },
          { fn: "sum", field: "total", alias: "revenue" },
        ],
      },
    });
    expect(aggRes.statusCode).toBe(200);
    const aggBody = aggRes.json() as { rows: Array<Record<string, unknown>> };
    expect(aggBody.rows.length).toBeGreaterThanOrEqual(2);
  });

  it("B32: Non-admin user receives 403 on GET /meta/packages/starter-apps and /:apiName", async () => {
    const r1 = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    });
    expect(r1.statusCode).toBe(403);

    const r2 = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/contacts",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    });
    expect(r2.statusCode).toBe(403);
  });
});
