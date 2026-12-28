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
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { getStarterAppPackage } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const APP_ORIGIN = "http://localhost:5173";
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const PURCHASE_MODELS = [
  "vendor_pricelist",
  "purchase_order",
  "purchase_order_line",
  "purchase_agreement",
  "purchase_agreement_line",
];

const PURCHASE_SCRIPTS = [
  "purchase_pricing_lib",
  "po_before_create",
  "agreement_before_create",
  "confirm_purchase_order",
  "sync_po_receipts",
  "create_vendor_bill",
  "create_rfq_from_agreement",
];

describe("M72 Starter Apps: Purchase, Vendor Pricelists & 3-Way Match Gate (D368–D373)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let productsAppId: string;
  let purchaseAppId: string;

  let vendorId: string;
  let productId: string;
  let uomId: string;
  let vatTaxId: string;
  let warehouseId: string;
  let receiptsOpTypeId: string;

  let primaryPoId: string;
  let primaryPoName: string;
  let primaryPoLineId: string;
  let primaryPickingId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m72@example.com",
      displayName: "Admin M72",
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
      payload: { email: "admin-m72@example.com", password: "Password123!" },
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

  it("D368: purchase installs cleanly after contacts -> products -> sales -> accounting -> inventory and extends products.product", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));
    const purchasePkg = SmappPackageSchema.parse(getStarterAppPackage("purchase"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    const productsInstall = await applyAppPackage(db, {
      package: productsPkg,
      applyPermissions: true,
    });
    productsAppId = productsInstall.install.appId;

    await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });
    await applyAppPackage(db, { package: inventoryPkg, applyPermissions: true });

    const purchaseInstall = await applyAppPackage(db, {
      package: purchasePkg,
      applyPermissions: true,
    });
    expect(purchaseInstall.install.appApiName).toBe("purchase");
    purchaseAppId = purchaseInstall.install.appId;

    const modelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", purchaseAppId)
      .execute();
    const modelNames = new Set(modelRows.map((m) => m.api_name));
    for (const name of PURCHASE_MODELS) {
      expect(modelNames.has(name), `missing purchase model ${name}`).toBe(true);
    }

    const scriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", purchaseAppId)
      .execute();
    const scriptNames = new Set(scriptRows.map((s) => s.name));
    for (const name of PURCHASE_SCRIPTS) {
      expect(scriptNames.has(name), `missing purchase script ${name}`).toBe(true);
    }

    const productModel = await db
      .selectFrom("_sys_models")
      .select(["id", "settings"])
      .where("app_id", "=", productsAppId)
      .where("api_name", "=", "product")
      .executeTakeFirstOrThrow();
    const productFields = await db
      .selectFrom("_sys_fields")
      .select(["api_name"])
      .where("model_id", "=", productModel.id)
      .execute();
    const productFieldNames = new Set(productFields.map((f) => f.api_name));
    for (const extField of [
      "purchase_tax_id",
      "purchase_control_policy",
      "purchase_description",
      "purchase_ok",
    ]) {
      expect(
        productFieldNames.has(extField),
        `missing products.product extension field ${extField}`,
      ).toBe(true);
    }

    const settings = productModel.settings as {
      statButtons?: Array<{ appApiName?: string; modelApiName?: string }>;
    };
    const statTargets = (settings.statButtons ?? []).map(
      (b) => `${b.appApiName ?? ""}.${b.modelApiName ?? ""}`,
    );
    expect(statTargets).toContain("purchase.vendor_pricelist");
    expect(statTargets).toContain("purchase.purchase_order_line");
  }, 60_000);

  it("D369: purchase_pricing_lib computes exact BigInt scaled-decimal line totals, vendor pricelist matching, and 3-way match evaluation", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: purchaseAppId,
        name: "m72_pricing_probe",
        label: "M72 Pricing Probe",
        trigger: "action",
        sourceTs: [
          'import { computeLineAmounts, selectBestVendorPrice, evaluateThreeWayMatch } from "lib:purchase_pricing_lib";',
          'const excl = computeLineAmounts({ qty: "10.0000", unit_price: "25.5000", discount_pct: "10.00", tax_amount_type: "percent", tax_amount: "14.0000", tax_price_include: false });',
          'const incl = computeLineAmounts({ qty: "2.0000", unit_price: "114.0000", discount_pct: "0.00", tax_amount_type: "percent", tax_amount: "14.0000", tax_price_include: true });',
          "const bestPrice = selectBestVendorPrice([",
          '  { id: "p1", vendor_id: "v1", min_qty: "1", price: "100.0000", sequence: 10, is_active: true },',
          '  { id: "p2", vendor_id: "v1", min_qty: "5", price: "85.0000", sequence: 10, is_active: true },',
          '  { id: "p3", vendor_id: "v1", min_qty: "1", price: "70.0000", sequence: 10, is_active: false },',
          '  { id: "p4", vendor_id: "v1", min_qty: "1", price: "90.0000", sequence: 20, is_active: true },',
          '], "10", "2026-12-26", "v1");',
          'const matchPending = evaluateThreeWayMatch([{ qty_ordered: "10", qty_received: "0", qty_billed: "0", control_policy: "received" }]);',
          'const matchOk = evaluateThreeWayMatch([{ qty_ordered: "10", qty_received: "10", qty_billed: "10", control_policy: "received" }]);',
          'const matchException = evaluateThreeWayMatch([{ qty_ordered: "10", qty_received: "4", qty_billed: "6", control_policy: "received" }]);',
          "return { excl, incl, bestPriceId: bestPrice?.id ?? null, matchPending, matchOk, matchException };",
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
      excl: {
        subtotal: "229.50",
        tax_amount: "32.13",
        line_total: "261.63",
      },
      incl: {
        subtotal: "200.00",
        tax_amount: "28.00",
        line_total: "228.00",
      },
      bestPriceId: "p2",
      matchPending: "pending",
      matchOk: "ok",
      matchException: "exception",
    });
  }, 30_000);

  it("D370: confirm_purchase_order enforces approval_threshold (to_approve), transitions to purchase on approval, and auto-creates an Incoming Receipt", async () => {
    const accountRes = await app.inject({
      method: "POST",
      url: "/data/contacts/company_account",
      headers: dataHeaders(),
      payload: {
        name: "Nile Steel Suppliers",
        industry: "manufacturing",
        tier: "enterprise",
        tax_registration_number: "123-456-789",
      },
    });
    expect(accountRes.statusCode, accountRes.body).toBe(201);
    const companyAccountId = (accountRes.json() as { data: { id: string } }).data.id;

    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: {
        full_name: "Tarek Mansour",
        email: "ap@nilesteel.example",
        account_id: companyAccountId,
      },
    });
    expect(contactRes.statusCode, contactRes.body).toBe(201);

    const vendorRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner",
      headers: dataHeaders(),
      payload: {
        company_type: "company",
        name: "Nile Steel Suppliers",
        email: "ap@nilesteel.example",
      },
    });
    expect(vendorRes.statusCode, vendorRes.body).toBe(201);
    vendorId = (vendorRes.json() as { data: { id: string } }).data.id;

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
    uomId = (uomRes.json() as { data: { id: string } }).data.id;

    const prodCatRes = await app.inject({
      method: "POST",
      url: "/data/products/product_category",
      headers: dataHeaders(),
      payload: { name: "Raw Materials", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    const prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const taxRes = await app.inject({
      method: "POST",
      url: "/data/accounting/tax",
      headers: dataHeaders(),
      payload: {
        name: "Purchase VAT 14%",
        tax_type: "purchase",
        amount_type: "percent",
        amount: "14.0000",
        price_include: false,
      },
    });
    expect(taxRes.statusCode, taxRes.body).toBe(201);
    vatTaxId = (taxRes.json() as { data: { id: string } }).data.id;

    const prodRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Steel Sheet 2mm",
        default_code: "SHEET-2MM",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "150.00",
        standard_cost: "100.00",
        valuation_method: "avco",
        tracking_mode: "none",
        purchase_ok: true,
        purchase_control_policy: "received",
        purchase_tax_id: vatTaxId,
      },
    });
    expect(prodRes.statusCode, prodRes.body).toBe(201);
    productId = (prodRes.json() as { data: { id: string } }).data.id;

    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: dataHeaders(),
      payload: {
        code: "WH",
        name: "Main Warehouse",
        city: "Cairo",
        is_active: true,
        reception_steps: "1_step",
        delivery_steps: "1_step",
        buy_to_resupply: true,
        manufacture_to_resupply: false,
      },
    });
    expect(whRes.statusCode, whRes.body).toBe(201);
    warehouseId = (whRes.json() as { data: { id: string } }).data.id;

    const initWhRes = await app.inject({
      method: "POST",
      url: `/data/inventory/warehouse/${warehouseId}/actions/initialize_warehouse`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(initWhRes.statusCode, initWhRes.body).toBe(200);
    const initWhResult = ActionExecuteResponseSchema.parse(initWhRes.json()).result as {
      operationTypes: Record<string, string>;
    };
    receiptsOpTypeId = initWhResult.operationTypes.receipts ?? "";
    expect(receiptsOpTypeId.length).toBeGreaterThan(0);

    // Create PO with approval_threshold = 500.00 (order total will be 1140.00)
    const poRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order",
      headers: dataHeaders(),
      payload: {
        vendor_id: vendorId,
        warehouse_id: warehouseId,
        operation_type_id: receiptsOpTypeId,
        order_date: "2026-12-26",
        date_planned: "2026-12-30",
        approval_threshold: "500.00",
      },
    });
    expect(poRes.statusCode, poRes.body).toBe(201);
    const poData = (poRes.json() as { data: { id: string; name: string } }).data;
    primaryPoId = poData.id;
    primaryPoName = poData.name;
    expect(primaryPoName).toMatch(/^PO-/);

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: primaryPoId,
        product_id: productId,
        uom_id: uomId,
        tax_id: vatTaxId,
        description: "Steel Sheet 2mm",
        qty_ordered: "10.0000",
        unit_price: "100.0000",
        discount_pct: "0.00",
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);
    primaryPoLineId = (lineRes.json() as { data: { id: string } }).data.id;

    // First confirm exceeds threshold -> routed to to_approve
    const firstConfirmRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/confirm_purchase_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(firstConfirmRes.statusCode, firstConfirmRes.body).toBe(200);
    const firstConfirmResult = ActionExecuteResponseSchema.parse(firstConfirmRes.json()).result as {
      status: string;
      amount_total: string;
    };
    expect(firstConfirmResult.status).toBe("to_approve");
    expect(firstConfirmResult.amount_total).toBe("1140.00");

    // Second confirm approves (status is now to_approve) -> transitions to purchase & creates receipt
    const approveConfirmRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/confirm_purchase_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(approveConfirmRes.statusCode, approveConfirmRes.body).toBe(200);
    const approveResult = ActionExecuteResponseSchema.parse(approveConfirmRes.json()).result as {
      status: string;
      picking_id: string;
      amount_untaxed: string;
      amount_tax: string;
      amount_total: string;
    };
    expect(approveResult.status).toBe("purchase");
    expect(approveResult.picking_id.length).toBeGreaterThan(0);
    expect(approveResult.amount_untaxed).toBe("1000.00");
    expect(approveResult.amount_tax).toBe("140.00");
    expect(approveResult.amount_total).toBe("1140.00");
    primaryPickingId = approveResult.picking_id;

    const pickingRes = await app.inject({
      method: "GET",
      url: `/data/inventory/stock_picking/${primaryPickingId}`,
      headers: dataHeaders(),
    });
    expect(pickingRes.statusCode, pickingRes.body).toBe(200);
    const picking = (pickingRes.json() as { data: { origin: string; status: string } }).data;
    expect(picking.origin).toBe(primaryPoName);
    expect(picking.status).toBe("ready");

    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    expect(movesRes.statusCode, movesRes.body).toBe(200);
    const moves = (
      movesRes.json() as {
        data: Array<{ picking_id: string | null; qty_demand: string; move_type: string }>;
      }
    ).data.filter((m) => m.picking_id === primaryPickingId);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.move_type).toBe("receipt");
    expect(moves[0]?.qty_demand).toBe("10.0000");
  }, 30_000);

  it("D371: sync_po_receipts reconciles validated inventory.stock_picking moves onto purchase_order_line.qty_received (pending -> partial -> full)", async () => {
    // 1. Before any receipt validation -> pending
    const syncPendingRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/sync_po_receipts`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(syncPendingRes.statusCode, syncPendingRes.body).toBe(200);
    expect(
      (
        ActionExecuteResponseSchema.parse(syncPendingRes.json()).result as {
          receipt_status: string;
        }
      ).receipt_status,
    ).toBe("pending");

    // 2. Partial receipt: receive 4 of 10 -> creates backorder for remaining 6
    const allMovesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    const firstMove = (
      allMovesRes.json() as {
        data: Array<{ id: string; picking_id: string | null; updatedAt: string }>;
      }
    ).data.find((m) => m.picking_id === primaryPickingId);
    expect(firstMove).toBeDefined();

    const patchFirstMoveRes = await app.inject({
      method: "PATCH",
      url: `/data/inventory/stock_move/${firstMove?.id ?? ""}`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${firstMove?.updatedAt ?? ""}"`,
      },
      payload: { qty_done: "4.0000" },
    });
    expect(patchFirstMoveRes.statusCode, patchFirstMoveRes.body).toBe(200);

    const valPartialRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${primaryPickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: { payload: { autoFillDone: false, backorderDecision: "create_backorder" } },
    });
    expect(valPartialRes.statusCode, valPartialRes.body).toBe(200);
    const valPartialResult = ActionExecuteResponseSchema.parse(valPartialRes.json()).result as {
      backorderId: string | null;
    };
    expect(valPartialResult.backorderId).toBeTruthy();

    const syncPartialRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/sync_po_receipts`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(syncPartialRes.statusCode, syncPartialRes.body).toBe(200);
    expect(
      (
        ActionExecuteResponseSchema.parse(syncPartialRes.json()).result as {
          receipt_status: string;
        }
      ).receipt_status,
    ).toBe("partial");

    const linePartialRes = await app.inject({
      method: "GET",
      url: `/data/purchase/purchase_order_line/${primaryPoLineId}`,
      headers: dataHeaders(),
    });
    expect((linePartialRes.json() as { data: { qty_received: string } }).data.qty_received).toBe(
      "4.0000",
    );

    // 3. Receive remaining 6 on the backorder picking -> full
    const backorderId = valPartialResult.backorderId ?? "";
    const boMovesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    const boMove = (
      boMovesRes.json() as {
        data: Array<{ id: string; picking_id: string | null; updatedAt: string }>;
      }
    ).data.find((m) => m.picking_id === backorderId);
    expect(boMove).toBeDefined();

    const patchBoMoveRes = await app.inject({
      method: "PATCH",
      url: `/data/inventory/stock_move/${boMove?.id ?? ""}`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${boMove?.updatedAt ?? ""}"`,
      },
      payload: { qty_done: "6.0000" },
    });
    expect(patchBoMoveRes.statusCode, patchBoMoveRes.body).toBe(200);

    const valBoRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${backorderId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: { payload: { autoFillDone: false } },
    });
    expect(valBoRes.statusCode, valBoRes.body).toBe(200);

    const syncFullRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/sync_po_receipts`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(syncFullRes.statusCode, syncFullRes.body).toBe(200);
    expect(
      (
        ActionExecuteResponseSchema.parse(syncFullRes.json()).result as {
          receipt_status: string;
        }
      ).receipt_status,
    ).toBe("full");

    const lineFullRes = await app.inject({
      method: "GET",
      url: `/data/purchase/purchase_order_line/${primaryPoLineId}`,
      headers: dataHeaders(),
    });
    expect((lineFullRes.json() as { data: { qty_received: string } }).data.qty_received).toBe(
      "10.0000",
    );
  }, 30_000);

  it("D372: create_vendor_bill enforces 3-Way Matching Guard (THREE_WAY_MATCH_BLOCKED), creates accounting.invoice (in_invoice) + lines once received, and updates billing_status + three_way_match", async () => {
    // 1. Unreceived PO with control_policy="received" -> blocked with THREE_WAY_MATCH_BLOCKED
    const unrecPoRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order",
      headers: dataHeaders(),
      payload: {
        vendor_id: vendorId,
        warehouse_id: warehouseId,
        order_date: "2026-12-26",
      },
    });
    expect(unrecPoRes.statusCode, unrecPoRes.body).toBe(201);
    const unrecPoId = (unrecPoRes.json() as { data: { id: string } }).data.id;

    const unrecLineRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: unrecPoId,
        product_id: productId,
        description: "Unreceived steel",
        qty_ordered: "5.0000",
        unit_price: "100.0000",
      },
    });
    expect(unrecLineRes.statusCode, unrecLineRes.body).toBe(201);

    const blockedBillRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${unrecPoId}/actions/create_vendor_bill`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(blockedBillRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(blockedBillRes.body).toContain("THREE_WAY_MATCH_BLOCKED");

    // 2. Fully received primaryPoId -> creates draft in_invoice + invoice_line and marks billed + ok
    const billRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_order/${primaryPoId}/actions/create_vendor_bill`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(billRes.statusCode, billRes.body).toBe(200);
    const billResult = ActionExecuteResponseSchema.parse(billRes.json()).result as {
      invoice_id: string;
      billing_status: string;
      three_way_match: string;
      subtotal: string;
    };
    expect(billResult.billing_status).toBe("billed");
    expect(billResult.three_way_match).toBe("ok");
    expect(billResult.subtotal).toBe("1000.00");

    const invRes = await app.inject({
      method: "GET",
      url: `/data/accounting/invoice/${billResult.invoice_id}`,
      headers: dataHeaders(),
    });
    expect(invRes.statusCode, invRes.body).toBe(200);
    const inv = (
      invRes.json() as {
        data: { invoice_type: string; status: string; subtotal: string; tax_rate: string };
      }
    ).data;
    expect(inv.invoice_type).toBe("in_invoice");
    expect(inv.status).toBe("draft");
    expect(inv.subtotal).toBe("1000.00");
    expect(inv.tax_rate).toBe("14.00");

    const invLinesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/invoice_line?limit=50",
      headers: dataHeaders(),
    });
    expect(invLinesRes.statusCode, invLinesRes.body).toBe(200);
    const invLines = (
      invLinesRes.json() as {
        data: Array<{ invoice_id: string; product_id: string; quantity: string; subtotal: string }>;
      }
    ).data.filter((l) => l.invoice_id === billResult.invoice_id);
    expect(invLines).toHaveLength(1);
    expect(invLines[0]?.product_id).toBe(productId);
    expect(invLines[0]?.quantity).toBe("10.0000");
    expect(invLines[0]?.subtotal).toBe("1000.00");
  }, 30_000);

  it("D373: create_rfq_from_agreement generates draft purchase_order + lines from ongoing purchase_agreement, and all 7 starter apps pass validate-smapp.mjs", async () => {
    const agRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_agreement",
      headers: dataHeaders(),
      payload: {
        agreement_type: "blanket_order",
        vendor_id: vendorId,
        date_start: "2026-12-01",
        date_end: "2027-06-30",
        currency_code: "EGP",
      },
    });
    expect(agRes.statusCode, agRes.body).toBe(201);
    const agData = (agRes.json() as { data: { id: string; updatedAt: string; name: string } }).data;
    expect(agData.name).toMatch(/^PA-/);

    const agLineRes = await app.inject({
      method: "POST",
      url: "/data/purchase/purchase_agreement_line",
      headers: dataHeaders(),
      payload: {
        agreement_id: agData.id,
        product_id: productId,
        uom_id: uomId,
        qty_target: "50.0000",
        unit_price: "80.0000",
      },
    });
    expect(agLineRes.statusCode, agLineRes.body).toBe(201);

    // Transition agreement from draft -> ongoing
    const confirmAgRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_agreement/${agData.id}/transitions/confirm_agreement`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${agData.updatedAt}"`,
      },
      payload: {},
    });
    expect(confirmAgRes.statusCode, confirmAgRes.body).toBe(200);

    const rfqRes = await app.inject({
      method: "POST",
      url: `/data/purchase/purchase_agreement/${agData.id}/actions/create_rfq_from_agreement`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(rfqRes.statusCode, rfqRes.body).toBe(200);
    const rfqResult = ActionExecuteResponseSchema.parse(rfqRes.json()).result as {
      purchase_order_id: string;
      line_count: number;
    };
    expect(rfqResult.line_count).toBe(1);

    const generatedPoRes = await app.inject({
      method: "GET",
      url: `/data/purchase/purchase_order/${rfqResult.purchase_order_id}`,
      headers: dataHeaders(),
    });
    expect(generatedPoRes.statusCode, generatedPoRes.body).toBe(200);
    const generatedPo = (
      generatedPoRes.json() as {
        data: { status: string; agreement_id: string | null; vendor_id: string };
      }
    ).data;
    expect(generatedPo.status).toBe("draft");
    expect(generatedPo.agreement_id).toBe(agData.id);
    expect(generatedPo.vendor_id).toBe(vendorId);

    const generatedLinesRes = await app.inject({
      method: "GET",
      url: "/data/purchase/purchase_order_line?limit=50",
      headers: dataHeaders(),
    });
    const generatedLines = (
      generatedLinesRes.json() as {
        data: Array<{ order_id: string; qty_ordered: string; unit_price: string }>;
      }
    ).data.filter((l) => l.order_id === rfqResult.purchase_order_id);
    expect(generatedLines).toHaveLength(1);
    expect(generatedLines[0]?.qty_ordered).toBe("50.0000");
    expect(generatedLines[0]?.unit_price).toBe("80.0000");

    // Validate all 7 bundled starter apps with validate-smapp.mjs
    const validatorScript = resolve(REPO_ROOT, "skills/silver-and-moon/scripts/validate-smapp.mjs");
    const starterNames = [
      "accounting",
      "contacts",
      "inventory",
      "pos",
      "products",
      "purchase",
      "sales",
    ];
    const smappFiles = starterNames.map((name) =>
      resolve(REPO_ROOT, "starter-apps", `${name}-${PLATFORM_VERSION}.smapp`),
    );

    const output = execFileSync(process.execPath, [validatorScript, ...smappFiles], {
      encoding: "utf8",
    });
    for (const name of starterNames) {
      expect(output).toContain(`${name}@${PLATFORM_VERSION}`);
    }
    expect(output.match(/^OK /gm)?.length).toBe(7);
  }, 30_000);
});
