import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import {
  ActionExecuteResponseSchema,
  DryRunScriptResultSchema,
  PLATFORM_VERSION,
  SmappPackageSchema,
  type ModelSettings,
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

const MANUFACTURING_MODELS = [
  "mrp_bom",
  "mrp_bom_line",
  "mrp_bom_byproduct",
  "mrp_workcenter",
  "mrp_routing_operation",
  "mrp_production",
  "mrp_workorder",
];

const MANUFACTURING_SCRIPTS = [
  "mrp_costing_lib",
  "mo_before_create",
  "confirm_production",
  "start_workorder",
  "complete_workorder",
  "complete_production",
];

describe("M74 Starter App: Manufacturing (MRP) & Shop Floor Gate (D380–D385)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let productsAppId: string;
  let manufacturingAppId: string;

  let uomId: string;
  let finishedProductId: string;
  let componentProductId: string;
  let byproductProductId: string;
  let warehouseId: string;
  let internalLocationId: string;
  let productionLocationId: string;
  let bomId: string;
  let cuttingWorkcenterId: string;
  let weldingWorkcenterId: string;
  let productionId: string;
  let productionName: string;
  let workorderIds: string[] = [];

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m74@example.com",
      displayName: "Admin M74",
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
      payload: { email: "admin-m74@example.com", password: "Password123!" },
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

  it("D380: manufacturing installs cleanly after contacts -> products -> sales -> accounting -> inventory, registering all 7 models and extending products.product with manufacturing fields & stat buttons", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));
    const manufacturingPkg = SmappPackageSchema.parse(getStarterAppPackage("manufacturing"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    const productsInstall = await applyAppPackage(db, {
      package: productsPkg,
      applyPermissions: true,
    });
    productsAppId = productsInstall.install.appId;

    await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });
    await applyAppPackage(db, { package: inventoryPkg, applyPermissions: true });

    const mrpInstall = await applyAppPackage(db, {
      package: manufacturingPkg,
      applyPermissions: true,
    });
    expect(mrpInstall.install.appApiName).toBe("manufacturing");
    manufacturingAppId = mrpInstall.install.appId;

    const mrpModelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", manufacturingAppId)
      .execute();
    const mrpModelNames = new Set(mrpModelRows.map((m) => m.api_name));
    expect(mrpModelRows).toHaveLength(MANUFACTURING_MODELS.length);
    for (const name of MANUFACTURING_MODELS) {
      expect(mrpModelNames.has(name), `missing manufacturing model ${name}`).toBe(true);
    }

    const mrpScriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", manufacturingAppId)
      .execute();
    const mrpScriptNames = new Set(mrpScriptRows.map((s) => s.name));
    for (const name of MANUFACTURING_SCRIPTS) {
      expect(mrpScriptNames.has(name), `missing manufacturing script ${name}`).toBe(true);
    }

    const mrpWorkflow = await db
      .selectFrom("_sys_workflows")
      .innerJoin("_sys_models", "_sys_models.id", "_sys_workflows.model_id")
      .innerJoin("_sys_fields", "_sys_fields.id", "_sys_workflows.field_id")
      .select(["_sys_fields.api_name as field_api_name", "_sys_workflows.initial_state"])
      .where("_sys_workflows.app_id", "=", manufacturingAppId)
      .where("_sys_models.api_name", "=", "mrp_production")
      .executeTakeFirst();
    expect(mrpWorkflow?.field_api_name).toBe("status");
    expect(mrpWorkflow?.initial_state).toBe("draft");

    // Verify products.product extension fields and stat buttons
    const productModelRow = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", productsAppId)
      .where("api_name", "=", "product")
      .executeTakeFirstOrThrow();
    const productModel = await getModelWithFields(db, productModelRow.id);
    expect(productModel).not.toBeNull();

    const fieldNames = new Set((productModel?.fields ?? []).map((f) => f.apiName));
    expect(fieldNames.has("manufacturing_lead_time")).toBe(true);
    expect(fieldNames.has("mrp_produce_delay")).toBe(true);

    const settings = (productModel?.settings ?? {}) as ModelSettings;
    const statLabels = new Set((settings.statButtons ?? []).map((b) => b.label));
    expect(statLabels.has("Bills of Materials")).toBe(true);
    expect(statLabels.has("Manufacturing Orders")).toBe(true);
  }, 60_000);

  it("D381: mrp_costing_lib computes exact BigInt scaled-decimal scaleBomQty, computeOperationCost, computeProductionUnitCost, and computeOeePct", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: manufacturingAppId,
        name: "m74_costing_probe",
        label: "M74 Costing Probe",
        trigger: "action",
        sourceTs: [
          'import { scaleBomQty, computeOperationCost, computeProductionUnitCost, computeOeePct } from "lib:mrp_costing_lib";',
          'const scaled = scaleBomQty({ lineQty: "3.5000", bomQty: "2.0000", producingQty: "5.0000" });',
          'const opSimple = computeOperationCost({ durationMinutes: "30.00", costsHour: "120.00", capacity: "1.00", timeEfficiencyPct: "100.00" });',
          'const opAdj = computeOperationCost({ durationMinutes: "30.00", costsHour: "120.00", capacity: "2.00", timeEfficiencyPct: "80.00" });',
          'const unitCost = computeProductionUnitCost({ totalComponentCost: "200.00", totalOperationCost: "50.00", qtyProduced: "4.0000", byproductCostSharePct: "20.00" });',
          'const oee = computeOeePct({ expectedMinutes: "40.00", realMinutes: "50.00", passedQty: "9.0000", totalQty: "10.0000" });',
          "return { scaled, opSimple, opAdj, unitCost, oee };",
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
      scaled: "8.7500",
      opSimple: "60.00",
      opAdj: "37.50",
      unitCost: "50.0000",
      oee: "72.00",
    });
  }, 30_000);

  it("D382: confirm_production checks component availability, generates component & output inventory.stock_moves, creates sequenced mrp_workorders (first ready, rest pending), and guards against double confirmation", async () => {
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
      payload: { name: "Manufactured Goods", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    const prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const finishedRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Industrial Frame",
        default_code: "FRM-01",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "300.00",
        standard_cost: "100.00",
        valuation_method: "avco",
        tracking_mode: "none",
        manufacturing_lead_time: 5,
        mrp_produce_delay: 1,
      },
    });
    expect(finishedRes.statusCode, finishedRes.body).toBe(201);
    finishedProductId = (finishedRes.json() as { data: { id: string } }).data.id;

    const compRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Steel Tube",
        default_code: "STL-01",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "40.00",
        standard_cost: "25.00",
        valuation_method: "avco",
        tracking_mode: "none",
      },
    });
    expect(compRes.statusCode, compRes.body).toBe(201);
    componentProductId = (compRes.json() as { data: { id: string } }).data.id;

    const byproductRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Steel Scrap",
        default_code: "SCR-01",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "5.00",
        standard_cost: "0.00",
        valuation_method: "avco",
        tracking_mode: "none",
      },
    });
    expect(byproductRes.statusCode, byproductRes.body).toBe(201);
    byproductProductId = (byproductRes.json() as { data: { id: string } }).data.id;

    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: dataHeaders(),
      payload: {
        code: "WH-MRP",
        name: "Factory Warehouse",
        city: "Alexandria",
        is_active: true,
        reception_steps: "1_step",
        delivery_steps: "1_step",
        buy_to_resupply: true,
        manufacture_to_resupply: true,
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

    const locsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_location?limit=50",
      headers: dataHeaders(),
    });
    expect(locsRes.statusCode, locsRes.body).toBe(200);
    const locs = (locsRes.json() as { data: Array<{ id: string; usage: string }> }).data;
    internalLocationId = locs.find((l) => l.usage === "internal")?.id ?? "";
    productionLocationId = locs.find((l) => l.usage === "production")?.id ?? internalLocationId;
    expect(internalLocationId.length).toBeGreaterThan(0);

    // Seed component stock quant: 10.0000 units @ 25.0000
    const compQuantRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: componentProductId,
        location_id: internalLocationId,
        quantity: "10.0000",
        reserved_quantity: "0.0000",
        unit_cost: "25.0000",
      },
    });
    expect(compQuantRes.statusCode, compQuantRes.body).toBe(201);

    // Create work centers
    const wcCutRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_workcenter",
      headers: dataHeaders(),
      payload: {
        code: "CUT",
        name: "Cutting Station",
        capacity: "1.00",
        time_efficiency_pct: "100.00",
        oee_target_pct: "90.00",
        costs_hour: "60.00",
        status: "available",
        is_active: true,
      },
    });
    expect(wcCutRes.statusCode, wcCutRes.body).toBe(201);
    cuttingWorkcenterId = (wcCutRes.json() as { data: { id: string } }).data.id;

    const wcWeldRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_workcenter",
      headers: dataHeaders(),
      payload: {
        code: "WELD",
        name: "Welding Station",
        capacity: "1.00",
        time_efficiency_pct: "100.00",
        oee_target_pct: "90.00",
        costs_hour: "120.00",
        status: "available",
        is_active: true,
      },
    });
    expect(wcWeldRes.statusCode, wcWeldRes.body).toBe(201);
    weldingWorkcenterId = (wcWeldRes.json() as { data: { id: string } }).data.id;

    // Create BoM with 1 component line, 1 byproduct, and 2 routing operations
    const bomRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_bom",
      headers: dataHeaders(),
      payload: {
        code: "BOM-FRM-01",
        product_id: finishedProductId,
        bom_type: "normal",
        product_qty: "1.0000",
        uom_id: uomId,
        is_active: true,
      },
    });
    expect(bomRes.statusCode, bomRes.body).toBe(201);
    bomId = (bomRes.json() as { data: { id: string } }).data.id;

    const bomLineRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_bom_line",
      headers: dataHeaders(),
      payload: {
        bom_id: bomId,
        product_id: componentProductId,
        product_qty: "3.0000",
        uom_id: uomId,
        sequence: 10,
      },
    });
    expect(bomLineRes.statusCode, bomLineRes.body).toBe(201);

    const bomByproductRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_bom_byproduct",
      headers: dataHeaders(),
      payload: {
        bom_id: bomId,
        product_id: byproductProductId,
        product_qty: "0.5000",
        cost_share_pct: "10.00",
      },
    });
    expect(bomByproductRes.statusCode, bomByproductRes.body).toBe(201);

    const op1Res = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_routing_operation",
      headers: dataHeaders(),
      payload: {
        bom_id: bomId,
        name: "Cutting",
        sequence: 10,
        workcenter_id: cuttingWorkcenterId,
        time_cycle_manual: "15.00",
        work_instructions: "Cut steel tubes to 120cm.",
      },
    });
    expect(op1Res.statusCode, op1Res.body).toBe(201);

    const op2Res = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_routing_operation",
      headers: dataHeaders(),
      payload: {
        bom_id: bomId,
        name: "Welding",
        sequence: 20,
        workcenter_id: weldingWorkcenterId,
        time_cycle_manual: "20.00",
        work_instructions: "Weld frame joints.",
      },
    });
    expect(op2Res.statusCode, op2Res.body).toBe(201);

    // Create Manufacturing Order for qty 2.0000 (auto-allocates MO-{YYYY}-0001)
    const moRes = await app.inject({
      method: "POST",
      url: "/data/manufacturing/mrp_production",
      headers: dataHeaders(),
      payload: {
        product_id: finishedProductId,
        bom_id: bomId,
        uom_id: uomId,
        qty_producing: "2.0000",
        warehouse_id: warehouseId,
        src_location_id: internalLocationId,
        dst_location_id: internalLocationId,
        production_location_id: productionLocationId,
        date_planned_start: "2026-12-26",
        priority: "normal",
      },
    });
    expect(moRes.statusCode, moRes.body).toBe(201);
    const moData = (moRes.json() as { data: { id: string; name: string; status: string } }).data;
    productionId = moData.id;
    productionName = moData.name;
    expect(productionName).toMatch(/^MO-\d{4}-0001$/);
    expect(moData.status).toBe("draft");

    // Confirm production
    const confirmRes = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_production/${productionId}/actions/confirm_production`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(confirmRes.statusCode, confirmRes.body).toBe(200);
    const confirmResult = ActionExecuteResponseSchema.parse(confirmRes.json()).result as {
      status: string;
      component_availability: string;
      workorders_created: number;
    };
    expect(confirmResult).toEqual({
      status: "confirmed",
      component_availability: "available",
      workorders_created: 2,
    });

    // Verify component & output stock moves generated
    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    expect(movesRes.statusCode, movesRes.body).toBe(200);
    const moMoves = (
      movesRes.json() as {
        data: Array<{
          reference: string | null;
          catalog_product_id: string | null;
          qty_demand: string;
          status: string;
        }>;
      }
    ).data.filter((m) => m.reference === productionName);
    expect(moMoves).toHaveLength(2);
    const compMove = moMoves.find((m) => m.catalog_product_id === componentProductId);
    const outMove = moMoves.find((m) => m.catalog_product_id === finishedProductId);
    expect(compMove?.qty_demand).toBe("6.0000");
    expect(compMove?.status).toBe("ready");
    expect(outMove?.qty_demand).toBe("2.0000");
    expect(outMove?.status).toBe("ready");

    // Verify sequenced workorders (first ready, rest pending)
    const wosRes = await app.inject({
      method: "GET",
      url: "/data/manufacturing/mrp_workorder?limit=50",
      headers: dataHeaders(),
    });
    expect(wosRes.statusCode, wosRes.body).toBe(200);
    const wos = (
      wosRes.json() as {
        data: Array<{
          id: string;
          production_id: string;
          name: string;
          sequence: number;
          status: string;
          duration_expected: string;
        }>;
      }
    ).data
      .filter((w) => w.production_id === productionId)
      .sort((a, b) => a.sequence - b.sequence);
    expect(wos).toHaveLength(2);
    expect(wos[0]?.name).toBe("Cutting");
    expect(wos[0]?.status).toBe("ready");
    expect(wos[0]?.duration_expected).toBe("30.00");
    expect(wos[1]?.name).toBe("Welding");
    expect(wos[1]?.status).toBe("pending");
    expect(wos[1]?.duration_expected).toBe("40.00");
    workorderIds = wos.map((w) => w.id);

    // Guard against double confirmation
    const doubleConfirmRes = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_production/${productionId}/actions/confirm_production`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(doubleConfirmRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(doubleConfirmRes.body).toContain("ALREADY_CONFIRMED");
  }, 30_000);

  it("D383: start_workorder and complete_workorder advance work orders and parent MO (confirmed -> in_progress -> to_close) with quality state & real duration tracking", async () => {
    const wo1Id = workorderIds[0] ?? "";
    const wo2Id = workorderIds[1] ?? "";
    expect(wo1Id.length).toBeGreaterThan(0);
    expect(wo2Id.length).toBeGreaterThan(0);

    // Start WO 1 -> parent MO moves confirmed -> in_progress
    const start1Res = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_workorder/${wo1Id}/actions/start_workorder`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(start1Res.statusCode, start1Res.body).toBe(200);
    expect(
      (ActionExecuteResponseSchema.parse(start1Res.json()).result as { status: string }).status,
    ).toBe("progress");

    const moAfterStartRes = await app.inject({
      method: "GET",
      url: `/data/manufacturing/mrp_production/${productionId}`,
      headers: dataHeaders(),
    });
    expect((moAfterStartRes.json() as { data: { status: string } }).data.status).toBe(
      "in_progress",
    );

    // Complete WO 1 with real duration 30.00 and quality pass -> promotes WO 2 pending -> ready
    const complete1Res = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_workorder/${wo1Id}/actions/complete_workorder`,
      headers: dataHeaders(),
      payload: {
        payload: {
          durationReal: "30.00",
          qualityState: "pass",
        },
      },
    });
    expect(complete1Res.statusCode, complete1Res.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(complete1Res.json()).result).toMatchObject({
      status: "done",
      quality_state: "pass",
      duration_real: "30.00",
      mo_status: "",
    });

    const wo2CheckRes = await app.inject({
      method: "GET",
      url: `/data/manufacturing/mrp_workorder/${wo2Id}`,
      headers: dataHeaders(),
    });
    expect((wo2CheckRes.json() as { data: { status: string } }).data.status).toBe("ready");

    // Start and complete WO 2 with real duration 45.00 and quality pass -> parent MO moves to_close
    const start2Res = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_workorder/${wo2Id}/actions/start_workorder`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(start2Res.statusCode, start2Res.body).toBe(200);

    const complete2Res = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_workorder/${wo2Id}/actions/complete_workorder`,
      headers: dataHeaders(),
      payload: {
        payload: {
          durationReal: "45.00",
          qualityState: "pass",
        },
      },
    });
    expect(complete2Res.statusCode, complete2Res.body).toBe(200);
    expect(ActionExecuteResponseSchema.parse(complete2Res.json()).result).toMatchObject({
      status: "done",
      quality_state: "pass",
      duration_real: "45.00",
      mo_status: "to_close",
    });

    const moAfterDoneRes = await app.inject({
      method: "GET",
      url: `/data/manufacturing/mrp_production/${productionId}`,
      headers: dataHeaders(),
    });
    expect((moAfterDoneRes.json() as { data: { status: string } }).data.status).toBe("to_close");
  }, 30_000);

  it("D384: complete_production updates component & finished/byproduct stock_quants, computes BigInt costing, creates inventory.stock_valuation_layer, and guards against double completion", async () => {
    const completeRes = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_production/${productionId}/actions/complete_production`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(completeRes.statusCode, completeRes.body).toBe(200);
    const completeResult = ActionExecuteResponseSchema.parse(completeRes.json()).result as {
      status: string;
      total_component_cost: string;
      total_operation_cost: string;
      unit_cost: string;
    };
    // Component: 6.0000 * 25.0000 = 150.00
    // Operation: (30/60)*60.00 + (45/60)*120.00 = 30.00 + 90.00 = 120.00
    // Main share (90% after 10% byproduct): 270.00 * 0.90 = 243.00 / 2.0000 = 121.5000
    expect(completeResult).toEqual({
      status: "done",
      total_component_cost: "150.00",
      total_operation_cost: "120.00",
      unit_cost: "121.5000",
    });

    // Verify stock quants updated
    const quantsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_quant?limit=50",
      headers: dataHeaders(),
    });
    expect(quantsRes.statusCode, quantsRes.body).toBe(200);
    const quants = (
      quantsRes.json() as {
        data: Array<{ product_id: string; quantity: string; unit_cost: string }>;
      }
    ).data;
    const compQuant = quants.find((q) => q.product_id === componentProductId);
    const finQuant = quants.find((q) => q.product_id === finishedProductId);
    const bypQuant = quants.find((q) => q.product_id === byproductProductId);

    expect(compQuant?.quantity).toBe("4.0000");
    expect(finQuant?.quantity).toBe("2.0000");
    expect(finQuant?.unit_cost).toBe("121.5000");
    expect(bypQuant?.quantity).toBe("1.0000");

    // Verify stock valuation layer created
    const svlRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_valuation_layer?limit=50",
      headers: dataHeaders(),
    });
    expect(svlRes.statusCode, svlRes.body).toBe(200);
    const svls = (
      svlRes.json() as {
        data: Array<{
          product_id: string;
          quantity: string;
          unit_cost: string;
          value: string;
          description: string | null;
        }>;
      }
    ).data.filter((s) => s.product_id === finishedProductId);
    expect(svls).toHaveLength(1);
    expect(svls[0]?.quantity).toBe("2.0000");
    expect(svls[0]?.unit_cost).toBe("121.5000");
    expect(svls[0]?.value).toBe("243.00");
    expect(svls[0]?.description).toContain(productionName);

    // Guard against double completion
    const doubleCompleteRes = await app.inject({
      method: "POST",
      url: `/data/manufacturing/mrp_production/${productionId}/actions/complete_production`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(doubleCompleteRes.statusCode).toBeGreaterThanOrEqual(400);
    expect(doubleCompleteRes.body).toContain("ALREADY_DONE");
  }, 30_000);

  it("D385: shop_floor TSX custom view compiles cleanly (sm.ui.h, zero dangerouslySetInnerHTML/innerHTML), and validate-smapp.mjs passes on all 9 bundled starter apps", async () => {
    const viewRow = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name", "mount_mode", "full_screen", "source_ts", "compiled_js"])
      .where("app_id", "=", manufacturingAppId)
      .where("api_name", "=", "shop_floor")
      .executeTakeFirst();

    expect(viewRow).toBeDefined();
    expect(viewRow?.mount_mode).toBe("page");
    expect(viewRow?.full_screen).toBe(true);

    const source = viewRow?.source_ts ?? "";
    const compiled = await compileCustomViewTs(source);
    expect(compiled).toContain("sm.ui.h");
    expect(source).not.toContain("dangerouslySetInnerHTML");
    expect(source).not.toContain("innerHTML");
    expect(compiled).not.toContain("dangerouslySetInnerHTML");
    expect(compiled).not.toContain("innerHTML");
    expect(viewRow?.compiled_js ?? "").toContain("sm.ui.h");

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
