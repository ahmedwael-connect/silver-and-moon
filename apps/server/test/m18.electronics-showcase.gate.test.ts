import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  seedElectronicsShowcase,
  SHOWCASE_PASSWORD,
} from "../../../showcase/electronics-store/seed.js";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const execFileAsync = promisify(execFile);

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");
const VALIDATOR_PATH = path.join(
  REPO_ROOT,
  "skills",
  "silver-and-moon",
  "scripts",
  "validate-smapp.mjs",
);
const SHOWCASE_DIR = path.join(REPO_ROOT, "showcase", "electronics-store");
const APP_ORIGIN = "http://localhost:5173";

interface SessionClient {
  cookie: string;
  headers: (companyId?: string) => Record<string, string>;
}

describe("M18 Electronics Store Full Showcase ERP — Gate (B49–B54)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;

  let retailCompanyId: string;
  let onlineCompanyId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    app = await buildApp({
      db,
      logger: false,
      appOrigin: APP_ORIGIN,
      enableDevAuth: false,
    });
    await app.ready();
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  async function loginAs(email: string): Promise<SessionClient> {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { origin: APP_ORIGIN },
      payload: { email, password: SHOWCASE_PASSWORD },
    });
    expect(res.statusCode, `Login failed for ${email}: ${res.body}`).toBe(200);
    const rawCookies = res.headers["set-cookie"];
    const cookie = (Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [])
      .map((c) => c.split(";")[0])
      .join("; ");
    return {
      cookie,
      headers: (companyId = retailCompanyId): Record<string, string> => ({
        cookie,
        origin: APP_ORIGIN,
        "x-company-id": companyId,
      }),
    };
  }

  it("B49: validate-smapp.mjs succeeds on all 4 Electronics Store .smapp packages in topological order", async () => {
    const smappFiles = fs
      .readdirSync(SHOWCASE_DIR)
      .filter((f) => f.endsWith(".smapp"))
      .sort()
      .map((f) => path.join(SHOWCASE_DIR, f));

    expect(smappFiles).toHaveLength(4);

    const { stdout } = await execFileAsync(process.execPath, [VALIDATOR_PATH, ...smappFiles], {
      cwd: REPO_ROOT,
    });
    expect(stdout).toContain("electro_catalog@1.0.0");
    expect(stdout).toContain("electro_inventory@1.0.0");
    expect(stdout).toContain("electro_sales@1.0.0");
    expect(stdout).toContain("electro_service@1.0.0");
    expect(stdout).toContain(
      "Topological install order: electro_catalog -> electro_inventory -> electro_sales -> electro_service",
    );
  });

  it("B50: seedElectronicsShowcase seeds 2 companies, 5 users, 4 apps, records, and saved views idempotently and supports --reset", async () => {
    const first = await seedElectronicsShowcase({ db, reset: false });
    expect(Object.keys(first.companies).sort()).toEqual(["ONLINE", "RETAIL"]);
    expect(Object.keys(first.users)).toHaveLength(5);
    expect(first.appsInstalled).toHaveLength(4);
    expect(first.recordsSeeded).toBeGreaterThanOrEqual(20);
    expect(first.savedViewsSeeded).toBe(6);

    retailCompanyId = first.companies.RETAIL ?? "";
    onlineCompanyId = first.companies.ONLINE ?? "";
    expect(retailCompanyId).toMatch(/^[0-9a-f-]{36}$/);
    expect(onlineCompanyId).toMatch(/^[0-9a-f-]{36}$/);

    // Re-run without reset must be idempotent
    const second = await seedElectronicsShowcase({ db, reset: false });
    expect(second.appsInstalled).toHaveLength(0);
    expect(second.recordsSeeded).toBe(0);
    expect(second.savedViewsSeeded).toBe(0);

    // Reset rebuilds cleanly
    const resetRun = await seedElectronicsShowcase({ db, reset: true });
    expect(resetRun.appsInstalled).toHaveLength(4);
    expect(resetRun.recordsSeeded).toBeGreaterThanOrEqual(20);
    expect(resetRun.savedViewsSeeded).toBe(6);

    retailCompanyId = resetRun.companies.RETAIL ?? "";
    onlineCompanyId = resetRun.companies.ONLINE ?? "";

    // Verify all 3 M15 saved view names exist in RETAIL
    const viewRows = await db
      .selectFrom("_sys_saved_views")
      .select(["name"])
      .where("company_id", "=", retailCompanyId)
      .execute();
    const viewNames = viewRows.map((v) => v.name).sort();
    expect(viewNames).toEqual(["High Priority Repairs", "My Draft Orders", "Pending Approvals"]);
  }, 60_000);

  it("B51: App-level & model-level RBAC boundaries are enforced across all 5 showcase accounts", async () => {
    const ceo = await loginAs("ceo@novatech.demo");
    const manager = await loginAs("manager@novatech.demo");
    const salesRep = await loginAs("sales@novatech.demo");
    const warehouse = await loginAs("warehouse@novatech.demo");
    const tech = await loginAs("tech@novatech.demo");

    const getAppNames = async (session: SessionClient): Promise<string[]> => {
      const res = await app.inject({
        method: "GET",
        url: "/catalog",
        headers: session.headers(retailCompanyId),
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { apps: Array<{ apiName: string }> };
      return body.apps.map((a) => a.apiName).sort();
    };

    expect(await getAppNames(ceo)).toEqual([
      "electro_catalog",
      "electro_inventory",
      "electro_sales",
      "electro_service",
    ]);
    expect(await getAppNames(manager)).toEqual([
      "electro_catalog",
      "electro_sales",
      "electro_service",
    ]);
    expect(await getAppNames(salesRep)).toEqual(["electro_catalog", "electro_sales"]);
    expect(await getAppNames(warehouse)).toEqual(["electro_catalog", "electro_inventory"]);
    expect(await getAppNames(tech)).toEqual(["electro_catalog", "electro_service"]);

    // Lina (service_tech) cannot access electro_sales or electro_inventory data,
    // but CAN read/create/update repair_ticket cleanly
    const techSalesDenied = await app.inject({
      method: "GET",
      url: "/data/electro_sales/sales_order",
      headers: tech.headers(retailCompanyId),
    });
    expect(techSalesDenied.statusCode).toBe(403);

    const techInvDenied = await app.inject({
      method: "GET",
      url: "/data/electro_inventory/stock_move",
      headers: tech.headers(retailCompanyId),
    });
    expect(techInvDenied.statusCode).toBe(403);

    const techTickets = await app.inject({
      method: "GET",
      url: "/data/electro_service/repair_ticket",
      headers: tech.headers(retailCompanyId),
    });
    expect(techTickets.statusCode).toBe(200);
    const firstTicket = (techTickets.json() as { data: Array<{ id: string; status: string }> })
      .data[0];
    expect(firstTicket).toBeDefined();

    // Tech advances intake -> diagnosing
    const diagRes = await app.inject({
      method: "POST",
      url: `/data/electro_service/repair_ticket/${firstTicket?.id ?? ""}/transitions/start_diagnosis`,
      headers: tech.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(diagRes.statusCode, diagRes.body).toBe(200);
    expect((diagRes.json() as { record: { status: string } }).record.status).toBe("diagnosing");

    // Sales rep cannot create products in catalog (read-only)
    const repCreateProd = await app.inject({
      method: "POST",
      url: "/data/electro_catalog/product",
      headers: salesRep.headers(retailCompanyId),
      payload: {
        name: "Unauthorized Product",
        category: "accessories",
        cost_usd: "10.00",
        price_usd: "20.00",
      },
    });
    expect(repCreateProd.statusCode).toBe(403);
  });

  it("B52: Sales Order approval workflow & post-submission edit restrictions are enforced", async () => {
    const salesRep = await loginAs("sales@novatech.demo");
    const manager = await loginAs("manager@novatech.demo");

    // Pick a customer and product
    const custRes = await app.inject({
      method: "GET",
      url: "/data/electro_sales/customer?limit=1",
      headers: salesRep.headers(retailCompanyId),
    });
    expect(custRes.statusCode).toBe(200);
    const customerId = (custRes.json() as { data: Array<{ id: string }> }).data[0]?.id ?? "";

    const prodRes = await app.inject({
      method: "GET",
      url: "/data/electro_catalog/product?limit=1",
      headers: salesRep.headers(retailCompanyId),
    });
    expect(prodRes.statusCode).toBe(200);
    const prod = (prodRes.json() as { data: Array<{ id: string; price_usd: string }> }).data[0];
    expect(prod).toBeDefined();

    // Sales rep creates a draft order
    const createRes = await app.inject({
      method: "POST",
      url: "/data/electro_sales/sales_order",
      headers: salesRep.headers(retailCompanyId),
      payload: {
        customer_id: customerId,
        order_date: "2026-12-08",
        discount_pct: "0.00",
        lines: {
          create: [
            {
              product_id: prod?.id,
              qty: 2,
              unit_price: prod?.price_usd ?? "100.00",
            },
          ],
        },
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const order = (
      createRes.json() as { data: { id: string; status: string; order_number: string } }
    ).data;
    expect(order.status).toBe("draft");
    expect(order.order_number).toMatch(/^SO-2026-\d{4}$/);

    // Sales rep submits draft -> pending_approval
    const submitRes = await app.inject({
      method: "POST",
      url: `/data/electro_sales/sales_order/${order.id}/transitions/submit_for_approval`,
      headers: salesRep.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(submitRes.statusCode, submitRes.body).toBe(200);
    expect((submitRes.json() as { record: { status: string } }).record.status).toBe(
      "pending_approval",
    );

    // Sales rep is BLOCKED from editing once submitted
    const repEditBlocked = await app.inject({
      method: "PATCH",
      url: `/data/electro_sales/sales_order/${order.id}`,
      headers: salesRep.headers(retailCompanyId),
      payload: { discount_pct: "25.00" },
    });
    expect(repEditBlocked.statusCode).toBeGreaterThanOrEqual(400);

    // Sales rep is BLOCKED from approving
    const repApproveBlocked = await app.inject({
      method: "POST",
      url: `/data/electro_sales/sales_order/${order.id}/transitions/approve_order`,
      headers: salesRep.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(repApproveBlocked.statusCode).toBe(403);

    // Sales manager approves & issues invoice
    const approveRes = await app.inject({
      method: "POST",
      url: `/data/electro_sales/sales_order/${order.id}/transitions/approve_order`,
      headers: manager.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(approveRes.statusCode, approveRes.body).toBe(200);
    expect((approveRes.json() as { record: { status: string } }).record.status).toBe("approved");

    const invoiceRes = await app.inject({
      method: "POST",
      url: `/data/electro_sales/sales_order/${order.id}/transitions/issue_invoice`,
      headers: manager.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(invoiceRes.statusCode, invoiceRes.body).toBe(200);
    expect((invoiceRes.json() as { record: { status: string } }).record.status).toBe("invoiced");
  });

  it("B53: Scripting v2 (lib:pricing_lib, on_load, field_change, db.getLines), O2M/M2M, payment wizard, and confirm_stock_move execute cleanly", async () => {
    const manager = await loginAs("manager@novatech.demo");
    const warehouse = await loginAs("warehouse@novatech.demo");

    // 1. Test on_load + field_change on sales_order
    const custList = await app.inject({
      method: "GET",
      url: "/data/electro_sales/customer?limit=10",
      headers: manager.headers(retailCompanyId),
    });
    const customers = (custList.json() as { data: Array<{ id: string; tier: string }> }).data;
    const vipCustomer = customers.find((c) => c.tier === "vip") ?? customers[0];
    expect(vipCustomer).toBeDefined();

    const onLoadRes = await app.inject({
      method: "POST",
      url: "/data/electro_sales/sales_order/on-load",
      headers: manager.headers(retailCompanyId),
      payload: {
        values: {
          customer_id: vipCustomer?.id,
          order_date: "2026-12-01",
          total_usd: "2500.00",
        },
      },
    });
    expect(onLoadRes.statusCode, onLoadRes.body).toBe(200);
    const onLoadBody = onLoadRes.json() as {
      updates: { due_date?: string };
      fieldOverrides?: Record<string, { required?: boolean }>;
    };
    expect(onLoadBody.updates.due_date).toBe("2026-12-31");
    expect(onLoadBody.fieldOverrides?.approval_note?.required).toBe(true);

    // 2. Test field_change on sales_order_line (auto-populates unit_price from product)
    const prodList = await app.inject({
      method: "GET",
      url: "/data/electro_catalog/product?limit=1",
      headers: manager.headers(retailCompanyId),
    });
    const product = (
      prodList.json() as {
        data: Array<{ id: string; price_usd: string; stock_qty: number; tag_ids?: string[] }>;
      }
    ).data[0];
    expect(product).toBeDefined();
    expect(Array.isArray(product?.tag_ids)).toBe(true);

    const lineChangeRes = await app.inject({
      method: "POST",
      url: "/data/electro_sales/sales_order_line/field-change",
      headers: manager.headers(retailCompanyId),
      payload: {
        field: "product_id",
        values: { product_id: product?.id },
      },
    });
    expect(lineChangeRes.statusCode, lineChangeRes.body).toBe(200);
    expect((lineChangeRes.json() as { values: { unit_price: string } }).values.unit_price).toBe(
      product?.price_usd,
    );

    // 3. Test record_payment_wizard on an approved order (via PATCH recalc with db.getLines + wizard submit)
    const ordersRes = await app.inject({
      method: "GET",
      url: "/data/electro_sales/sales_order?limit=10",
      headers: manager.headers(retailCompanyId),
    });
    const draftOrPending = (
      ordersRes.json() as { data: Array<{ id: string; status: string; total_usd: string }> }
    ).data.find((o) => o.status === "pending_approval" || o.status === "draft");
    expect(draftOrPending).toBeDefined();

    // Manager patches discount_pct -> triggers before_update + db.getLines + lib:pricing_lib
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/electro_sales/sales_order/${draftOrPending?.id ?? ""}`,
      headers: manager.headers(retailCompanyId),
      payload: { discount_pct: "10.00" },
    });
    expect(patchRes.statusCode, patchRes.body).toBe(200);

    // Submit payment wizard on that order
    const wizRes = await app.inject({
      method: "POST",
      url: "/data/electro_sales/wizards/record_payment_wizard/submit",
      headers: manager.headers(retailCompanyId),
      payload: {
        recordId: draftOrPending?.id,
        values: { amount_usd: "100.00", payment_note: "Deposit" },
      },
    });
    expect(wizRes.statusCode, wizRes.body).toBe(200);

    // 4. Test confirm_stock_move atomically increments product.stock_qty
    const moveRes = await app.inject({
      method: "GET",
      url: "/data/electro_inventory/stock_move?limit=1",
      headers: warehouse.headers(retailCompanyId),
    });
    expect(moveRes.statusCode).toBe(200);
    const move = (
      moveRes.json() as {
        data: Array<{ id: string; product_id: string; qty: number; status: string }>;
      }
    ).data[0];
    expect(move?.status).toBe("draft");

    const prodBefore = await app.inject({
      method: "GET",
      url: `/data/electro_catalog/product/${move?.product_id ?? ""}`,
      headers: warehouse.headers(retailCompanyId),
    });
    const qtyBefore = Number(
      (prodBefore.json() as { data: { stock_qty: number } }).data.stock_qty ?? 0,
    );

    const confirmRes = await app.inject({
      method: "POST",
      url: `/data/electro_inventory/stock_move/${move?.id ?? ""}/transitions/confirm_stock_move`,
      headers: warehouse.headers(retailCompanyId),
      payload: { confirmed: true },
    });
    expect(confirmRes.statusCode, confirmRes.body).toBe(200);
    expect((confirmRes.json() as { record: { status: string } }).record.status).toBe("done");

    const prodAfter = await app.inject({
      method: "GET",
      url: `/data/electro_catalog/product/${move?.product_id ?? ""}`,
      headers: warehouse.headers(retailCompanyId),
    });
    const qtyAfter = Number(
      (prodAfter.json() as { data: { stock_qty: number } }).data.stock_qty ?? 0,
    );
    expect(qtyAfter).toBe(qtyBefore + (move?.qty ?? 0));
  });

  it("B54: Multi-company RLS isolation enforces strict separation between NovaTech Retail and NovaTech Online", async () => {
    const ceo = await loginAs("ceo@novatech.demo");

    // Shared brands are visible in both companies
    const retailBrands = await app.inject({
      method: "GET",
      url: "/data/electro_catalog/brand",
      headers: ceo.headers(retailCompanyId),
    });
    const onlineBrands = await app.inject({
      method: "GET",
      url: "/data/electro_catalog/brand",
      headers: ceo.headers(onlineCompanyId),
    });
    expect(retailBrands.statusCode).toBe(200);
    expect(onlineBrands.statusCode).toBe(200);
    expect((retailBrands.json() as { data: unknown[] }).data.length).toBe(
      (onlineBrands.json() as { data: unknown[] }).data.length,
    );

    // Company-scoped sales orders in RETAIL are invisible (404) when queried with ONLINE x-company-id
    const retailOrders = await app.inject({
      method: "GET",
      url: "/data/electro_sales/sales_order",
      headers: ceo.headers(retailCompanyId),
    });
    expect(retailOrders.statusCode).toBe(200);
    const retailOrderId = (retailOrders.json() as { data: Array<{ id: string }> }).data[0]?.id;
    expect(retailOrderId).toBeDefined();

    const crossCompanyRead = await app.inject({
      method: "GET",
      url: `/data/electro_sales/sales_order/${retailOrderId ?? ""}`,
      headers: ceo.headers(onlineCompanyId),
    });
    expect(crossCompanyRead.statusCode).toBe(404);

    // Verify Postgres FORCE ROW LEVEL SECURITY is active on showcase tables
    const rlsCheck = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname LIKE 'a_%'
        AND c.relname LIKE 'm_%'
        AND c.relforcerowsecurity = true
    `.execute(db);
    expect(Number(rlsCheck.rows[0]?.count ?? 0)).toBeGreaterThanOrEqual(7);
  });
});
