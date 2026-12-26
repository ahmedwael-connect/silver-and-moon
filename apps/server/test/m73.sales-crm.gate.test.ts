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

const SALES_MODELS = [
  "product",
  "sales_order",
  "sales_order_line",
  "sales_team",
  "pricelist",
  "pricelist_item",
];

const SALES_SCRIPTS = [
  "duplicate_sales_order",
  "open_apply_discount_wizard",
  "sales_order_before_create",
  "sales_order_before_update",
  "sales_order_field_change",
  "submit_apply_discount_wizard",
  "summarize_order_v4",
  "sales_pricelist_lib",
  "confirm_sales_order",
  "create_customer_invoice",
];

const CRM_MODELS = ["crm_stage", "crm_tag", "crm_lost_reason", "crm_source", "crm_lead"];

const CRM_SCRIPTS = [
  "seed_crm_defaults",
  "convert_lead_to_quotation",
  "mark_lead_won",
  "mark_lead_lost",
];

describe("M73 Starter Apps: Sales Pricelists, Invoicing & CRM Pipeline Gate (D374–D379)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let salesAppId: string;
  let crmAppId: string;

  let companyAccountId: string;
  let contactId: string;
  let partnerId: string;
  let uomId: string;
  let catalogProductId: string;
  let legacyProductId: string;
  let warehouseId: string;
  let salesTeamId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m73@example.com",
      displayName: "Admin M73",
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
      payload: { email: "admin-m73@example.com", password: "Password123!" },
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

  it("D374: sales installs cleanly with zero circular deps (preserving legacy models/scripts/workflows) and crm installs cleanly after contacts -> sales with all 5 models & Kanban workflow", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const crmPkg = SmappPackageSchema.parse(getStarterAppPackage("crm"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: productsPkg, applyPermissions: true });
    const salesInstall = await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    expect(salesInstall.install.appApiName).toBe("sales");
    salesAppId = salesInstall.install.appId;

    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });
    const crmInstall = await applyAppPackage(db, { package: crmPkg, applyPermissions: true });
    expect(crmInstall.install.appApiName).toBe("crm");
    crmAppId = crmInstall.install.appId;

    await applyAppPackage(db, { package: inventoryPkg, applyPermissions: true });

    // Verify sales models & scripts (legacy + M73)
    const salesModelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", salesAppId)
      .execute();
    const salesModelNames = new Set(salesModelRows.map((m) => m.api_name));
    for (const name of SALES_MODELS) {
      expect(salesModelNames.has(name), `missing sales model ${name}`).toBe(true);
    }

    const salesScriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", salesAppId)
      .execute();
    const salesScriptNames = new Set(salesScriptRows.map((s) => s.name));
    for (const name of SALES_SCRIPTS) {
      expect(salesScriptNames.has(name), `missing sales script ${name}`).toBe(true);
    }

    const salesWorkflow = await db
      .selectFrom("_sys_workflows")
      .innerJoin("_sys_fields", "_sys_fields.id", "_sys_workflows.field_id")
      .select(["_sys_fields.api_name as field_api_name", "_sys_workflows.initial_state"])
      .where("_sys_workflows.app_id", "=", salesAppId)
      .where("_sys_fields.api_name", "=", "status")
      .executeTakeFirst();
    expect(salesWorkflow?.field_api_name).toBe("status");
    expect(salesWorkflow?.initial_state).toBe("draft");

    // Verify crm models, scripts, and Kanban workflow
    const crmModelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", crmAppId)
      .execute();
    const crmModelNames = new Set(crmModelRows.map((m) => m.api_name));
    for (const name of CRM_MODELS) {
      expect(crmModelNames.has(name), `missing crm model ${name}`).toBe(true);
    }

    const crmScriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", crmAppId)
      .execute();
    const crmScriptNames = new Set(crmScriptRows.map((s) => s.name));
    for (const name of CRM_SCRIPTS) {
      expect(crmScriptNames.has(name), `missing crm script ${name}`).toBe(true);
    }

    const crmLeadModel = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", crmAppId)
      .where("api_name", "=", "crm_lead")
      .executeTakeFirstOrThrow();
    const crmWorkflow = await db
      .selectFrom("_sys_workflows")
      .innerJoin("_sys_fields", "_sys_fields.id", "_sys_workflows.field_id")
      .select([
        "_sys_fields.api_name as field_api_name",
        "_sys_workflows.initial_state",
        "_sys_workflows.locked_states",
      ])
      .where("_sys_workflows.app_id", "=", crmAppId)
      .where("_sys_workflows.model_id", "=", crmLeadModel.id)
      .executeTakeFirst();
    expect(crmWorkflow?.field_api_name).toBe("stage_key");
    expect(crmWorkflow?.initial_state).toBe("new");
    expect(crmWorkflow?.locked_states).toEqual(["won", "lost"]);
  }, 60_000);

  it("D375: sales_pricelist_lib computes exact BigInt scaled-decimal pricelist prices (fixed, percentage, formula, min_qty, specificity) and invoicing quantities (ordered vs delivered)", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: salesAppId,
        name: "m73_pricelist_probe",
        label: "M73 Pricelist Probe",
        trigger: "action",
        sourceTs: [
          'import { computePricelistPrice, computeSalesInvoicingQty } from "lib:sales_pricelist_lib";',
          "const rules = [",
          '  { id: "r_global", applied_on: "global", compute_price: "percentage", percent_discount: "5.00", min_qty: "1", sequence: 10 },',
          '  { id: "r_cat", applied_on: "category", category_id: "cat1", compute_price: "percentage", percent_discount: "10.00", min_qty: "1", sequence: 10 },',
          '  { id: "r_prod_fixed", applied_on: "product", product_id: "prod1", compute_price: "fixed", fixed_price: "80.0000", min_qty: "5", sequence: 10 },',
          '  { id: "r_var_formula", applied_on: "variant", variant_id: "var1", compute_price: "formula", percent_discount: "20.00", price_surcharge: "5.0000", min_qty: "1", sequence: 10 },',
          "];",
          'const globalMatch = computePricelistPrice({ basePrice: "100.0000", qty: "1", orderDate: "2026-12-26", categoryId: "other", productId: "other", variantId: null, rules });',
          'const catMatch = computePricelistPrice({ basePrice: "100.0000", qty: "2", orderDate: "2026-12-26", categoryId: "cat1", productId: "prod1", variantId: null, rules });',
          'const prodMatch = computePricelistPrice({ basePrice: "100.0000", qty: "5", orderDate: "2026-12-26", categoryId: "cat1", productId: "prod1", variantId: null, rules });',
          'const varMatch = computePricelistPrice({ basePrice: "100.0000", qty: "1", orderDate: "2026-12-26", categoryId: "cat1", productId: "prod1", variantId: "var1", rules });',
          'const invOrdered = computeSalesInvoicingQty({ policy: "ordered", qtyOrdered: "10", qtyDelivered: "4", qtyInvoiced: "2" });',
          'const invDelivered = computeSalesInvoicingQty({ policy: "delivered", qtyOrdered: "10", qtyDelivered: "4", qtyInvoiced: "2" });',
          'const invDeliveredZero = computeSalesInvoicingQty({ policy: "delivered", qtyOrdered: "10", qtyDelivered: "0", qtyInvoiced: "0" });',
          "return { globalMatch, catMatch, prodMatch, varMatch, invOrdered, invDelivered, invDeliveredZero };",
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
      globalMatch: {
        ruleMatched: true,
        matchedRuleId: "r_global",
        appliedOn: "global",
        computePrice: "percentage",
        unitPrice: "95.0000",
        discountPct: "5.00",
      },
      catMatch: {
        ruleMatched: true,
        matchedRuleId: "r_cat",
        appliedOn: "category",
        computePrice: "percentage",
        unitPrice: "90.0000",
        discountPct: "10.00",
      },
      prodMatch: {
        ruleMatched: true,
        matchedRuleId: "r_prod_fixed",
        appliedOn: "product",
        computePrice: "fixed",
        unitPrice: "80.0000",
        discountPct: "0.00",
      },
      varMatch: {
        ruleMatched: true,
        matchedRuleId: "r_var_formula",
        appliedOn: "variant",
        computePrice: "formula",
        unitPrice: "85.0000",
        discountPct: "20.00",
      },
      invOrdered: {
        policy: "ordered",
        qtyOrdered: "10.0000",
        qtyDelivered: "4.0000",
        qtyInvoiced: "2.0000",
        billableQty: "8.0000",
        fullyInvoiced: false,
      },
      invDelivered: {
        policy: "delivered",
        qtyOrdered: "10.0000",
        qtyDelivered: "4.0000",
        qtyInvoiced: "2.0000",
        billableQty: "2.0000",
        fullyInvoiced: false,
      },
      invDeliveredZero: {
        policy: "delivered",
        qtyOrdered: "10.0000",
        qtyDelivered: "0.0000",
        qtyInvoiced: "0.0000",
        billableQty: "0.0000",
        fullyInvoiced: false,
      },
    });
  }, 30_000);

  it("D376: confirm_sales_order confirms an order, guards against double confirmation, and auto-creates an Outgoing Delivery when inventory is installed", async () => {
    const accountRes = await app.inject({
      method: "POST",
      url: "/data/contacts/company_account",
      headers: dataHeaders(),
      payload: {
        name: "Red Sea Trading",
        industry: "retail",
        tier: "enterprise",
        tax_registration_number: "123-456-789",
      },
    });
    expect(accountRes.statusCode, accountRes.body).toBe(201);
    companyAccountId = (accountRes.json() as { data: { id: string } }).data.id;

    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: {
        full_name: "Mona Youssef",
        email: "mona@redsea.example",
        account_id: companyAccountId,
      },
    });
    expect(contactRes.statusCode, contactRes.body).toBe(201);
    contactId = (contactRes.json() as { data: { id: string } }).data.id;

    const partnerRes = await app.inject({
      method: "POST",
      url: "/data/contacts/partner",
      headers: dataHeaders(),
      payload: {
        company_type: "company",
        name: "Red Sea Trading",
        email: "mona@redsea.example",
      },
    });
    expect(partnerRes.statusCode, partnerRes.body).toBe(201);
    partnerId = (partnerRes.json() as { data: { id: string } }).data.id;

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
      payload: { name: "Finished Goods", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    const prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const catalogProdRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Industrial Pump",
        default_code: "PUMP-01",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "250.00",
        standard_cost: "120.00",
        valuation_method: "avco",
        tracking_mode: "none",
      },
    });
    expect(catalogProdRes.statusCode, catalogProdRes.body).toBe(201);
    catalogProductId = (catalogProdRes.json() as { data: { id: string } }).data.id;

    const legacyProdRes = await app.inject({
      method: "POST",
      url: "/data/sales/product",
      headers: dataHeaders(),
      payload: {
        sku: "PUMP-01",
        name: "Industrial Pump",
        unit_price: "250.00",
        tax_rate: "14.00",
      },
    });
    expect(legacyProdRes.statusCode, legacyProdRes.body).toBe(201);
    legacyProductId = (legacyProdRes.json() as { data: { id: string } }).data.id;

    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: dataHeaders(),
      payload: {
        code: "WH-SO",
        name: "Sales Main Warehouse",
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

    const teamRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_team",
      headers: dataHeaders(),
      payload: { name: "Direct Sales", is_active: true },
    });
    expect(teamRes.statusCode, teamRes.body).toBe(201);
    salesTeamId = (teamRes.json() as { data: { id: string } }).data.id;

    // Create sales order with line
    const soRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "Pump Supply SO",
        customer_id: contactId,
        partner_id: partnerId,
        account_id: companyAccountId,
        product_id: legacyProductId,
        warehouse_ref_id: warehouseId,
        sales_team_id: salesTeamId,
        order_date: "2026-12-26",
        quantity: 4,
        unit_price: "250.00",
        tax_rate: "14.00",
        invoicing_policy: "ordered",
      },
    });
    expect(soRes.statusCode, soRes.body).toBe(201);
    const soData = (soRes.json() as { data: { id: string; order_number: string } }).data;
    expect(soData.order_number).toMatch(/^SO-/);

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: soData.id,
        description: "Industrial Pump",
        quantity: 4,
        unit_price: "250.00",
        catalog_product_id: catalogProductId,
        uom_id: uomId,
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);

    // Confirm sales order -> auto-creates outgoing delivery picking + stock_move
    const confirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${soData.id}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(confirmRes.statusCode, confirmRes.body).toBe(200);
    const confirmResult = ActionExecuteResponseSchema.parse(confirmRes.json()).result as {
      status: string;
      delivery_status: string;
      invoice_status: string;
      picking_id: string | null;
    };
    expect(confirmResult.status).toBe("confirmed");
    expect(confirmResult.delivery_status).toBe("pending");
    expect(confirmResult.invoice_status).toBe("to_invoice");
    expect(confirmResult.picking_id).toBeTruthy();

    const pickingRes = await app.inject({
      method: "GET",
      url: `/data/inventory/stock_picking/${confirmResult.picking_id ?? ""}`,
      headers: dataHeaders(),
    });
    expect(pickingRes.statusCode, pickingRes.body).toBe(200);
    const picking = (pickingRes.json() as { data: { origin: string; status: string } }).data;
    expect(picking.origin).toBe(soData.order_number);
    expect(picking.status).toBe("ready");

    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    expect(movesRes.statusCode, movesRes.body).toBe(200);
    const moves = (
      movesRes.json() as {
        data: Array<{ picking_id: string | null; move_type: string; qty_demand: string }>;
      }
    ).data.filter((m) => m.picking_id === confirmResult.picking_id);
    expect(moves).toHaveLength(1);
    expect(moves[0]?.move_type).toBe("delivery");
    expect(moves[0]?.qty_demand).toBe("4.0000");

    // Double-confirmation guard aborts with ALREADY_CONFIRMED (or 403 PERMISSION_DENIED via visibilityExpr)
    const doubleConfirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${soData.id}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(doubleConfirmRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(doubleConfirmRes.body).toMatch(/ALREADY_CONFIRMED|PERMISSION_DENIED/);
  }, 30_000);

  it("D377: create_customer_invoice enforces invoicing_policy (ordered vs delivered, aborting NOTHING_TO_INVOICE when unbillable), creates accounting.invoice (out_invoice) + invoice_line rows, and updates qty_invoiced + invoice_status", async () => {
    // 1. Delivered policy with 0 delivered -> aborts with NOTHING_TO_INVOICE
    const delivSoRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "Delivered Policy SO",
        customer_id: contactId,
        partner_id: partnerId,
        account_id: companyAccountId,
        product_id: legacyProductId,
        order_date: "2026-12-26",
        quantity: 5,
        unit_price: "200.00",
        tax_rate: "14.00",
        invoicing_policy: "delivered",
      },
    });
    expect(delivSoRes.statusCode, delivSoRes.body).toBe(201);
    const delivSoId = (delivSoRes.json() as { data: { id: string } }).data.id;

    const delivLineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: delivSoId,
        description: "Delivered Pump",
        quantity: 5,
        unit_price: "200.00",
        catalog_product_id: catalogProductId,
        qty_delivered: "0.0000",
        qty_invoiced: "0.0000",
      },
    });
    expect(delivLineRes.statusCode, delivLineRes.body).toBe(201);
    const delivLineData = (delivLineRes.json() as { data: { id: string; updatedAt: string } }).data;

    const delivConfirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${delivSoId}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(delivConfirmRes.statusCode, delivConfirmRes.body).toBe(200);

    const unbillableRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${delivSoId}/actions/create_customer_invoice`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(unbillableRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(unbillableRes.body).toMatch(/NOTHING_TO_INVOICE|PERMISSION_DENIED/);

    // 2. Deliver 2 of 5 -> partial invoice for 2 units (subtotal = 400.00, tax = 56.00, total = 456.00)
    const patchDelivLine = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order_line/${delivLineData.id}`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${delivLineData.updatedAt}"`,
      },
      payload: { qty_delivered: "2.0000" },
    });
    expect(patchDelivLine.statusCode, patchDelivLine.body).toBe(200);

    const partialInvRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${delivSoId}/actions/create_customer_invoice`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(partialInvRes.statusCode, partialInvRes.body).toBe(200);
    const partialResult = ActionExecuteResponseSchema.parse(partialInvRes.json()).result as {
      invoice_id: string;
      invoice_status: string;
      subtotal: string;
      tax_amount: string;
      total: string;
    };
    expect(partialResult.invoice_status).toBe("to_invoice");
    expect(partialResult.subtotal).toBe("400.00");
    expect(partialResult.tax_amount).toBe("56.00");
    expect(partialResult.total).toBe("456.00");

    const invRes = await app.inject({
      method: "GET",
      url: `/data/accounting/invoice/${partialResult.invoice_id}`,
      headers: dataHeaders(),
    });
    expect(invRes.statusCode, invRes.body).toBe(200);
    const inv = (
      invRes.json() as {
        data: { invoice_type: string; status: string; subtotal: string; total: string };
      }
    ).data;
    expect(inv.invoice_type).toBe("out_invoice");
    expect(inv.status).toBe("draft");
    expect(inv.subtotal).toBe("400.00");
    expect(inv.total).toBe("456.00");

    const invLinesRes = await app.inject({
      method: "GET",
      url: "/data/accounting/invoice_line?limit=50",
      headers: dataHeaders(),
    });
    expect(invLinesRes.statusCode, invLinesRes.body).toBe(200);
    const invLines = (
      invLinesRes.json() as {
        data: Array<{ invoice_id: string; quantity: string; subtotal: string }>;
      }
    ).data.filter((l) => l.invoice_id === partialResult.invoice_id);
    expect(invLines).toHaveLength(1);
    expect(invLines[0]?.quantity).toBe("2.0000");
    expect(invLines[0]?.subtotal).toBe("400.00");

    const refreshedLineRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order_line/${delivLineData.id}`,
      headers: dataHeaders(),
    });
    expect(refreshedLineRes.statusCode, refreshedLineRes.body).toBe(200);
    expect((refreshedLineRes.json() as { data: { qty_invoiced: string } }).data.qty_invoiced).toBe(
      "2.0000",
    );

    // 3. Ordered policy order -> invoices full ordered qty in one shot and marks invoice_status = invoiced
    const ordSoRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "Ordered Policy SO",
        customer_id: contactId,
        partner_id: partnerId,
        account_id: companyAccountId,
        product_id: legacyProductId,
        order_date: "2026-12-26",
        quantity: 3,
        unit_price: "100.00",
        tax_rate: "14.00",
        invoicing_policy: "ordered",
      },
    });
    expect(ordSoRes.statusCode, ordSoRes.body).toBe(201);
    const ordSoId = (ordSoRes.json() as { data: { id: string } }).data.id;

    const ordLineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: ordSoId,
        description: "Ordered Pump",
        quantity: 3,
        unit_price: "100.00",
        catalog_product_id: catalogProductId,
        qty_delivered: "0.0000",
        qty_invoiced: "0.0000",
      },
    });
    expect(ordLineRes.statusCode, ordLineRes.body).toBe(201);

    const ordConfirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${ordSoId}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(ordConfirmRes.statusCode, ordConfirmRes.body).toBe(200);

    const ordInvRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${ordSoId}/actions/create_customer_invoice`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(ordInvRes.statusCode, ordInvRes.body).toBe(200);
    const ordResult = ActionExecuteResponseSchema.parse(ordInvRes.json()).result as {
      invoice_status: string;
      subtotal: string;
      total: string;
    };
    expect(ordResult.invoice_status).toBe("invoiced");
    expect(ordResult.subtotal).toBe("300.00");
    expect(ordResult.total).toBe("342.00");
  }, 30_000);

  it("D378: seed_crm_defaults is idempotent (5 stages, 4 lost reasons, 4 tags, 4 sources), and mark_lead_won / mark_lead_lost update stage, probability, and lost reason cleanly", async () => {
    const bootstrapStageRes = await app.inject({
      method: "POST",
      url: "/data/crm/crm_stage",
      headers: dataHeaders(),
      payload: {
        name: "New",
        sequence: 10,
        probability: "10.00",
        is_won: false,
        fold: false,
        is_active: true,
      },
    });
    expect(bootstrapStageRes.statusCode, bootstrapStageRes.body).toBe(201);
    const bootstrapStageId = (bootstrapStageRes.json() as { data: { id: string } }).data.id;

    // First seed creates remaining 4 stages + 4 lost reasons + 4 tags + 4 sources
    const seed1Res = await app.inject({
      method: "POST",
      url: `/data/crm/crm_stage/${bootstrapStageId}/actions/seed_crm_defaults`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(seed1Res.statusCode, seed1Res.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(seed1Res.json()).result).toEqual({
      stagesCreated: 4,
      lostReasonsCreated: 4,
      tagsCreated: 4,
      sourcesCreated: 4,
    });

    // Second seed is idempotent -> 0 created
    const seed2Res = await app.inject({
      method: "POST",
      url: `/data/crm/crm_stage/${bootstrapStageId}/actions/seed_crm_defaults`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(seed2Res.statusCode, seed2Res.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(seed2Res.json()).result).toEqual({
      stagesCreated: 0,
      lostReasonsCreated: 0,
      tagsCreated: 0,
      sourcesCreated: 0,
    });

    const stagesRes = await app.inject({
      method: "GET",
      url: "/data/crm/crm_stage?limit=50",
      headers: dataHeaders(),
    });
    expect((stagesRes.json() as { data: unknown[] }).data).toHaveLength(5);

    const reasonsRes = await app.inject({
      method: "GET",
      url: "/data/crm/crm_lost_reason?limit=50",
      headers: dataHeaders(),
    });
    const reasons = (reasonsRes.json() as { data: Array<{ id: string; code: string }> }).data;
    expect(reasons).toHaveLength(4);

    const tagsRes = await app.inject({
      method: "GET",
      url: "/data/crm/crm_tag?limit=50",
      headers: dataHeaders(),
    });
    expect((tagsRes.json() as { data: unknown[] }).data).toHaveLength(4);

    const sourcesRes = await app.inject({
      method: "GET",
      url: "/data/crm/crm_source?limit=50",
      headers: dataHeaders(),
    });
    expect((sourcesRes.json() as { data: unknown[] }).data).toHaveLength(4);

    // mark_lead_won
    const wonLeadRes = await app.inject({
      method: "POST",
      url: "/data/crm/crm_lead",
      headers: dataHeaders(),
      payload: {
        name: "Annual Maintenance Contract",
        contact_id: contactId,
        expected_revenue: "5000.00",
        probability: "35.00",
        stage_key: "new",
      },
    });
    expect(wonLeadRes.statusCode, wonLeadRes.body).toBe(201);
    const wonLeadId = (wonLeadRes.json() as { data: { id: string } }).data.id;

    const qualifyWonRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${wonLeadId}/transitions/qualify`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(qualifyWonRes.statusCode, qualifyWonRes.body).toBe(200);

    const markWonRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${wonLeadId}/actions/mark_lead_won`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(markWonRes.statusCode, markWonRes.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(markWonRes.json()).result).toEqual({
      leadId: wonLeadId,
      stageKey: "won",
      probability: "100.00",
    });

    const wonCheckRes = await app.inject({
      method: "GET",
      url: `/data/crm/crm_lead/${wonLeadId}`,
      headers: dataHeaders(),
    });
    const wonLead = (wonCheckRes.json() as { data: { stage_key: string; probability: string } })
      .data;
    expect(wonLead.stage_key).toBe("won");
    expect(wonLead.probability).toBe("100.00");

    // mark_lead_lost with lost_reason_id + lost_notes
    const lostLeadRes = await app.inject({
      method: "POST",
      url: "/data/crm/crm_lead",
      headers: dataHeaders(),
      payload: {
        name: "Canceled Expansion Deal",
        contact_id: contactId,
        expected_revenue: "2500.00",
        probability: "20.00",
        stage_key: "new",
      },
    });
    expect(lostLeadRes.statusCode, lostLeadRes.body).toBe(201);
    const lostLeadId = (lostLeadRes.json() as { data: { id: string } }).data.id;
    const priceReasonId = reasons.find((r) => r.code === "price")?.id ?? "";
    expect(priceReasonId.length).toBeGreaterThan(0);

    const markLostRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${lostLeadId}/actions/mark_lead_lost`,
      headers: dataHeaders(),
      payload: {
        payload: {
          lost_reason_id: priceReasonId,
          lost_notes: "Budget frozen until Q2",
        },
      },
    });
    expect(markLostRes.statusCode, markLostRes.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(markLostRes.json()).result).toEqual({
      leadId: lostLeadId,
      stageKey: "lost",
      probability: "0.00",
    });

    const lostCheckRes = await app.inject({
      method: "GET",
      url: `/data/crm/crm_lead/${lostLeadId}`,
      headers: dataHeaders(),
    });
    const lostLead = (
      lostCheckRes.json() as {
        data: {
          stage_key: string;
          probability: string;
          lost_reason_id: string | null;
          lost_notes: string | null;
        };
      }
    ).data;
    expect(lostLead.stage_key).toBe("lost");
    expect(lostLead.probability).toBe("0.00");
    expect(lostLead.lost_reason_id).toBe(priceReasonId);
    expect(lostLead.lost_notes).toBe("Budget frozen until Q2");
  }, 30_000);

  it("D379: convert_lead_to_quotation converts a crm_lead into a linked draft sales.sales_order (crm_lead_ref_id), and validate-smapp.mjs passes on all 8 bundled starter apps", async () => {
    const leadRes = await app.inject({
      method: "POST",
      url: "/data/crm/crm_lead",
      headers: dataHeaders(),
      payload: {
        name: "Enterprise Fleet Deal",
        contact_id: contactId,
        partner_id: partnerId,
        account_id: companyAccountId,
        sales_team_id: salesTeamId,
        expected_revenue: "12000.00",
        probability: "35.00",
        stage_key: "new",
      },
    });
    expect(leadRes.statusCode, leadRes.body).toBe(201);
    const leadId = (leadRes.json() as { data: { id: string } }).data.id;

    const qualifyLeadRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${leadId}/transitions/qualify`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(qualifyLeadRes.statusCode, qualifyLeadRes.body).toBe(200);

    const convertRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${leadId}/actions/convert_lead_to_quotation`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(convertRes.statusCode, convertRes.body).toBe(200);
    const convertResult = ActionExecuteResponseSchema.parse(convertRes.json()).result as {
      quotationId: string;
      stageKey: string;
    };
    expect(convertResult.quotationId.length).toBeGreaterThan(0);
    expect(convertResult.stageKey).toBe("proposition");

    const soRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order/${convertResult.quotationId}`,
      headers: dataHeaders(),
    });
    expect(soRes.statusCode, soRes.body).toBe(200);
    const so = (
      soRes.json() as {
        data: { status: string; crm_lead_ref_id: string | null; title: string };
      }
    ).data;
    expect(so.status).toBe("draft");
    expect(so.crm_lead_ref_id).toBe(leadId);
    expect(so.title).toBe("Enterprise Fleet Deal");

    const leadCheckRes = await app.inject({
      method: "GET",
      url: `/data/crm/crm_lead/${leadId}`,
      headers: dataHeaders(),
    });
    const updatedLead = (
      leadCheckRes.json() as { data: { quotation_id: string | null; stage_key: string } }
    ).data;
    expect(updatedLead.quotation_id).toBe(convertResult.quotationId);
    expect(updatedLead.stage_key).toBe("proposition");

    // Re-running convert_lead_to_quotation is idempotent (returns alreadyLinked: true)
    const convertAgainRes = await app.inject({
      method: "POST",
      url: `/data/crm/crm_lead/${leadId}/actions/convert_lead_to_quotation`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(convertAgainRes.statusCode, convertAgainRes.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(convertAgainRes.json()).result).toEqual({
      quotationId: convertResult.quotationId,
      alreadyLinked: true,
    });

    // Validate all 9 bundled starter apps with validate-smapp.mjs
    const starterApps = [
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
    const validatorOutput = execFileSync(
      "node",
      [resolve(REPO_ROOT, "skills/silver-and-moon/scripts/validate-smapp.mjs"), ...starterApps],
      { encoding: "utf8" },
    );
    expect(validatorOutput).toContain(
      "Topological install order: contacts -> products -> sales -> accounting -> crm -> inventory -> manufacturing -> pos -> purchase",
    );
  }, 30_000);
});
