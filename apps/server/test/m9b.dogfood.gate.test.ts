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

const ADMIN_TOKEN = "test-only-dev-api-token-m9b-admin-01";
const USER_TOKEN = "test-only-dev-api-token-m9b-user-02";

describe("M9b Official Dogfood Apps Part 2 (Inventory + Accounting) Gate (B33-B40)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let companyId: string;
  let userCookie: string;
  let adminCookie: string;

  let accountId: string;
  let contactId: string;
  let productId: string;
  let salesOrderId: string;
  let warehouseId: string;
  let stockLevelId: string;
  let cashAccountId: string;
  let revenueAccountId: string;
  let invoiceId: string;
  let invoiceNumber: string;
  let invoiceUpdatedAt: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);
    app = await buildApp({
      db,
      logger: false,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devUsers: [
        { token: ADMIN_TOKEN, id: "dev-admin-m9b", roles: ["admin"] },
        { token: USER_TOKEN, id: "dev-user-m9b", roles: ["user"] },
      ],
    });
    await app.ready();

    const compRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "DELTA", name: "Delta Industrial Ltd." },
    });
    expect(compRes.statusCode).toBe(201);
    companyId = (compRes.json() as { data: { id: string } }).data.id;

    // Create standard user + admin user in DB for cookie auth & notification assertions
    const userRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "m9b-user@example.com",
        displayName: "M9b User",
        password: "Password123!",
        roles: ["user"],
      },
    });
    expect(userRes.statusCode).toBe(201);
    const createdUserId = (userRes.json() as { data: { id: string } }).data.id;
    await app.inject({
      method: "PUT",
      url: `/admin/users/${createdUserId}/companies`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { companyIds: [companyId] },
    });

    const loginUserRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m9b-user@example.com", password: "Password123!" },
    });
    expect(loginUserRes.statusCode).toBe(200);
    const uCookies = loginUserRes.headers["set-cookie"];
    userCookie = (Array.isArray(uCookies) ? uCookies : uCookies ? [uCookies] : [])
      .map((c) => c.split(";")[0])
      .join("; ");

    const adminUserRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "m9b-admin@example.com",
        displayName: "M9b Admin",
        password: "Password123!",
        roles: ["admin"],
      },
    });
    expect(adminUserRes.statusCode).toBe(201);
    const createdAdminId = (adminUserRes.json() as { data: { id: string } }).data.id;
    await app.inject({
      method: "PUT",
      url: `/admin/users/${createdAdminId}/companies`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { companyIds: [companyId] },
    });

    const loginAdminRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m9b-admin@example.com", password: "Password123!" },
    });
    expect(loginAdminRes.statusCode).toBe(200);
    const aCookies = loginAdminRes.headers["set-cookie"];
    adminCookie = (Array.isArray(aCookies) ? aCookies : aCookies ? [aCookies] : [])
      .map((c) => c.split(";")[0])
      .join("; ");
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await pg.stop();
  });

  async function installStarter(apiName: string): Promise<void> {
    const pkgRes = await app.inject({
      method: "GET",
      url: `/meta/packages/starter-apps/${apiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(pkgRes.statusCode).toBe(200);
    const pkg = SmappPackageSchema.parse(pkgRes.json());

    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: pkg },
    });
    expect(planRes.statusCode, planRes.body).toBe(200);
    const plan = PackagePlanResponseSchema.parse(planRes.json());

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: pkg, confirmWarnings: plan.warnings.length > 0, applyPermissions: true },
    });
    expect(applyRes.statusCode, applyRes.body).toBe(200);
    PackageApplyResponseSchema.parse(applyRes.json());
  }

  it("B33: GET /meta/packages/starter-apps returns all 9 starters in topological order and GET /:apiName returns valid inventory & accounting packages", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listParsed = StarterAppListResponseSchema.parse(listRes.json());
    expect(listParsed.data).toHaveLength(9);
    expect(listParsed.data.map((s) => s.apiName)).toEqual([
      "contacts",
      "products",
      "sales",
      "accounting",
      "crm",
      "inventory",
      "manufacturing",
      "pos",
      "purchase",
    ]);

    const invSummary = listParsed.data.find((s) => s.apiName === "inventory");
    const accSummary = listParsed.data.find((s) => s.apiName === "accounting");
    expect(invSummary).toMatchObject({
      apiName: "inventory",
      label: "Inventory",
      version: PLATFORM_VERSION,
      modelCount: 14,
      dependencies: [
        { appApiName: "sales", modelApiNames: ["product"] },
        { appApiName: "contacts", modelApiNames: ["partner"] },
        { appApiName: "products", modelApiNames: ["product", "product_variant", "uom"] },
        { appApiName: "accounting", modelApiNames: ["gl_account", "journal", "journal_entry"] },
      ],
    });
    expect(accSummary).toMatchObject({
      apiName: "accounting",
      label: "Accounting",
      version: PLATFORM_VERSION,
      modelCount: 17,
      dependencies: [
        { appApiName: "contacts", modelApiNames: ["company_account", "contact", "partner"] },
        { appApiName: "sales", modelApiNames: ["sales_order"] },
        { appApiName: "products", modelApiNames: ["product_category", "product"] },
      ],
    });

    for (const name of ["inventory", "accounting"]) {
      const pkgRes = await app.inject({
        method: "GET",
        url: `/meta/packages/starter-apps/${name}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(pkgRes.statusCode).toBe(200);
      const parsed = SmappPackageSchema.parse(pkgRes.json());
      expect(parsed.manifest.apiName).toBe(name);
    }
  });

  it("B34: Installing inventory before sales is blocked (MISSING_DEPENDENCY); installing contacts -> products -> sales -> accounting -> inventory succeeds", async () => {
    const invPkgRes = await app.inject({
      method: "GET",
      url: "/meta/packages/starter-apps/inventory",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const invPkg = SmappPackageSchema.parse(invPkgRes.json());

    const blockedPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { package: invPkg },
    });
    expect(blockedPlanRes.statusCode).toBe(200);
    const blockedPlan = PackagePlanResponseSchema.parse(blockedPlanRes.json());
    expect(blockedPlan.blockers.some((b) => b.code === "PACKAGE_MISSING_DEPENDENCY")).toBe(true);

    await installStarter("contacts");
    await installStarter("products");
    await installStarter("sales");
    await installStarter("accounting");
    await installStarter("inventory");

    // Seed shared reference records (account, contact, product, sales_order)
    const accRes = await app.inject({
      method: "POST",
      url: "/data/contacts/company_account",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        name: "Alexandria Port Co.",
        industry: "manufacturing",
        tier: "enterprise",
        tax_registration_number: "123-456-789",
      },
    });
    expect(accRes.statusCode).toBe(201);
    accountId = (accRes.json() as { data: { id: string } }).data.id;

    const conRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        full_name: "Nadia Hassan",
        email: "nadia@alexport.example",
        account_id: accountId,
      },
    });
    expect(conRes.statusCode).toBe(201);
    contactId = (conRes.json() as { data: { id: string } }).data.id;

    const prodRes = await app.inject({
      method: "POST",
      url: "/data/sales/product",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        sku: "SKU-IND-01",
        name: "Industrial Valve",
        unit_price: "500.00",
        tax_rate: "14.00",
      },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = (prodRes.json() as { data: { id: string } }).data.id;

    const soRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        title: "Valve Supply Order",
        customer_id: contactId,
        product_id: productId,
        order_date: "2026-12-03",
        quantity: 2,
        unit_price: "500.00",
        tax_rate: "14.00",
      },
    });
    expect(soRes.statusCode).toBe(201);
    salesOrderId = (soRes.json() as { data: { id: string } }).data.id;
  });

  it("B35: stock_move allocates MOV-{YYYY}-0001, receipt increments stock_level, delivery aborts when insufficient and sends admin Low Stock Alert", async () => {
    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: { code: "WH-CAI", name: "Cairo Main Warehouse", city: "Cairo" },
    });
    expect(whRes.statusCode).toBe(201);
    warehouseId = (whRes.json() as { data: { id: string } }).data.id;

    // 1. Receipt of 10 units
    const receiptRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        move_type: "receipt",
        product_id: productId,
        warehouse_id: warehouseId,
        quantity: 10,
        move_date: "2026-12-03",
        reference: "PO-101",
      },
    });
    expect(receiptRes.statusCode, receiptRes.body).toBe(201);
    const receiptRec = (receiptRes.json() as { data: Record<string, unknown> }).data;
    const year = new Date().getUTCFullYear();
    expect(receiptRec.move_number).toBe(`MOV-${year}-0001`);
    const receiptId = String(receiptRec.id);
    const receiptEtag = String(receiptRes.headers.etag ?? `"${String(receiptRec.updatedAt)}"`);

    const postReceiptRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_move/${receiptId}/transitions/complete_move`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": receiptEtag,
      },
      payload: {},
    });
    expect(postReceiptRes.statusCode, postReceiptRes.body).toBe(200);
    expect((postReceiptRes.json() as { record: { status: string } }).record.status).toBe("done");

    // Verify stock_level created with qty_on_hand = 10
    const levelsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_level",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(levelsRes.statusCode).toBe(200);
    const levels = (levelsRes.json() as { data: Array<Record<string, unknown>> }).data;
    expect(levels).toHaveLength(1);
    expect(levels[0]?.qty_on_hand).toBe(10);
    stockLevelId = String(levels[0]?.id);

    // 2. Delivery of 15 units -> aborts due to insufficient stock
    const badDelivRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        move_type: "delivery",
        product_id: productId,
        warehouse_id: warehouseId,
        quantity: 15,
        move_date: "2026-12-03",
      },
    });
    expect(badDelivRes.statusCode).toBe(201);
    const badDelivRec = (badDelivRes.json() as { data: Record<string, unknown> }).data;
    const badDelivEtag = String(badDelivRes.headers.etag ?? `"${String(badDelivRec.updatedAt)}"`);

    const postBadDelivRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_move/${String(badDelivRec.id)}/transitions/complete_move`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": badDelivEtag,
      },
      payload: {},
    });
    expect(postBadDelivRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(postBadDelivRes.body).toContain("Insufficient stock on hand");

    // 3. Delivery of 7 units -> succeeds (10 - 7 = 3 <= reorder_level 5) and sends Low Stock Alert to admin
    const okDelivRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        move_type: "delivery",
        product_id: productId,
        warehouse_id: warehouseId,
        quantity: 7,
        move_date: "2026-12-03",
      },
    });
    expect(okDelivRes.statusCode).toBe(201);
    const okDelivRec = (okDelivRes.json() as { data: Record<string, unknown> }).data;
    const okDelivEtag = String(okDelivRes.headers.etag ?? `"${String(okDelivRec.updatedAt)}"`);

    const postOkDelivRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_move/${String(okDelivRec.id)}/transitions/complete_move`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": okDelivEtag,
      },
      payload: {},
    });
    expect(postOkDelivRes.statusCode, postOkDelivRes.body).toBe(200);

    const afterLevelRes = await app.inject({
      method: "GET",
      url: `/data/inventory/stock_level/${stockLevelId}`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(afterLevelRes.statusCode).toBe(200);
    expect((afterLevelRes.json() as { data: { qty_on_hand: number } }).data.qty_on_hand).toBe(3);

    const notifRes = await app.inject({
      method: "GET",
      url: "/me/notifications",
      headers: { cookie: adminCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(notifRes.statusCode).toBe(200);
    const notifBody = notifRes.json() as {
      notifications: Array<{ title: string; variant: string }>;
    };
    expect(
      notifBody.notifications.some((n) => n.title === "Low Stock Alert" && n.variant === "warning"),
    ).toBe(true);
  }, 30_000);

  it("B36: stock_adjustment_wizard updates stock_level and creates adjustment move; completed stock_move is locked", async () => {
    const wizRes = await app.inject({
      method: "POST",
      url: "/data/inventory/wizards/stock_adjustment_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        recordId: stockLevelId,
        values: { new_qty: 12, reason: "Cycle count recount" },
      },
    });
    expect(wizRes.statusCode, wizRes.body).toBe(200);

    const levelRes = await app.inject({
      method: "GET",
      url: `/data/inventory/stock_level/${stockLevelId}`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(levelRes.statusCode).toBe(200);
    expect((levelRes.json() as { data: { qty_on_hand: number } }).data.qty_on_hand).toBe(12);

    // Completed move is locked (RECORD_STATE_LOCKED)
    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    const moves = (movesRes.json() as { data: Array<Record<string, unknown>> }).data;
    const doneMove = moves.find((m) => m.status === "done");
    expect(doneMove).toBeDefined();

    const lockedPatchRes = await app.inject({
      method: "PATCH",
      url: `/data/inventory/stock_move/${String(doneMove?.id)}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": `"${String(doneMove?.updatedAt)}"`,
      },
      payload: { notes: "Should fail" },
    });
    expect(lockedPatchRes.statusCode).toBe(409);
    expect((lockedPatchRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );
  }, 30_000);

  it("B37: journal_entry allocates JE-{YYYY}-0001, aborts unbalanced/single-line post, and posts + locks balanced entry", async () => {
    const cashRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: { code: "1010", name: "Cash & Bank", account_type: "asset" },
    });
    expect(cashRes.statusCode).toBe(201);
    cashAccountId = (cashRes.json() as { data: { id: string } }).data.id;

    const revRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: { code: "4010", name: "Sales Revenue", account_type: "revenue" },
    });
    expect(revRes.statusCode).toBe(201);
    revenueAccountId = (revRes.json() as { data: { id: string } }).data.id;

    const jeRes = await app.inject({
      method: "POST",
      url: "/data/accounting/journal_entry",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: { entry_date: "2026-12-03", reference: "OPEN-01" },
    });
    expect(jeRes.statusCode).toBe(201);
    const jeRec = (jeRes.json() as { data: Record<string, unknown> }).data;
    const year = new Date().getUTCFullYear();
    expect(jeRec.entry_number).toBe(`JE-${year}-0001`);
    const jeId = String(jeRec.id);
    let jeEtag = String(jeRes.headers.etag ?? `"${String(jeRec.updatedAt)}"`);

    // Line 1: Debit 1000.00
    await app.inject({
      method: "POST",
      url: "/data/accounting/journal_line",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        entry_id: jeId,
        account_id: cashAccountId,
        description: "Cash received",
        debit: "1000.00",
        credit: "0.00",
      },
    });

    // Attempt post with < 2 lines -> aborts
    const singleLinePost = await app.inject({
      method: "POST",
      url: `/data/accounting/journal_entry/${jeId}/transitions/post_entry`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": jeEtag,
      },
      payload: { confirmed: true },
    });
    expect(singleLinePost.statusCode).toBeGreaterThanOrEqual(400);
    expect(singleLinePost.body).toContain("at least 2 lines");

    // Line 2 (unbalanced): Credit 900.00
    const line2Res = await app.inject({
      method: "POST",
      url: "/data/accounting/journal_line",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        entry_id: jeId,
        account_id: revenueAccountId,
        description: "Sales revenue",
        debit: "0.00",
        credit: "900.00",
      },
    });
    const line2Rec = (line2Res.json() as { data: Record<string, unknown> }).data;
    const line2Etag = String(line2Res.headers.etag ?? `"${String(line2Rec.updatedAt)}"`);

    const unbalancedPost = await app.inject({
      method: "POST",
      url: `/data/accounting/journal_entry/${jeId}/transitions/post_entry`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": jeEtag,
      },
      payload: { confirmed: true },
    });
    expect(unbalancedPost.statusCode).toBeGreaterThanOrEqual(400);
    expect(unbalancedPost.body).toContain("Unbalanced journal entry");

    // Fix line 2 to 1000.00 -> post succeeds
    await app.inject({
      method: "PATCH",
      url: `/data/accounting/journal_line/${String(line2Rec.id)}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": line2Etag,
      },
      payload: { credit: "1000.00" },
    });

    const balancedPost = await app.inject({
      method: "POST",
      url: `/data/accounting/journal_entry/${jeId}/transitions/post_entry`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": jeEtag,
      },
      payload: { confirmed: true },
    });
    expect(balancedPost.statusCode, balancedPost.body).toBe(200);
    const postedJe = (balancedPost.json() as { record: Record<string, unknown> }).record;
    expect(postedJe.status).toBe("posted");
    expect(postedJe.total_debit).toBe("1000.00");
    expect(postedJe.total_credit).toBe("1000.00");
    jeEtag = String(balancedPost.headers.etag ?? `"${String(postedJe.updatedAt)}"`);

    const lockedJePatch = await app.inject({
      method: "PATCH",
      url: `/data/accounting/journal_entry/${jeId}`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": jeEtag,
      },
      payload: { reference: "TAMPER" },
    });
    expect(lockedJePatch.statusCode).toBe(409);
    expect((lockedJePatch.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_STATE_LOCKED",
    );
  }, 30_000);

  it("B38: invoice allocates INV-{YYYY}-0001, computes 14% VAT & balance_due, and field_change on sales_order_id auto-fills fields", async () => {
    const fcRes = await app.inject({
      method: "POST",
      url: "/data/accounting/invoice/field-change",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        field: "sales_order_id",
        values: { sales_order_id: salesOrderId, amount_paid: "0.00" },
      },
    });
    expect(fcRes.statusCode, fcRes.body).toBe(200);
    const fcValues = (fcRes.json() as { values: Record<string, unknown> }).values;
    expect(fcValues.customer_id).toBe(contactId);
    expect(fcValues.account_id).toBe(accountId);
    expect(fcValues.subtotal).toBe("1000.00");
    expect(fcValues.tax_rate).toBe("14.00");
    expect(fcValues.tax_amount).toBe("140.00");
    expect(fcValues.total).toBe("1140.00");
    expect(fcValues.balance_due).toBe("1140.00");

    const invRes = await app.inject({
      method: "POST",
      url: "/data/accounting/invoice",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        customer_id: contactId,
        sales_order_id: salesOrderId,
        invoice_date: "2026-12-03",
        due_date: "2026-12-31",
        subtotal: "1000.00",
        tax_rate: "14.00",
      },
    });
    expect(invRes.statusCode, invRes.body).toBe(201);
    const invRec = (invRes.json() as { data: Record<string, unknown> }).data;
    const year = new Date().getUTCFullYear();
    expect(invRec.invoice_number).toBe(`INV-${year}-0001`);
    expect(invRec.account_id).toBe(accountId);
    expect(invRec.tax_amount).toBe("140.00");
    expect(invRec.total).toBe("1140.00");
    expect(invRec.balance_due).toBe("1140.00");
    invoiceId = String(invRec.id);
    invoiceNumber = String(invRec.invoice_number);
    invoiceUpdatedAt = String(invRes.headers.etag ?? `"${String(invRec.updatedAt)}"`);
  }, 30_000);

  it("B39: record_payment wizard prevents overpayment, creates PAY-{YYYY}-0001, updates balance_due, and guardExpr gates mark_paid", async () => {
    // Post invoice first
    const postInvRes = await app.inject({
      method: "POST",
      url: `/data/accounting/invoice/${invoiceId}/transitions/post_invoice`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": invoiceUpdatedAt,
      },
      payload: {},
    });
    expect(postInvRes.statusCode, postInvRes.body).toBe(200);
    const postedInv = (postInvRes.json() as { record: Record<string, unknown> }).record;
    invoiceUpdatedAt = String(postInvRes.headers.etag ?? `"${String(postedInv.updatedAt)}"`);

    // mark_paid blocked while balance_due > 0
    const prematurePaidRes = await app.inject({
      method: "POST",
      url: `/data/accounting/invoice/${invoiceId}/transitions/mark_paid`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": invoiceUpdatedAt,
      },
      payload: {},
    });
    expect(prematurePaidRes.statusCode).toBe(409);
    expect((prematurePaidRes.json() as { error: { code: string } }).error.code).toBe(
      "WORKFLOW_GUARD_FAILED",
    );

    // Overpayment aborts
    const overpayRes = await app.inject({
      method: "POST",
      url: "/data/accounting/wizards/record_payment_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        recordId: invoiceId,
        values: {
          amount: "2000.00",
          method: "bank_transfer",
          payment_date: "2026-12-03",
        },
      },
    });
    expect(overpayRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(overpayRes.body).toContain("exceeds balance due");

    // Partial payment 500.00
    const pay1Res = await app.inject({
      method: "POST",
      url: "/data/accounting/wizards/record_payment_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        recordId: invoiceId,
        values: {
          amount: "500.00",
          method: "bank_transfer",
          payment_date: "2026-12-03",
          reference: "TRF-01",
        },
      },
    });
    expect(pay1Res.statusCode, pay1Res.body).toBe(200);
    const year = new Date().getUTCFullYear();
    const pay1Body = pay1Res.json() as {
      result: { paymentNumber: string; amountPaid: string; balanceDue: string };
    };
    expect(pay1Body.result.paymentNumber).toBe(`PAY-${year}-0001`);
    expect(pay1Body.result.amountPaid).toBe("500.00");
    expect(pay1Body.result.balanceDue).toBe("640.00");

    // Remaining payment 640.00
    const pay2Res = await app.inject({
      method: "POST",
      url: "/data/accounting/wizards/record_payment_wizard/submit",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        recordId: invoiceId,
        values: {
          amount: "640.00",
          method: "cash",
          payment_date: "2026-12-03",
          reference: "CASH-01",
        },
      },
    });
    expect(pay2Res.statusCode, pay2Res.body).toBe(200);
    const pay2Body = pay2Res.json() as { result: { balanceDue: string } };
    expect(pay2Body.result.balanceDue).toBe("0.00");

    const refreshInvRes = await app.inject({
      method: "GET",
      url: `/data/accounting/invoice/${invoiceId}`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    const refreshedInv = (refreshInvRes.json() as { data: Record<string, unknown> }).data;
    invoiceUpdatedAt = String(refreshInvRes.headers.etag ?? `"${String(refreshedInv.updatedAt)}"`);

    // mark_paid now succeeds and locks invoice
    const markPaidRes = await app.inject({
      method: "POST",
      url: `/data/accounting/invoice/${invoiceId}/transitions/mark_paid`,
      headers: {
        cookie: userCookie,
        origin: "http://localhost:5173",
        "x-company-id": companyId,
        "if-match": invoiceUpdatedAt,
      },
      payload: {},
    });
    expect(markPaidRes.statusCode, markPaidRes.body).toBe(200);
    expect((markPaidRes.json() as { record: { status: string } }).record.status).toBe("paid");
  }, 30_000);

  it("B40: tax_invoice print template renders bilingual EN/AR HTML and accounting_overview + inventory_overview dashboards aggregate accurately", async () => {
    const printRes = await app.inject({
      method: "GET",
      url: `/data/accounting/invoice/${invoiceId}/print/tax_invoice?format=html`,
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
    });
    expect(printRes.statusCode, printRes.body).toBe(200);
    expect(printRes.body).toContain(invoiceNumber);
    expect(printRes.body).toContain("فاتورة ضريبية");
    expect(printRes.body).toContain("1140.00");

    const accAggRes = await app.inject({
      method: "POST",
      url: "/data/accounting/invoice/aggregate",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        metrics: [
          { alias: "total_invoiced", field: "total", fn: "sum" },
          { alias: "total_collected", field: "amount_paid", fn: "sum" },
          { alias: "outstanding_balance", field: "balance_due", fn: "sum" },
        ],
      },
    });
    expect(accAggRes.statusCode, accAggRes.body).toBe(200);
    const accRows = (accAggRes.json() as { rows: Array<Record<string, unknown>> }).rows;
    expect(accRows[0]?.total_invoiced).toBe("1140.00");
    expect(accRows[0]?.total_collected).toBe("1140.00");
    expect(accRows[0]?.outstanding_balance).toBe("0.00");

    const invAggRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_level/aggregate",
      headers: { cookie: userCookie, origin: "http://localhost:5173", "x-company-id": companyId },
      payload: {
        metrics: [{ alias: "total_units", field: "qty_on_hand", fn: "sum" }],
      },
    });
    expect(invAggRes.statusCode, invAggRes.body).toBe(200);
    const invRows = (invAggRes.json() as { rows: Array<Record<string, unknown>> }).rows;
    expect(Number(invRows[0]?.total_units)).toBe(12);
  }, 30_000);
});
