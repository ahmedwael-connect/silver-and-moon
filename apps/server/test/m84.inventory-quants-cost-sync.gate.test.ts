import { ActionExecuteResponseSchema, SmappPackageSchema } from "@erp/shared";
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

interface QuantRow {
  id: string;
  product_id: string;
  location_id: string;
  variant_id: string | null;
  lot_id: string | null;
  quantity: string;
  unit_cost: string;
}

interface StockMoveRow {
  id: string;
  picking_id: string | null;
  catalog_product_id: string | null;
  qty_demand: string;
  qty_done: string;
  unit_cost: string;
  notes: string | null;
  status: string;
  updatedAt: string;
}

interface ValuationLayerRow {
  id: string;
  product_id: string;
  picking_id: string | null;
  quantity: string;
  unit_cost: string;
  value: string;
}

interface PickingRow {
  id: string;
  name?: string;
  origin?: string | null;
  status: string;
  backorder_id?: string | null;
  updatedAt: string;
}

interface SalesOrderRow {
  id: string;
  order_number?: string;
  status: string;
  delivery_status: string;
  updatedAt: string;
}

interface SalesOrderLineRow {
  id: string;
  order_id: string;
  quantity: number | string;
  qty_delivered: string;
}

interface WizardRow {
  id: string;
  name: string;
}

describe("M84 Inventory Quant Integrity, Cost-Based Valuation, Delivery-to-SO Sync & Backorder Choice Wizard — Server Gate (D420–D423)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let inventoryAppId: string;
  let contactId: string;
  let uomId: string;
  let prodCatId: string;
  let warehouseId: string;
  let locIds: Record<string, string> = {};
  let opTypeIds: Record<string, string> = {};

  const dataHeaders = (): Record<string, string> => ({
    cookie: adminCookie,
    origin: APP_ORIGIN,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m84@example.com",
      displayName: "Admin M84",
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
      payload: { email: "admin-m84@example.com", password: "Password123!" },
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

    const contactsPkg = SmappPackageSchema.parse(getStarterAppPackage("contacts"));
    const productsPkg = SmappPackageSchema.parse(getStarterAppPackage("products"));
    const salesPkg = SmappPackageSchema.parse(getStarterAppPackage("sales"));
    const accountingPkg = SmappPackageSchema.parse(getStarterAppPackage("accounting"));
    const inventoryPkg = SmappPackageSchema.parse(getStarterAppPackage("inventory"));

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: productsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: salesPkg, applyPermissions: true });
    await applyAppPackage(db, { package: accountingPkg, applyPermissions: true });
    const invApplied = await applyAppPackage(db, {
      package: inventoryPkg,
      applyPermissions: true,
    });
    inventoryAppId = invApplied.install.appId;

    const uomCatRes = await app.inject({
      method: "POST",
      url: "/data/products/uom_category",
      headers: dataHeaders(),
      payload: { name: "M84 Units" },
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
      payload: { name: "M84 Hardware", costing_method: "avco" },
    });
    expect(prodCatRes.statusCode, prodCatRes.body).toBe(201);
    prodCatId = (prodCatRes.json() as { data: { id: string } }).data.id;

    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: {
        full_name: "M84 Test Customer",
        email: "customer-m84@example.com",
      },
    });
    expect(contactRes.statusCode, contactRes.body).toBe(201);
    contactId = (contactRes.json() as { data: { id: string } }).data.id;

    const whRes = await app.inject({
      method: "POST",
      url: "/data/inventory/warehouse",
      headers: dataHeaders(),
      payload: { code: "WH84", name: "M84 Main Warehouse", is_active: true },
    });
    expect(whRes.statusCode, whRes.body).toBe(201);
    warehouseId = (whRes.json() as { data: { id: string } }).data.id;

    const initRes = await app.inject({
      method: "POST",
      url: `/data/inventory/warehouse/${warehouseId}/actions/initialize_warehouse`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(initRes.statusCode, initRes.body).toBe(200);
    const initParsed = ActionExecuteResponseSchema.parse(initRes.json());
    const initResult = initParsed.result as {
      locations: Record<string, string>;
      operationTypes: Record<string, string>;
    };
    locIds = initResult.locations;
    opTypeIds = initResult.operationTypes;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await dbHandle.stop();
  });

  async function createCatalogProduct(opts: {
    sku: string;
    name: string;
    costPrice: string;
    salePrice: string;
  }): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/data/products/product",
      headers: dataHeaders(),
      payload: {
        name: opts.name,
        default_code: opts.sku,
        product_type: "storable",
        category_id: prodCatId,
        uom_id: uomId,
        standard_cost: opts.costPrice,
        list_price: opts.salePrice,
        valuation_method: "avco",
        tracking_mode: "none",
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    return (res.json() as { data: { id: string } }).data.id;
  }

  async function createDraftSalesOrderWithLine(opts: {
    title: string;
    catalogProductId: string;
    quantity: number;
    unitPrice: string;
  }): Promise<{ order: SalesOrderRow; line: SalesOrderLineRow }> {
    const orderRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: opts.title,
        customer_id: contactId,
        status: "draft",
        order_date: "2026-12-28",
        quantity: opts.quantity,
        unit_price: opts.unitPrice,
        tax_rate: "14.00",
        warehouse_ref_id: warehouseId,
      },
    });
    expect(orderRes.statusCode, orderRes.body).toBe(201);
    const order = (orderRes.json() as { data: SalesOrderRow }).data;

    const lineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order_line",
      headers: dataHeaders(),
      payload: {
        order_id: order.id,
        catalog_product_id: opts.catalogProductId,
        description: opts.title,
        quantity: opts.quantity,
        unit_price: opts.unitPrice,
        discount_pct: "0.00",
      },
    });
    expect(lineRes.statusCode, lineRes.body).toBe(201);
    const line = (lineRes.json() as { data: SalesOrderLineRow }).data;
    return { order, line };
  }

  it("D420: findQuant uses exact match first and falls back to highest-quantity positive un-lotted quant when variant/lot are null (no spurious negative row)", async () => {
    const prodId = await createCatalogProduct({
      sku: "M84-FALLBACK-01",
      name: "Fallback Quant Widget",
      costPrice: "25.00",
      salePrice: "60.00",
    });

    const varARes = await app.inject({
      method: "POST",
      url: "/data/products/product_variant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        sku: "M84-FALLBACK-01-A",
        variant_name: "Variant A",
      },
    });
    expect(varARes.statusCode, varARes.body).toBe(201);
    const varAId = (varARes.json() as { data: { id: string } }).data.id;

    const varBRes = await app.inject({
      method: "POST",
      url: "/data/products/product_variant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        sku: "M84-FALLBACK-01-B",
        variant_name: "Variant B",
      },
    });
    expect(varBRes.statusCode, varBRes.body).toBe(201);
    const varBId = (varBRes.json() as { data: { id: string } }).data.id;

    // Seed a poisoned negative null/null quant plus two un-lotted variant quants: varA = 3.0000, varB = 10.0000
    const qNegRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        location_id: locIds.stock,
        quantity: "-4.0000",
        reserved_quantity: "0.0000",
        unit_cost: "999.0000",
      },
    });
    expect(qNegRes.statusCode, qNegRes.body).toBe(201);
    const qNegId = (qNegRes.json() as { data: { id: string } }).data.id;

    const qARes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        location_id: locIds.stock,
        variant_id: varAId,
        lot_id: null,
        quantity: "3.0000",
        reserved_quantity: "0.0000",
        unit_cost: "20.0000",
      },
    });
    expect(qARes.statusCode, qARes.body).toBe(201);
    const qAId = (qARes.json() as { data: { id: string } }).data.id;

    const qBRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        location_id: locIds.stock,
        variant_id: varBId,
        lot_id: null,
        quantity: "10.0000",
        reserved_quantity: "0.0000",
        unit_cost: "25.0000",
      },
    });
    expect(qBRes.statusCode, qBRes.body).toBe(201);
    const qBId = (qBRes.json() as { data: { id: string } }).data.id;

    // Outgoing delivery with NO lot_id and NO variant_id for 4 units -> must decrement highest positive un-lotted quant (varB: 10 -> 6), NOT create a -4.0000 row!
    const pickRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_picking",
      headers: dataHeaders(),
      payload: {
        operation_type_id: opTypeIds.deliveries,
        warehouse_id: warehouseId,
        src_location_id: locIds.stock,
        dst_location_id: locIds.customers,
        scheduled_date: "2026-12-28",
        status: "draft",
      },
    });
    expect(pickRes.statusCode, pickRes.body).toBe(201);
    const createdPick = (pickRes.json() as { data: PickingRow }).data;
    const pickId = createdPick.id;

    const readyPickRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickId}/transitions/mark_ready`,
      headers: { ...dataHeaders(), "if-match": `"${createdPick.updatedAt}"` },
      payload: {},
    });
    expect(readyPickRes.statusCode, readyPickRes.body).toBe(200);

    const moveRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_move",
      headers: dataHeaders(),
      payload: {
        picking_id: pickId,
        move_type: "delivery",
        catalog_product_id: prodId,
        src_location_id: locIds.stock,
        dst_location_id: locIds.customers,
        quantity: 4,
        qty_demand: "4.0000",
        qty_done: "4.0000",
        unit_cost: "25.0000",
        move_date: "2026-12-28",
        status: "draft",
      },
    });
    expect(moveRes.statusCode, moveRes.body).toBe(201);

    const valRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(valRes.statusCode, valRes.body).toBe(200);

    const quantsRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_quant?limit=100",
      headers: dataHeaders(),
    });
    expect(quantsRes.statusCode, quantsRes.body).toBe(200);
    const prodQuants = (quantsRes.json() as { data: QuantRow[] }).data.filter(
      (q) => q.product_id === prodId && q.location_id === locIds.stock,
    );
    // Still exactly 3 rows — poisoned -4.0000 row was untouched, lotB decremented 10 -> 6!
    expect(prodQuants).toHaveLength(3);
    expect(prodQuants.find((q) => q.id === qNegId)?.quantity).toBe("-4.0000");
    expect(prodQuants.find((q) => q.id === qAId)?.quantity).toBe("3.0000");
    expect(prodQuants.find((q) => q.id === qBId)?.quantity).toBe("6.0000");
  }, 30_000);

  it("D421: outgoing delivery from confirmed sales_order values stock_valuation_layer using source quant unit_cost / product standard_cost (never SO unit_price)", async () => {
    const prodId = await createCatalogProduct({
      sku: "M84-COST-01",
      name: "Cost Valued Laptop",
      costPrice: "400.00",
      salePrice: "1000.00",
    });

    // Source quant has true AVCO unit_cost = 420.0000 (distinct from standard_cost 400 and sale_price 1000)
    const quantRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        location_id: locIds.stock,
        quantity: "10.0000",
        reserved_quantity: "0.0000",
        unit_cost: "420.0000",
      },
    });
    expect(quantRes.statusCode, quantRes.body).toBe(201);

    const { order, line } = await createDraftSalesOrderWithLine({
      title: "M84 Cost Valuation Order",
      catalogProductId: prodId,
      quantity: 2,
      unitPrice: "1000.00",
    });

    const confirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${order.id}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(confirmRes.statusCode, confirmRes.body).toBe(200);
    const pickingId = (
      ActionExecuteResponseSchema.parse(confirmRes.json()).result as { picking_id: string }
    ).picking_id;
    expect(pickingId).toBeTruthy();

    // Verify confirm_sales_order populated move.unit_cost from product.standard_cost (400.0000) and tagged notes
    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=100",
      headers: dataHeaders(),
    });
    const outMove = (movesRes.json() as { data: StockMoveRow[] }).data.find(
      (m) => m.picking_id === pickingId,
    );
    expect(outMove).toBeDefined();
    expect(outMove?.unit_cost).toBe("400.0000");
    expect(outMove?.notes).toBe(`so_line:${line.id}`);

    // Validate full delivery -> SVL must use srcQ.unit_cost (420.0000), value = -840.00 (NOT -2000.00!)
    const valRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(valRes.statusCode, valRes.body).toBe(200);

    const svlRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_valuation_layer?limit=100",
      headers: dataHeaders(),
    });
    const svl = (svlRes.json() as { data: ValuationLayerRow[] }).data.find(
      (l) => l.picking_id === pickingId,
    );
    expect(svl).toBeDefined();
    expect(svl?.quantity).toBe("-2.0000");
    expect(svl?.unit_cost).toBe("420.0000");
    expect(svl?.value).toBe("-840.00");
  }, 30_000);

  it("D422: validating partial then remaining deliveries increments sales_order_line.qty_delivered and transitions delivery_status (pending -> shipped -> delivered)", async () => {
    const prodId = await createCatalogProduct({
      sku: "M84-SYNC-01",
      name: "SO Sync Chair",
      costPrice: "50.00",
      salePrice: "120.00",
    });

    const quantRes = await app.inject({
      method: "POST",
      url: "/data/inventory/stock_quant",
      headers: dataHeaders(),
      payload: {
        product_id: prodId,
        location_id: locIds.stock,
        quantity: "20.0000",
        reserved_quantity: "0.0000",
        unit_cost: "50.0000",
      },
    });
    expect(quantRes.statusCode, quantRes.body).toBe(201);

    const { order, line } = await createDraftSalesOrderWithLine({
      title: "M84 Partial Delivery Sync Order",
      catalogProductId: prodId,
      quantity: 10,
      unitPrice: "120.00",
    });

    const confirmRes = await app.inject({
      method: "POST",
      url: `/data/sales/sales_order/${order.id}/actions/confirm_sales_order`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(confirmRes.statusCode, confirmRes.body).toBe(200);
    const pickingId = (
      ActionExecuteResponseSchema.parse(confirmRes.json()).result as { picking_id: string }
    ).picking_id;

    // 1. Partial delivery: 4 of 10 with create_backorder
    const movesRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_move?limit=100",
      headers: dataHeaders(),
    });
    const firstMove = (movesRes.json() as { data: StockMoveRow[] }).data.find(
      (m) => m.picking_id === pickingId,
    );
    expect(firstMove).toBeDefined();

    const patchFirstRes = await app.inject({
      method: "PATCH",
      url: `/data/inventory/stock_move/${firstMove?.id ?? ""}`,
      headers: { ...dataHeaders(), "if-match": `"${firstMove?.updatedAt ?? ""}"` },
      payload: { qty_done: "4.0000" },
    });
    expect(patchFirstRes.statusCode, patchFirstRes.body).toBe(200);

    const valPartialRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingId}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: { payload: { autoFillDone: false, backorderDecision: "create_backorder" } },
    });
    expect(valPartialRes.statusCode, valPartialRes.body).toBe(200);
    const backorderId = (
      ActionExecuteResponseSchema.parse(valPartialRes.json()).result as {
        backorderId: string | null;
      }
    ).backorderId;
    expect(backorderId).toBeTruthy();

    const soAfterPartial = (
      (
        await app.inject({
          method: "GET",
          url: `/data/sales/sales_order/${order.id}`,
          headers: dataHeaders(),
        })
      ).json() as { data: SalesOrderRow }
    ).data;
    expect(soAfterPartial.delivery_status).toBe("shipped");

    const lineAfterPartial = (
      (
        await app.inject({
          method: "GET",
          url: `/data/sales/sales_order_line/${line.id}`,
          headers: dataHeaders(),
        })
      ).json() as { data: SalesOrderLineRow }
    ).data;
    expect(lineAfterPartial.qty_delivered).toBe("4.0000");

    // 2. Remaining delivery: validate backorder for remaining 6 -> delivered
    const valBoRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${backorderId ?? ""}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(valBoRes.statusCode, valBoRes.body).toBe(200);

    const soAfterFull = (
      (
        await app.inject({
          method: "GET",
          url: `/data/sales/sales_order/${order.id}`,
          headers: dataHeaders(),
        })
      ).json() as { data: SalesOrderRow }
    ).data;
    expect(soAfterFull.delivery_status).toBe("delivered");

    const lineAfterFull = (
      (
        await app.inject({
          method: "GET",
          url: `/data/sales/sales_order_line/${line.id}`,
          headers: dataHeaders(),
        })
      ).json() as { data: SalesOrderLineRow }
    ).data;
    expect(lineAfterFull.qty_delivered).toBe("10.0000");
  }, 30_000);

  it("D423: partial delivery with backorder_policy='ask' opens validate_picking_backorder_wizard; create_backorder creates Ready backorder while no_backorder validates without one", async () => {
    const prodId = await createCatalogProduct({
      sku: "M84-WIZ-01",
      name: "Backorder Wizard Item",
      costPrice: "15.00",
      salePrice: "40.00",
    });

    const wizardsRes = await app.inject({
      method: "GET",
      url: `/meta/wizards?appId=${inventoryAppId}`,
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
    });
    expect(wizardsRes.statusCode, wizardsRes.body).toBe(200);
    const wizards = (wizardsRes.json() as { data: WizardRow[] }).data;
    const boWizard = wizards.find((w) => w.name === "validate_picking_backorder_wizard");
    expect(boWizard).toBeDefined();

    // Helper to create a partial picking with backorder_policy='ask'
    const makePartialPicking = async (): Promise<string> => {
      const pickRes = await app.inject({
        method: "POST",
        url: "/data/inventory/stock_picking",
        headers: dataHeaders(),
        payload: {
          operation_type_id: opTypeIds.deliveries,
          warehouse_id: warehouseId,
          src_location_id: locIds.stock,
          dst_location_id: locIds.customers,
          scheduled_date: "2026-12-28",
          status: "draft",
        },
      });
      expect(pickRes.statusCode, pickRes.body).toBe(201);
      const createdPick = (pickRes.json() as { data: PickingRow }).data;
      const pid = createdPick.id;

      const readyRes = await app.inject({
        method: "POST",
        url: `/data/inventory/stock_picking/${pid}/transitions/mark_ready`,
        headers: { ...dataHeaders(), "if-match": `"${createdPick.updatedAt}"` },
        payload: {},
      });
      expect(readyRes.statusCode, readyRes.body).toBe(200);

      const moveRes = await app.inject({
        method: "POST",
        url: "/data/inventory/stock_move",
        headers: dataHeaders(),
        payload: {
          picking_id: pid,
          move_type: "delivery",
          catalog_product_id: prodId,
          src_location_id: locIds.stock,
          dst_location_id: locIds.customers,
          quantity: 10,
          qty_demand: "10.0000",
          qty_done: "3.0000",
          unit_cost: "15.0000",
          move_date: "2026-12-28",
          status: "draft",
        },
      });
      expect(moveRes.statusCode, moveRes.body).toBe(201);
      return pid;
    };

    // Case 1: validate_picking without decision -> opens wizard, does NOT mark picking done
    const pickingA = await makePartialPicking();
    const askRes = await app.inject({
      method: "POST",
      url: `/data/inventory/stock_picking/${pickingA}/actions/validate_picking`,
      headers: dataHeaders(),
      payload: {},
    });
    expect(askRes.statusCode, askRes.body).toBe(200);
    const askParsed = ActionExecuteResponseSchema.parse(askRes.json());
    expect(
      askParsed.uiEffects.some(
        (e) => e.type === "openWizard" && e.wizard === "validate_picking_backorder_wizard",
      ),
    ).toBe(true);
    const pickAAfterAsk = (
      (
        await app.inject({
          method: "GET",
          url: `/data/inventory/stock_picking/${pickingA}`,
          headers: dataHeaders(),
        })
      ).json() as { data: PickingRow }
    ).data;
    expect(pickAAfterAsk.status).toBe("ready");

    // Submit wizard with create_backorder -> creates Ready backorder for 7.0000
    const submitCreateRes = await app.inject({
      method: "POST",
      url: "/data/inventory/wizards/validate_picking_backorder_wizard/submit",
      headers: dataHeaders(),
      payload: {
        model: "stock_picking",
        recordId: pickingA,
        values: { decision: "create_backorder" },
      },
    });
    expect(submitCreateRes.statusCode, submitCreateRes.body).toBe(200);
    const createResult = ActionExecuteResponseSchema.parse(submitCreateRes.json()).result as {
      backorderId: string | null;
    };
    expect(createResult.backorderId).toBeTruthy();

    // Case 2: submit wizard with no_backorder -> validates without creating backorder
    const pickingB = await makePartialPicking();
    const submitNoBoRes = await app.inject({
      method: "POST",
      url: "/data/inventory/wizards/validate_picking_backorder_wizard/submit",
      headers: dataHeaders(),
      payload: {
        model: "stock_picking",
        recordId: pickingB,
        values: { decision: "no_backorder" },
      },
    });
    expect(submitNoBoRes.statusCode, submitNoBoRes.body).toBe(200);
    const noBoResult = ActionExecuteResponseSchema.parse(submitNoBoRes.json()).result as {
      backorderId: string | null;
    };
    expect(noBoResult.backorderId).toBeNull();

    const pickBAfter = (
      (
        await app.inject({
          method: "GET",
          url: `/data/inventory/stock_picking/${pickingB}`,
          headers: dataHeaders(),
        })
      ).json() as { data: PickingRow }
    ).data;
    expect(pickBAfter.status).toBe("done");
  }, 30_000);
});
