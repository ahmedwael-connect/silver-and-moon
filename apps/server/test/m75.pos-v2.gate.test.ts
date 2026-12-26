import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import {
  ActionExecuteResponseSchema,
  DryRunScriptResultSchema,
  PLATFORM_VERSION,
  SmappPackageSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { compileCustomViewTs } from "../src/custom-views/compiler.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { getModelWithFields } from "../src/metadata/repository.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const POS_MODELS = [
  "pos_session",
  "pos_order",
  "pos_order_line",
  "pos_category",
  "pos_payment_method",
  "pos_config",
  "pos_payment",
];

const POS_NEW_MODELS = ["pos_category", "pos_payment_method", "pos_config", "pos_payment"];

const POS_SCRIPTS = ["pos_math_lib", "complete_pos_order", "close_pos_session"];

describe("M75 Starter App: POS v2 Upgrade Gate (D386–D390)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let salesAppId: string;
  let posAppId: string;

  let sessionId: string;
  let orderId: string;
  let catalogProductId: string;
  let internalLocationId: string;
  let cashAccountId: string;
  let cardAccountId: string;
  let salesAccountId: string;
  let taxAccountId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m75@example.com",
      displayName: "Admin M75",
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
      payload: { email: "admin-m75@example.com", password: "Password123!" },
    });
    expect(adminLogin.statusCode, adminLogin.body).toBe(200);
    adminCookie = String(adminLogin.headers["set-cookie"]).split(";")[0] ?? "";

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    });
    expect(companiesRes.statusCode, companiesRes.body).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string }> }).data;
    companyId = companies[0]?.id ?? "";
    expect(companyId.length).toBeGreaterThan(0);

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
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await dbHandle.stop();
  });

  function dataHeaders(): Record<string, string> {
    return {
      cookie: adminCookie,
      origin: APP_ORIGIN,
      "x-company-id": companyId,
    };
  }

  it("D386: pos v2 installs cleanly after contacts -> products -> sales -> accounting -> inventory, preserving legacy models/extension/customViews and registering pos_category, pos_payment_method, pos_config, and pos_payment", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));
    const posPkg = SmappPackageSchema.parse(getStarterAppPackage("pos"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: productsPkg, applyPermissions: true });
    const salesInstall = await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    salesAppId = salesInstall.install.appId;
    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });
    await applyAppPackage(db, { package: inventoryPkg, applyPermissions: true });

    const posInstall = await applyAppPackage(db, { package: posPkg, applyPermissions: true });
    expect(posInstall.install.appApiName).toBe("pos");
    posAppId = posInstall.install.appId;

    const posModelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", posAppId)
      .execute();
    const posModelNames = new Set(posModelRows.map((m) => m.api_name));
    expect(posModelRows).toHaveLength(POS_MODELS.length);
    for (const name of POS_MODELS) {
      expect(posModelNames.has(name), `missing pos model ${name}`).toBe(true);
    }
    for (const name of POS_NEW_MODELS) {
      expect(posModelNames.has(name), `missing new pos v2 model ${name}`).toBe(true);
    }

    const posScriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", posAppId)
      .execute();
    const posScriptNames = new Set(posScriptRows.map((s) => s.name));
    for (const name of POS_SCRIPTS) {
      expect(posScriptNames.has(name), `missing pos script ${name}`).toBe(true);
    }

    // Legacy sales.product extension fields preserved
    const salesProductRow = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", salesAppId)
      .where("api_name", "=", "product")
      .executeTakeFirstOrThrow();
    const salesProductModel = await getModelWithFields(db, salesProductRow.id);
    const salesFieldNames = new Set((salesProductModel?.fields ?? []).map((f) => f.apiName));
    expect(salesFieldNames.has("barcode")).toBe(true);
    expect(salesFieldNames.has("available_in_pos")).toBe(true);

    // Custom views preserved
    const viewRows = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name"])
      .where("app_id", "=", posAppId)
      .orderBy("api_name", "asc")
      .execute();
    expect(viewRows.map((v) => v.api_name)).toEqual(["pos_register", "session_summary"]);
  }, 60_000);

  it("D387: pos_math_lib computes exact BigInt scaled-decimal computePosOrderTotals, computeSplitPayments, and computeSessionCashSummary", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: posAppId,
        name: "m75_pos_math_probe",
        label: "M75 POS Math Probe",
        trigger: "action",
        sourceTs: [
          'import { computePosOrderTotals, computeSplitPayments, computeSessionCashSummary } from "lib:pos_math_lib";',
          "const totalsExcl = computePosOrderTotals(",
          '  [{ quantity: "2", unitPrice: "50.00", discountPct: "10.00" }, { quantity: "1", unitPrice: "10.00" }],',
          '  "14.00",',
          "  false,",
          ");",
          "const totalsIncl = computePosOrderTotals(",
          '  [{ quantity: "1", unitPrice: "114.00" }],',
          '  "14.00",',
          "  true,",
          ");",
          'const splitOk = computeSplitPayments("114.00", [',
          '  { paymentType: "cash", amount: "70.00" },',
          '  { paymentType: "card", amount: "50.00", reference: "VISA-1234" },',
          "]);",
          'const splitShort = computeSplitPayments("114.00", [',
          '  { paymentType: "cash", amount: "50.00" },',
          "]);",
          "const summary = computeSessionCashSummary({",
          '  openingCash: "200.00",',
          '  cashInTotal: "50.00",',
          '  cashOutTotal: "20.00",',
          '  cashSales: "64.00",',
          '  cardSales: "50.00",',
          '  totalSales: "114.00",',
          '  totalTax: "14.00",',
          '  closingCash: "290.00",',
          "});",
          "return { totalsExcl, totalsIncl, splitOk, splitShort, summary };",
        ].join("\n"),
      },
    });
    expect(createProbeRes.statusCode, createProbeRes.body).toBe(201);
    const probeId = (createProbeRes.json() as { id: string }).id;

    const testRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${probeId}/test`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: { record: {} },
    });
    expect(testRes.statusCode, testRes.body).toBe(200);
    const dryRun = DryRunScriptResultSchema.parse(testRes.json());
    expect(dryRun.status, JSON.stringify(dryRun)).toBe("ok");
    expect(dryRun.result).toEqual({
      totalsExcl: {
        subtotal: "100.00",
        discountAmount: "10.00",
        taxAmount: "14.00",
        total: "114.00",
      },
      totalsIncl: {
        subtotal: "100.00",
        discountAmount: "0.00",
        taxAmount: "14.00",
        total: "114.00",
      },
      splitOk: {
        payments: [
          { paymentType: "cash", amount: "70.00", paymentMethodId: null, reference: null },
          { paymentType: "card", amount: "50.00", paymentMethodId: null, reference: "VISA-1234" },
        ],
        totalPaid: "120.00",
        changeDue: "6.00",
        isShort: false,
        shortfall: "0.00",
        isSplit: true,
      },
      splitShort: {
        payments: [
          { paymentType: "cash", amount: "50.00", paymentMethodId: null, reference: null },
        ],
        totalPaid: "50.00",
        changeDue: "0.00",
        isShort: true,
        shortfall: "64.00",
        isSplit: false,
      },
      summary: {
        openingCash: "200.00",
        cashInTotal: "50.00",
        cashOutTotal: "20.00",
        cashSales: "64.00",
        cardSales: "50.00",
        totalSales: "114.00",
        totalTax: "14.00",
        expectedCash: "294.00",
        closingCash: "290.00",
        cashDifference: "-4.00",
      },
    });
  }, 30_000);

  it("D388: complete_pos_order rejects insufficient payment (INSUFFICIENT_PAYMENT), records split Cash + Card pos_payment rows, guards against double payment (ALREADY_PAID), and creates a done inventory.stock_picking decrementing real stock_quant", async () => {
    // Seed UoM & product category
    const uomCatRes = await app.inject({
      method: "POST",
      url: "/data/products/uom_category",
      headers: dataHeaders(),
      payload: { name: "Units" },
    });
    expect(uomCatRes.statusCode, uomCatRes.body).toBe(201);
    const uomCatId = (uomCatRes.json() as { data: { id: string } }).data.id;

    const uomRes = await app.inject({
      method: "POST",
      url: "/data/products/uom",
      headers: dataHeaders(),
      payload: { name: "Unit", category_id: uomCatId, uom_type: "reference", ratio: "1.0000" },
    });
    expect(uomRes.statusCode, uomRes.body).toBe(201);
    const uomId = (uomRes.json() as { data: { id: string } }).data.id;

    const prodCatRes = await app.inject({
      method: "POST",
      url: "/data/products/product_category",
      headers: dataHeaders(),
      payload: { name: "Retail", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    const prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const catalogProdRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Coffee Beans 1kg",
        default_code: "COF-001",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "50.00",
        standard_cost: "30.00",
        valuation_method: "avco",
        tracking_mode: "none",
      },
    });
    expect(catalogProdRes.statusCode, catalogProdRes.body).toBe(201);
    catalogProductId = (catalogProdRes.json() as { data: { id: string } }).data.id;

    const salesProdRes = await app.inject({
      method: "POST",
      url: "/data/sales/product",
      headers: dataHeaders(),
      payload: {
        name: "Coffee Beans 1kg",
        sku: "COF-001",
        unit_price: "50.00",
        barcode: "622100000001",
        available_in_pos: true,
      },
    });
    expect(salesProdRes.statusCode, salesProdRes.body).toBe(201);
    const salesProductId = (salesProdRes.json() as { data: { id: string } }).data.id;

    // Seed warehouse & locations
    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: dataHeaders(),
      payload: {
        code: "WH-POS",
        name: "Retail Store Warehouse",
        city: "Cairo",
        is_active: true,
        reception_steps: "1_step",
        delivery_steps: "1_step",
        buy_to_resupply: true,
        manufacture_to_resupply: false,
      },
    });
    expect(whRes.statusCode, whRes.body).toBe(201);
    const warehouseId = (whRes.json() as { data: { id: string } }).data.id;

    const initWhRes = await app.inject({
      method: "POST",
      url: `/data/inventory/warehouse/${warehouseId}/actions/initialize_warehouse`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(initWhRes.statusCode, initWhRes.body).toBe(200);

    const locsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_location?limit=50",
      headers: dataHeaders(),
    });
    expect(locsRes.statusCode, locsRes.body).toBe(200);
    const locs = (locsRes.json() as { data: Array<{ id: string; usage: string }> }).data;

    const opTypesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/operation_type?limit=50",
      headers: dataHeaders(),
    });
    expect(opTypesRes.statusCode, opTypesRes.body).toBe(200);
    const opTypes = (
      opTypesRes.json() as {
        data: Array<{
          id: string;
          code: string;
          warehouse_id: string;
          default_src_location_id: string | null;
        }>;
      }
    ).data;
    const deliveryOpType =
      opTypes.find((ot) => ot.warehouse_id === warehouseId && ot.code === "outgoing") ??
      opTypes.find((ot) => ot.warehouse_id === warehouseId);
    expect(deliveryOpType?.id).toBeTruthy();

    internalLocationId =
      deliveryOpType?.default_src_location_id ?? locs.find((l) => l.usage === "internal")?.id ?? "";
    expect(internalLocationId.length).toBeGreaterThan(0);

    // Seed initial stock quant: 10.0000 units
    const quantSeedRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: catalogProductId,
        location_id: internalLocationId,
        quantity: "10.0000",
        reserved_quantity: "0.0000",
        unit_cost: "30.0000",
      },
    });
    expect(quantSeedRes.statusCode, quantSeedRes.body).toBe(201);

    // Seed accounting GL accounts & journal
    const cashAcctRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: dataHeaders(),
      payload: {
        code: "1010",
        name: "POS Cash Drawer",
        account_type: "asset",
        account_subtype: "asset_cash",
      },
    });
    expect(cashAcctRes.statusCode, cashAcctRes.body).toBe(201);
    cashAccountId = (cashAcctRes.json() as { data: { id: string } }).data.id;

    const cardAcctRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: dataHeaders(),
      payload: {
        code: "1020",
        name: "POS Card Receivable",
        account_type: "asset",
        account_subtype: "asset_receivable",
      },
    });
    expect(cardAcctRes.statusCode, cardAcctRes.body).toBe(201);
    cardAccountId = (cardAcctRes.json() as { data: { id: string } }).data.id;

    const salesAcctRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: dataHeaders(),
      payload: {
        code: "4010",
        name: "POS Sales Revenue",
        account_type: "revenue",
        account_subtype: "income",
      },
    });
    expect(salesAcctRes.statusCode, salesAcctRes.body).toBe(201);
    salesAccountId = (salesAcctRes.json() as { data: { id: string } }).data.id;

    const taxAcctRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account",
      headers: dataHeaders(),
      payload: {
        code: "2110",
        name: "Output VAT",
        account_type: "liability",
        account_subtype: "liability_current",
      },
    });
    expect(taxAcctRes.statusCode, taxAcctRes.body).toBe(201);
    taxAccountId = (taxAcctRes.json() as { data: { id: string } }).data.id;

    const journalRes = await app.inject({
      method: "POST",
      url: "/data/accounting/journal",
      headers: dataHeaders(),
      payload: {
        code: "POSJ",
        name: "POS Sales Journal",
        journal_type: "sales",
        default_account_id: salesAccountId,
      },
    });
    expect(journalRes.statusCode, journalRes.body).toBe(201);
    const journalId = (journalRes.json() as { data: { id: string } }).data.id;

    // Seed POS category, payment methods, config
    const posCatRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_category",
      headers: dataHeaders(),
      payload: { name: "Beverages", sequence: 10, color: "info", is_active: true },
    });
    expect(posCatRes.statusCode, posCatRes.body).toBe(201);
    const posCategoryId = (posCatRes.json() as { data: { id: string } }).data.id;

    const pmCashRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_payment_method",
      headers: dataHeaders(),
      payload: {
        name: "Cash",
        code: "cash",
        journal_id: journalId,
        receivable_account_id: cashAccountId,
        is_cash_count: true,
        is_active: true,
      },
    });
    expect(pmCashRes.statusCode, pmCashRes.body).toBe(201);
    const pmCashId = (pmCashRes.json() as { data: { id: string } }).data.id;

    const pmCardRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_payment_method",
      headers: dataHeaders(),
      payload: {
        name: "Card",
        code: "card",
        journal_id: journalId,
        receivable_account_id: cardAccountId,
        is_cash_count: false,
        is_active: true,
      },
    });
    expect(pmCardRes.statusCode, pmCardRes.body).toBe(201);
    const pmCardId = (pmCardRes.json() as { data: { id: string } }).data.id;

    const cfgRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_config",
      headers: dataHeaders(),
      payload: {
        name: "Main Register",
        code: "REG-1",
        warehouse_id: warehouseId,
        operation_type_id: deliveryOpType?.id ?? null,
        journal_id: journalId,
        sales_account_id: salesAccountId,
        tax_account_id: taxAccountId,
        tax_included: false,
        is_active: true,
      },
    });
    expect(cfgRes.statusCode, cfgRes.body).toBe(201);
    const configId = (cfgRes.json() as { data: { id: string } }).data.id;

    // Create POS session in initial "opening" state, then transition to "open"
    const sessRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_session",
      headers: dataHeaders(),
      payload: {
        name: "POS-SESS-001",
        cashier_name: "Nadia",
        status: "opening",
        config_id: configId,
        opening_cash: "200.00",
        cash_in_total: "50.00",
        cash_out_total: "20.00",
      },
    });
    expect(sessRes.statusCode, sessRes.body).toBe(201);
    sessionId = (sessRes.json() as { data: { id: string } }).data.id;

    const openSessRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_session/${sessionId}/transitions/open_session`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(openSessRes.statusCode, openSessRes.body).toBe(200);

    // Create draft POS order: subtotal 100.00 + tax 14.00 = total 114.00
    const orderRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_order",
      headers: dataHeaders(),
      payload: {
        session_id: sessionId,
        config_id: configId,
        status: "draft",
        payment_method: "cash",
        subtotal: "100.00",
        discount_amount: "0.00",
        tax_amount: "14.00",
        total: "114.00",
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(201);
    orderId = (orderRes.json() as { data: { id: string } }).data.id;

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/pos/pos_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: orderId,
        product_id: salesProductId,
        catalog_product_id: catalogProductId,
        pos_category_id: posCategoryId,
        description: "Coffee Beans 1kg",
        quantity: 2,
        unit_price: "50.00",
        discount_pct: "0.00",
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);

    // 1. Reject insufficient payment
    const shortPayRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_order/${orderId}/actions/complete_pos_order`,
      headers: dataHeaders(),
      payload: {
        payload: {
          payments: [{ paymentType: "cash", amount: "50.00", paymentMethodId: pmCashId }],
        },
      },
    });
    expect(shortPayRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(shortPayRes.body).toContain("INSUFFICIENT_PAYMENT");

    // 2. Complete order with split Cash (70.00) + Card (50.00) = 120.00 -> changeDue 6.00
    const completeRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_order/${orderId}/actions/complete_pos_order`,
      headers: dataHeaders(),
      payload: {
        payload: {
          payments: [
            { paymentType: "cash", amount: "70.00", paymentMethodId: pmCashId },
            {
              paymentType: "card",
              amount: "50.00",
              paymentMethodId: pmCardId,
              reference: "VISA-1234",
            },
          ],
        },
      },
    });
    expect(completeRes.statusCode, completeRes.body).toBe(200);
    const completeResult = ActionExecuteResponseSchema.parse(completeRes.json()).result as {
      orderId: string;
      status: string;
      amountTendered: string;
      changeDue: string;
      isSplitPayment: boolean;
      paymentIds: string[];
      pickingId: string | null;
    };
    expect(completeResult.orderId).toBe(orderId);
    expect(completeResult.status).toBe("paid");
    expect(completeResult.amountTendered).toBe("120.00");
    expect(completeResult.changeDue).toBe("6.00");
    expect(completeResult.isSplitPayment).toBe(true);
    expect(completeResult.paymentIds).toHaveLength(2);
    expect(completeResult.pickingId).toBeTruthy();

    // Verify pos_payment rows recorded
    const paymentsRes = await app.inject({
      method: "GET",
      url: "/data/pos/pos_payment?limit=20",
      headers: dataHeaders(),
    });
    expect(paymentsRes.statusCode, paymentsRes.body).toBe(200);
    const payments = (
      paymentsRes.json() as {
        data: Array<{ order_id: string; payment_type: string; amount: string }>;
      }
    ).data.filter((p) => p.order_id === orderId);
    expect(payments).toHaveLength(2);
    expect(payments.find((p) => p.payment_type === "cash")?.amount).toBe("70.00");
    expect(payments.find((p) => p.payment_type === "card")?.amount).toBe("50.00");

    // Verify done inventory.stock_picking created
    const pickingRes = await app.inject({
      method: "GET",
      url: `/data/inventory/stock_picking/${completeResult.pickingId}`,
      headers: dataHeaders(),
    });
    expect(pickingRes.statusCode, pickingRes.body).toBe(200);
    expect((pickingRes.json() as { data: { status: string } }).data.status).toBe("done");

    // Verify stock_quant decremented from 10.0000 -> 8.0000
    const quantsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_quant?limit=20",
      headers: dataHeaders(),
    });
    expect(quantsRes.statusCode, quantsRes.body).toBe(200);
    const quant = (
      quantsRes.json() as {
        data: Array<{ product_id: string; location_id: string; quantity: string }>;
      }
    ).data.find((q) => q.product_id === catalogProductId && q.location_id === internalLocationId);
    expect(quant?.quantity).toBe("8.0000");

    // 3. Guard against double payment
    const doublePayRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_order/${orderId}/actions/complete_pos_order`,
      headers: dataHeaders(),
      payload: {
        payload: {
          payments: [{ paymentType: "cash", amount: "114.00", paymentMethodId: pmCashId }],
        },
      },
    });
    expect(doublePayRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(doublePayRes.body).toMatch(/ALREADY_PAID|PERMISSION_DENIED/);
  }, 60_000);

  it("D389: close_pos_session computes cash/card totals & drawer variance, auto-posts a balanced accounting.journal_entry + journal_line rows, links journal_entry_id, and guards against double close (ALREADY_CLOSED)", async () => {
    const closeRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_session/${sessionId}/actions/close_pos_session`,
      headers: dataHeaders(),
      payload: {
        payload: {
          closingCash: "290.00",
        },
      },
    });
    expect(closeRes.statusCode, closeRes.body).toBe(200);
    const closeResult = ActionExecuteResponseSchema.parse(closeRes.json()).result as {
      sessionId: string;
      status: string;
      totalSales: string;
      totalTax: string;
      cashSales: string;
      cardSales: string;
      expectedCash: string;
      closingCash: string;
      cashDifference: string;
      journalEntryId: string | null;
    };

    expect(closeResult.sessionId).toBe(sessionId);
    expect(closeResult.status).toBe("closed");
    expect(closeResult.totalSales).toBe("114.00");
    expect(closeResult.totalTax).toBe("14.00");
    expect(closeResult.cashSales).toBe("64.00");
    expect(closeResult.cardSales).toBe("50.00");
    expect(closeResult.expectedCash).toBe("294.00");
    expect(closeResult.closingCash).toBe("290.00");
    expect(closeResult.cashDifference).toBe("-4.00");
    expect(closeResult.journalEntryId).toBeTruthy();

    // Verify pos_session linked journal_entry_id
    const sessCheckRes = await app.inject({
      method: "GET",
      url: `/data/pos/pos_session/${sessionId}`,
      headers: dataHeaders(),
    });
    expect(sessCheckRes.statusCode, sessCheckRes.body).toBe(200);
    const sessCheck = (
      sessCheckRes.json() as {
        data: { status: string; journal_entry_id: string | null };
      }
    ).data;
    expect(sessCheck.status).toBe("closed");
    expect(sessCheck.journal_entry_id).toBe(closeResult.journalEntryId);

    // Verify balanced accounting.journal_entry
    const jeRes = await app.inject({
      method: "GET",
      url: `/data/accounting/journal_entry/${closeResult.journalEntryId}`,
      headers: dataHeaders(),
    });
    expect(jeRes.statusCode, jeRes.body).toBe(200);
    const jeData = (
      jeRes.json() as {
        data: { status: string; total_debit: string; total_credit: string };
      }
    ).data;
    expect(jeData.status).toBe("posted");
    expect(jeData.total_debit).toBe("114.00");
    expect(jeData.total_credit).toBe("114.00");

    // Verify journal_line rows
    const linesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/journal_line?limit=50",
      headers: dataHeaders(),
    });
    expect(linesRes.statusCode, linesRes.body).toBe(200);
    const jeLines = (
      linesRes.json() as {
        data: Array<{
          entry_id: string;
          account_id: string;
          debit: string;
          credit: string;
        }>;
      }
    ).data.filter((l) => l.entry_id === closeResult.journalEntryId);
    expect(jeLines).toHaveLength(4);
    expect(jeLines.find((l) => l.account_id === cashAccountId)?.debit).toBe("64.00");
    expect(jeLines.find((l) => l.account_id === cardAccountId)?.debit).toBe("50.00");
    expect(jeLines.find((l) => l.account_id === salesAccountId)?.credit).toBe("100.00");
    expect(jeLines.find((l) => l.account_id === taxAccountId)?.credit).toBe("14.00");

    // Guard against double close
    const doubleCloseRes = await app.inject({
      method: "POST",
      url: `/data/pos/pos_session/${sessionId}/actions/close_pos_session`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(doubleCloseRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(doubleCloseRes.body).toMatch(/ALREADY_CLOSED|PERMISSION_DENIED/);
  }, 30_000);

  it("D390: upgraded pos_register and session_summary TSX views compile cleanly (sm.ui.h, mount(PosRegisterApp, zero dangerouslySetInnerHTML/innerHTML), and validate-smapp.mjs passes on all 9 bundled starter apps", async () => {
    const posRegisterRow = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name", "mount_mode", "full_screen", "source_ts", "compiled_js"])
      .where("app_id", "=", posAppId)
      .where("api_name", "=", "pos_register")
      .executeTakeFirstOrThrow();

    expect(posRegisterRow.mount_mode).toBe("page");
    expect(posRegisterRow.full_screen).toBe(true);
    const regCompiled = await compileCustomViewTs(posRegisterRow.source_ts ?? "");
    expect(regCompiled).toContain("sm.ui.h");
    expect(regCompiled).toContain("mount(PosRegisterApp");
    expect(posRegisterRow.source_ts ?? "").not.toContain("dangerouslySetInnerHTML");
    expect(posRegisterRow.source_ts ?? "").not.toContain("innerHTML");
    expect(regCompiled).not.toContain("dangerouslySetInnerHTML");
    expect(regCompiled).not.toContain("innerHTML");

    const sessionSummaryRow = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name", "mount_mode", "target_model_api_name", "source_ts", "compiled_js"])
      .where("app_id", "=", posAppId)
      .where("api_name", "=", "session_summary")
      .executeTakeFirstOrThrow();

    expect(sessionSummaryRow.mount_mode).toBe("form_widget");
    expect(sessionSummaryRow.target_model_api_name).toBe("pos_session");
    const sumCompiled = await compileCustomViewTs(sessionSummaryRow.source_ts ?? "");
    expect(sumCompiled).toContain("sm.ui.h");
    expect(sessionSummaryRow.source_ts ?? "").not.toContain("dangerouslySetInnerHTML");
    expect(sessionSummaryRow.source_ts ?? "").not.toContain("innerHTML");
    expect(sumCompiled).not.toContain("dangerouslySetInnerHTML");
    expect(sumCompiled).not.toContain("innerHTML");

    const validatorScript = resolve(REPO_ROOT, "skills/silver-and-moon/scripts/validate-smapp.mjs");
    const smappFiles = [
      "accounting",
      "contacts",
      "crm",
      "inventory",
      "manufacturing",
      "pos",
      "products",
      "purchase",
      "sales",
    ].map((name) => resolve(REPO_ROOT, `starter-apps/${name}-${PLATFORM_VERSION}.smapp`));

    const output = execFileSync(process.execPath, [validatorScript, ...smappFiles], {
      encoding: "utf8",
    });
    expect(output.match(/^OK /gm)?.length).toBe(9);
    expect(output).toContain(
      "Topological install order: contacts -> products -> sales -> accounting -> crm -> inventory -> manufacturing -> pos -> purchase",
    );
  }, 30_000);
});
