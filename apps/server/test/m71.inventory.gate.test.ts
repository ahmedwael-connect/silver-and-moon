import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import {
  ActionExecuteResponseSchema,
  DryRunScriptResultSchema,
  SmappPackageSchema,
} from "@erp/shared";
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
const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const LEGACY_MODELS = ["warehouse", "stock_level", "stock_move"];
const NEW_MODELS = [
  "stock_location",
  "operation_type",
  "stock_route",
  "stock_rule",
  "stock_picking",
  "stock_lot",
  "stock_quant",
  "reordering_rule",
  "inventory_adjustment",
  "stock_scrap",
  "stock_valuation_layer",
];
const LEGACY_SCRIPTS = [
  "open_stock_adjustment_wizard",
  "post_stock_move",
  "stock_move_before_create",
  "submit_stock_adjustment_wizard",
  "log_move_summary_v4",
];
const NEW_SCRIPTS = [
  "inventory_valuation_lib",
  "initialize_warehouse",
  "validate_picking",
  "apply_inventory_adjustment",
  "validate_scrap",
];

describe("M71 Starter Apps: Inventory Core, Valuation & Barcode Console Gate (D362–D367)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let inventoryAppId: string;
  let productsAppId: string;
  let warehouseId: string;
  let productId: string;
  let lotId: string;
  let locIds: Record<string, string> = {};
  let opTypeIds: Record<string, string> = {};

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m71@example.com",
      displayName: "Admin M71",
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
      payload: { email: "admin-m71@example.com", password: "Password123!" },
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

  it("D362: inventory installs cleanly after contacts + products + sales + accounting, preserving legacy models/scripts and extending products.product", async () => {
    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    const productsInstall = await applyAppPackage(db, {
      package: productsPkg,
      applyPermissions: true,
    });
    productsAppId = productsInstall.install.appId;

    await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });

    const inventoryInstall = await applyAppPackage(db, {
      package: inventoryPkg,
      applyPermissions: true,
    });
    expect(inventoryInstall.install.appApiName).toBe("inventory");
    inventoryAppId = inventoryInstall.install.appId;

    const modelRows = await db
      .selectFrom("_sys_models")
      .select(["api_name"])
      .where("app_id", "=", inventoryAppId)
      .execute();
    const modelNames = new Set(modelRows.map((m) => m.api_name));
    for (const name of [...LEGACY_MODELS, ...NEW_MODELS]) {
      expect(modelNames.has(name), `missing inventory model ${name}`).toBe(true);
    }

    const scriptRows = await db
      .selectFrom("_sys_scripts")
      .select(["name"])
      .where("app_id", "=", inventoryAppId)
      .execute();
    const scriptNames = new Set(scriptRows.map((s) => s.name));
    for (const name of [...LEGACY_SCRIPTS, ...NEW_SCRIPTS]) {
      expect(scriptNames.has(name), `missing inventory script ${name}`).toBe(true);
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
      "valuation_method",
      "tracking_mode",
      "responsible_name",
      "reordering_min_qty",
      "reordering_max_qty",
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
    expect(statTargets).toContain("inventory.stock_quant");
    expect(statTargets).toContain("inventory.stock_move");
  }, 60_000);

  it("D363: initialize_warehouse is idempotent and provisions WH, full Internal + Virtual location tree, 8 Operation Types, and 1/2/3-step Routes & Rules", async () => {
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

    const init1Res = await app.inject({
      method: "POST",
      url: `/data/inventory/warehouse/${warehouseId}/actions/initialize_warehouse`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(init1Res.statusCode, init1Res.body).toBe(200);
    const init1 = ActionExecuteResponseSchema.parse(init1Res.json());
    const init1Result = init1.result as {
      warehouseId: string;
      locations: Record<string, string>;
      operationTypes: Record<string, string>;
    };
    expect(init1Result.warehouseId).toBe(warehouseId);
    locIds = init1Result.locations;
    opTypeIds = init1Result.operationTypes;

    const locationsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_location?limit=100",
      headers: dataHeaders(),
    });
    expect(locationsRes.statusCode, locationsRes.body).toBe(200);
    const locations = (locationsRes.json() as { data: Array<{ complete_name: string }> }).data;
    const locNames = new Set(locations.map((l) => l.complete_name));
    for (const expected of [
      "WH/View",
      "WH/Stock",
      "WH/Input",
      "WH/Quality",
      "WH/Packing",
      "WH/Output",
      "Vendors",
      "Customers",
      "Inventory Loss",
      "Production",
      "Scrap",
    ]) {
      expect(locNames.has(expected), `missing location ${expected}`).toBe(true);
    }

    const opTypesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/operation_type?limit=100",
      headers: dataHeaders(),
    });
    expect(opTypesRes.statusCode, opTypesRes.body).toBe(200);
    const opTypes = (opTypesRes.json() as { data: Array<{ sequence_prefix: string }> }).data;
    const opPrefixes = new Set(opTypes.map((o) => o.sequence_prefix));
    for (const prefix of ["IN", "OUT", "INT", "PICK", "PACK", "QC", "MFG", "RET"]) {
      expect(opPrefixes.has(prefix), `missing operation type ${prefix}`).toBe(true);
    }

    const routesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_route?limit=100",
      headers: dataHeaders(),
    });
    expect(routesRes.statusCode, routesRes.body).toBe(200);
    const routes = (routesRes.json() as { data: Array<{ code: string }> }).data;
    const routeCodes = new Set(routes.map((r) => r.code));
    for (const code of [
      "BUY",
      "MFG",
      "MTO",
      "RECV_1",
      "RECV_2",
      "RECV_3",
      "DEL_1",
      "DEL_2",
      "DEL_3",
    ]) {
      expect(routeCodes.has(code), `missing route ${code}`).toBe(true);
    }

    const rulesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_rule?limit=100",
      headers: dataHeaders(),
    });
    expect(rulesRes.statusCode, rulesRes.body).toBe(200);
    const rulesCount = (rulesRes.json() as { data: unknown[] }).data.length;
    expect(rulesCount).toBe(13);

    // Re-running initialize_warehouse must be strictly idempotent
    const init2Res = await app.inject({
      method: "POST",
      url: `/data/inventory/warehouse/${warehouseId}/actions/initialize_warehouse`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(init2Res.statusCode, init2Res.body).toBe(200);

    const locAfter = (
      (
        await app.inject({
          method: "GET",
          url: "/data/inventory/stock_location?limit=100",
          headers: dataHeaders(),
        })
      ).json() as { data: unknown[] }
    ).data;
    const opAfter = (
      (
        await app.inject({
          method: "GET",
          url: "/data/inventory/operation_type?limit=100",
          headers: dataHeaders(),
        })
      ).json() as { data: unknown[] }
    ).data;
    const routesAfter = (
      (
        await app.inject({
          method: "GET",
          url: "/data/inventory/stock_route?limit=100",
          headers: dataHeaders(),
        })
      ).json() as { data: unknown[] }
    ).data;
    const rulesAfter = (
      (
        await app.inject({
          method: "GET",
          url: "/data/inventory/stock_rule?limit=100",
          headers: dataHeaders(),
        })
      ).json() as { data: unknown[] }
    ).data;

    expect(locAfter).toHaveLength(locations.length);
    expect(opAfter).toHaveLength(opTypes.length);
    expect(routesAfter).toHaveLength(routes.length);
    expect(rulesAfter).toHaveLength(rulesCount);
  }, 30_000);

  it("D364: stock_picking + stock_move lifecycle updates stock_quant with lot tracking, enforces idempotency, and creates automatic backorders", async () => {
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
      payload: { name: "Hardware", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    const prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const prodRes = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: "Steel Bolt M8",
        default_code: "BOLT-M8",
        barcode: "622100000001",
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        list_price: "25.00",
        standard_cost: "10.00",
        valuation_method: "avco",
        tracking_mode: "lot",
      },
    });
    expect(prodRes.statusCode, prodRes.body).toBe(201);
    productId = (prodRes.json() as { data: { id: string } }).data.id;

    const lotRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_lot",
      headers: dataHeaders(),
      payload: { name: "LOT-2026-001", product_id: productId, tracking_type: "lot" },
    });
    expect(lotRes.statusCode, lotRes.body).toBe(201);
    lotId = (lotRes.json() as { data: { id: string } }).data.id;

    const pickingRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_picking",
      headers: dataHeaders(),
      payload: {
        operation_type_id: opTypeIds.receipts,
        warehouse_id: warehouseId,
        src_location_id: locIds.vendors,
        dst_location_id: locIds.stock,
        scheduled_date: "2026-12-26",
        status: "draft",
        priority: "normal",
      },
    });
    expect(pickingRes.statusCode, pickingRes.body).toBe(201);
    const createdPicking = (pickingRes.json() as { data: { id: string; updatedAt: string } }).data;
    const pickingId = createdPicking.id;

    const readyPickingRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/transitions/mark_ready`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${createdPicking.updatedAt}"`,
      },
      payload: {},
    });
    expect(readyPickingRes.statusCode, readyPickingRes.body).toBe(200);

    // Partial receipt: demand 10, done 6 -> should create backorder for remaining 4
    const moveRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: dataHeaders(),
      payload: {
        picking_id: pickingId,
        move_type: "receipt",
        catalog_product_id: productId,
        src_location_id: locIds.vendors,
        dst_location_id: locIds.stock,
        lot_id: lotId,
        quantity: 10,
        qty_demand: "10.0000",
        qty_done: "6.0000",
        unit_cost: "10.0000",
        move_date: "2026-12-26",
        status: "draft",
      },
    });
    expect(moveRes.statusCode, moveRes.body).toBe(201);

    const valRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: { payload: { autoFillDone: false, backorderDecision: "create_backorder" } },
    });
    expect(valRes.statusCode, valRes.body).toBe(200);
    const valParsed = ActionExecuteResponseSchema.parse(valRes.json());
    const valResult = valParsed.result as {
      pickingId: string;
      backorderId: string | null;
      valuationLayerIds: string[];
    };
    expect(valResult.backorderId).toBeTruthy();
    expect(valResult.valuationLayerIds.length).toBe(1);

    // Check quant on WH/Stock with lot_id
    const quantsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_quant?limit=50",
      headers: dataHeaders(),
    });
    expect(quantsRes.statusCode, quantsRes.body).toBe(200);
    const quants = (
      quantsRes.json() as {
        data: Array<{
          product_id: string;
          location_id: string;
          lot_id: string | null;
          quantity: string;
        }>;
      }
    ).data;
    const stockQuant = quants.find(
      (q) => q.product_id === productId && q.location_id === locIds.stock && q.lot_id === lotId,
    );
    expect(stockQuant?.quantity).toBe("6.0000");

    // Check backorder picking has remaining 4.0000
    const boMovesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=50",
      headers: dataHeaders(),
    });
    const boMoves = (
      boMovesRes.json() as {
        data: Array<{ picking_id: string | null; qty_demand: string; status: string }>;
      }
    ).data.filter((m) => m.picking_id === valResult.backorderId);
    expect(boMoves).toHaveLength(1);
    expect(boMoves[0]?.qty_demand).toBe("4.0000");
    expect(boMoves[0]?.status).toBe("ready");

    // Re-validating the same picking must fail (idempotency guard)
    const valAgainRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(valAgainRes.statusCode).toBeGreaterThanOrEqual(400);
  }, 30_000);

  it("D365: inventory_valuation_lib computes exact BigInt AVCO/FIFO/Layer valuation and validate_picking posts balanced perpetual GL journal entries", async () => {
    const createProbeRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: {
        appId: inventoryAppId,
        name: "m71_valuation_probe",
        label: "M71 Valuation Probe",
        trigger: "action",
        sourceTs: [
          'import { computeLayerValue, computeAvcoUnitCost, computeFifoConsumption } from "lib:inventory_valuation_lib";',
          'const layerVal = computeLayerValue("12.5000", "4.2000");',
          'const avcoCost = computeAvcoUnitCost("10.0000", "10.0000", "10.0000", "20.0000");',
          'const fifo = computeFifoConsumption([{ id: "L1", remaining_qty: "4.0000", unit_cost: "10.0000" }, { id: "L2", remaining_qty: "6.0000", unit_cost: "15.0000" }], "7.0000", "12.0000");',
          "return { layerVal, avcoCost, fifo };",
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
      layerVal: "52.50",
      avcoCost: "15.0000",
      fifo: {
        consumed: [
          {
            layerId: "L1",
            consumedQty: "4.0000",
            newRemainingQty: "0.0000",
            unitCost: "10.0000",
            value: "40.00",
            newRemainingValue: "0.00",
          },
          {
            layerId: "L2",
            consumedQty: "3.0000",
            newRemainingQty: "3.0000",
            unitCost: "15.0000",
            value: "45.00",
            newRemainingValue: "45.00",
          },
        ],
        totalConsumedQty: "7.0000",
        totalValue: "85.00",
        weightedUnitCost: "12.1429",
        shortfallQty: "0.0000",
      },
    });

    // Seed accounting journals/COA to test optional perpetual GL posting
    const initAcctRes = await app.inject({
      method: "POST",
      url: "/data/accounting/gl_account/actions/initialize_accounting",
      headers: dataHeaders(),
      payload: { payload: { preset: "eg_vat" } },
    });
    expect(initAcctRes.statusCode, initAcctRes.body).toBe(200);

    const journals = (
      (
        await app.inject({
          method: "GET",
          url: "/data/accounting/journal?limit=50",
          headers: dataHeaders(),
        })
      ).json() as { data: Array<{ id: string; code: string }> }
    ).data;
    const miscJournal = journals.find((j) => j.code === "MISC") ?? journals[0];
    expect(miscJournal).toBeDefined();

    const accounts = (
      (
        await app.inject({
          method: "GET",
          url: "/data/accounting/gl_account?limit=100",
          headers: dataHeaders(),
        })
      ).json() as { data: Array<{ id: string; account_type: string }> }
    ).data;
    const debitAcct = accounts[0];
    const creditAcct = accounts[1];
    expect(debitAcct).toBeDefined();
    expect(creditAcct).toBeDefined();

    // Receipt with perpetual GL posting enabled
    const pickingRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_picking",
      headers: dataHeaders(),
      payload: {
        operation_type_id: opTypeIds.receipts,
        warehouse_id: warehouseId,
        src_location_id: locIds.vendors,
        dst_location_id: locIds.stock,
        scheduled_date: "2026-12-26",
        status: "draft",
      },
    });
    expect(pickingRes.statusCode, pickingRes.body).toBe(201);
    const createdPicking = (pickingRes.json() as { data: { id: string; updatedAt: string } }).data;
    const pickingId = createdPicking.id;

    const readyPickingRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/transitions/mark_ready`,
      headers: {
        ...dataHeaders(),
        "if-match": `"${createdPicking.updatedAt}"`,
      },
      payload: {},
    });
    expect(readyPickingRes.statusCode, readyPickingRes.body).toBe(200);

    const moveRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: dataHeaders(),
      payload: {
        picking_id: pickingId,
        move_type: "receipt",
        catalog_product_id: productId,
        src_location_id: locIds.vendors,
        dst_location_id: locIds.stock,
        quantity: 4,
        qty_demand: "4.0000",
        qty_done: "4.0000",
        unit_cost: "15.0000",
        move_date: "2026-12-26",
        status: "draft",
      },
    });
    expect(moveRes.statusCode, moveRes.body).toBe(201);

    const valGlRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {
        payload: {
          postGl: true,
          journalId: miscJournal?.id,
          debitAccountId: debitAcct?.id,
          creditAccountId: creditAcct?.id,
        },
      },
    });
    expect(valGlRes.statusCode, valGlRes.body).toBe(200);
    const valGlResult = ActionExecuteResponseSchema.parse(valGlRes.json()).result as {
      journalEntryIds: string[];
      valuationLayerIds: string[];
    };
    expect(valGlResult.journalEntryIds).toHaveLength(1);
    expect(valGlResult.valuationLayerIds).toHaveLength(1);

    const jeId = valGlResult.journalEntryIds[0] ?? "";
    const jeRes = await app.inject({
      method: "GET",
      url: `/data/accounting/journal_entry/${jeId}`,
      headers: dataHeaders(),
    });
    expect(jeRes.statusCode, jeRes.body).toBe(200);
    const je = (
      jeRes.json() as {
        data: { status: string; total_debit: string; total_credit: string };
      }
    ).data;
    expect(je.status).toBe("posted");
    expect(je.total_debit).toBe("60.00");
    expect(je.total_credit).toBe("60.00");
  }, 30_000);

  it("D366: apply_inventory_adjustment and validate_scrap reconcile stock_quant via Inventory Loss / Scrap locations and reordering_rule tracks Min/Max thresholds", async () => {
    const adjRes = await app.inject({
      method: "POST",
      url: "/data/inventory/inventory_adjustment",
      headers: dataHeaders(),
      payload: {
        product_id: productId,
        location_id: locIds.stock,
        lot_id: lotId,
        counted_qty: "12.0000",
        adjustment_date: "2026-12-26",
        reason: "Annual physical count",
        status: "draft",
      },
    });
    expect(adjRes.statusCode, adjRes.body).toBe(201);
    const adjId = (adjRes.json() as { data: { id: string } }).data.id;

    const applyRes = await app.inject({
      method: "POST",
      url: `/data/inventory/inventory_adjustment/${adjId}/actions/apply_inventory_adjustment`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(applyRes.statusCode, applyRes.body).toBe(200);
    const applyResult = ActionExecuteResponseSchema.parse(applyRes.json()).result as {
      delta: string;
      moveId: string;
    };
    expect(applyResult.delta).toBe("6.0000");

    const scrapRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_scrap",
      headers: dataHeaders(),
      payload: {
        product_id: productId,
        lot_id: lotId,
        src_location_id: locIds.stock,
        scrap_location_id: locIds.scrap,
        quantity: "2.0000",
        scrap_date: "2026-12-26",
        reason: "Damaged in handling",
        status: "draft",
      },
    });
    expect(scrapRes.statusCode, scrapRes.body).toBe(201);
    const scrapId = (scrapRes.json() as { data: { id: string } }).data.id;

    const valScrapRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_scrap/${scrapId}/actions/validate_scrap`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(valScrapRes.statusCode, valScrapRes.body).toBe(200);

    const quantsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_quant?limit=50",
      headers: dataHeaders(),
    });
    const lotQuant = (
      quantsRes.json() as {
        data: Array<{
          product_id: string;
          location_id: string;
          lot_id: string | null;
          quantity: string;
        }>;
      }
    ).data.find(
      (q) => q.product_id === productId && q.location_id === locIds.stock && q.lot_id === lotId,
    );
    expect(lotQuant?.quantity).toBe("10.0000");

    const reorderRes = await app.inject({
      method: "POST",
      url: "/data/inventory/reordering_rule",
      headers: dataHeaders(),
      payload: {
        name: "OP/BOLT-M8",
        product_id: productId,
        warehouse_id: warehouseId,
        location_id: locIds.stock,
        min_qty: "5.0000",
        max_qty: "25.0000",
        qty_multiple: "5.0000",
        trigger: "auto",
        is_active: true,
      },
    });
    expect(reorderRes.statusCode, reorderRes.body).toBe(201);
    const reorder = (
      reorderRes.json() as { data: { min_qty: string; max_qty: string; trigger: string } }
    ).data;
    expect(reorder.min_qty).toBe("5.0000");
    expect(reorder.max_qty).toBe("25.0000");
    expect(reorder.trigger).toBe("auto");
  }, 30_000);

  it("D367: warehouse_overview and barcode_scanner compile cleanly with sm.ui.h, zero dangerouslySetInnerHTML/innerHTML, and all 6 starter apps pass validate-smapp.mjs", async () => {
    const customViewRows = await db
      .selectFrom("_sys_custom_views")
      .select(["api_name", "mount_mode", "full_screen", "source_ts", "compiled_js"])
      .where("app_id", "=", inventoryAppId)
      .execute();

    const byName = new Map(customViewRows.map((row) => [row.api_name, row]));
    const overview = byName.get("warehouse_overview");
    const scanner = byName.get("barcode_scanner");

    expect(overview).toBeDefined();
    expect(overview?.mount_mode).toBe("page");
    expect(overview?.full_screen).toBe(false);

    expect(scanner).toBeDefined();
    expect(scanner?.mount_mode).toBe("page");
    expect(scanner?.full_screen).toBe(true);

    for (const view of [overview, scanner]) {
      const source = view?.source_ts ?? "";
      const compiled = await compileCustomViewTs(source);
      expect(compiled).toContain("sm.ui.h");
      expect(source).not.toContain("dangerouslySetInnerHTML");
      expect(source).not.toContain("innerHTML");
      expect(compiled).not.toContain("dangerouslySetInnerHTML");
      expect(compiled).not.toContain("innerHTML");
      expect(view?.compiled_js ?? "").toContain("sm.ui.h");
    }

    const validatorScript = resolve(REPO_ROOT, "skills/silver-and-moon/scripts/validate-smapp.mjs");
    const smappFiles = [
      "accounting-2.6.0.smapp",
      "contacts-2.6.0.smapp",
      "inventory-2.6.0.smapp",
      "pos-2.6.0.smapp",
      "products-2.6.0.smapp",
      "sales-2.6.0.smapp",
    ].map((f) => resolve(REPO_ROOT, "starter-apps", f));

    const output = execFileSync(process.execPath, [validatorScript, ...smappFiles], {
      encoding: "utf8",
    });
    for (const name of ["accounting", "contacts", "inventory", "pos", "products", "sales"]) {
      expect(output).toContain(`${name}@2.6.0`);
    }
    expect(output.match(/^OK /gm)?.length).toBe(6);
  }, 30_000);
});
