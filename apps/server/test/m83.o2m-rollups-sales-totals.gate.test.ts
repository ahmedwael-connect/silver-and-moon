import { SmappPackageSchema } from "@erp/shared";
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

interface SalesOrderRecord {
  id: string;
  order_number?: string;
  title?: string;
  quantity?: number | string | null;
  unit_price?: string | null;
  discount_pct?: string | null;
  tax_rate?: string | null;
  subtotal?: string | null;
  tax_amount?: string | null;
  total?: string | null;
  line_count?: number | string | null;
  lines_total?: string | null;
  order_lines?: Array<{
    id: string;
    description: string;
    quantity: number | string;
    unit_price: string;
    discount_pct?: string;
    line_total: string;
  }>;
}

describe("M83 O2M Rollups, _draftLines Hooks & Lines-First Sales Totals — Server Gate (D416–D419)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;
  let contactId: string;

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m83@example.com",
      displayName: "Admin M83",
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
      payload: { email: "admin-m83@example.com", password: "Password123!" },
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

    await applyAppPackage(db, { package: contactsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: productsPkg, applyPermissions: true });
    await applyAppPackage(db, { package: salesPkg, applyPermissions: true });

    const contactRes = await app.inject({
      method: "POST",
      url: "/data/contacts/contact",
      headers: dataHeaders(),
      payload: {
        full_name: "M83 Test Customer",
        email: "customer-m83@example.com",
      },
    });
    expect(contactRes.statusCode, contactRes.body).toBe(201);
    contactId = (contactRes.json() as { data: { id: string } }).data.id;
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

  it("D416: POST /data/sales/sales_order with _draftLines persists child lines atomically, runs child hooks, and computes parent rollups + totals in DB", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "M83 Multi-Line Order",
        customer_id: contactId,
        order_date: "2026-12-28",
        tax_rate: "14.00",
        _draftLines: {
          order_lines: [
            { description: "Widget A", quantity: 2, unit_price: "100.00", discount_pct: "0.00" },
            { description: "Widget B", quantity: 1, unit_price: "250.00", discount_pct: "0.00" },
            { description: "Widget C", quantity: 3, unit_price: "50.00", discount_pct: "0.00" },
          ],
        },
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const created = (createRes.json() as { data: SalesOrderRecord }).data;

    // 2*100 + 1*250 + 3*50 = 600.00; 14% VAT = 84.00; total = 684.00
    expect(Number(created.line_count)).toBe(3);
    expect(created.lines_total).toBe("600.00");
    expect(created.subtotal).toBe("600.00");
    expect(created.tax_amount).toBe("84.00");
    expect(created.total).toBe("684.00");
    expect(created.order_lines).toHaveLength(3);

    // Verify persisted state in Postgres via fresh GET
    const getRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order/${created.id}`,
      headers: dataHeaders(),
    });
    expect(getRes.statusCode, getRes.body).toBe(200);
    const fetched = (getRes.json() as { data: SalesOrderRecord }).data;
    expect(Number(fetched.line_count)).toBe(3);
    expect(fetched.lines_total).toBe("600.00");
    expect(fetched.subtotal).toBe("600.00");
    expect(fetched.tax_amount).toBe("84.00");
    expect(fetched.total).toBe("684.00");
    expect(fetched.order_lines).toHaveLength(3);
  });

  it("D417: PATCH /data/sales/sales_order/:id with O2M create/update/delete executes child hooks and updates parent rollups + totals accurately", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "M83 Patch Diff Order",
        customer_id: contactId,
        order_date: "2026-12-28",
        tax_rate: "14.00",
        _draftLines: {
          order_lines: [
            { description: "Keep Line", quantity: 1, unit_price: "100.00", discount_pct: "0.00" },
            { description: "Remove Line", quantity: 1, unit_price: "50.00", discount_pct: "0.00" },
          ],
        },
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const created = (createRes.json() as { data: SalesOrderRecord }).data;
    const keepLine = created.order_lines?.find((l) => l.description === "Keep Line");
    const removeLine = created.order_lines?.find((l) => l.description === "Remove Line");
    expect(keepLine).toBeDefined();
    expect(removeLine).toBeDefined();

    // Update Keep Line (2 * 100 = 200), delete Remove Line, create New Line (1 * 300 = 300)
    // Expected: line_count=2, lines_total=500.00, subtotal=500.00, tax_amount=70.00, total=570.00
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order/${created.id}`,
      headers: dataHeaders(),
      payload: {
        order_lines: {
          delete: [removeLine?.id],
          update: [{ id: keepLine?.id, data: { quantity: 2 } }],
          create: [
            { description: "New Line", quantity: 1, unit_price: "300.00", discount_pct: "0.00" },
          ],
        },
      },
    });
    expect(patchRes.statusCode, patchRes.body).toBe(200);
    const patched = (patchRes.json() as { data: SalesOrderRecord }).data;
    expect(Number(patched.line_count)).toBe(2);
    expect(patched.lines_total).toBe("500.00");
    expect(patched.subtotal).toBe("500.00");
    expect(patched.tax_amount).toBe("70.00");
    expect(patched.total).toBe("570.00");
    expect(patched.order_lines).toHaveLength(2);

    // Also verify a subsequent header update does NOT zero out rollups!
    const notePatchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order/${created.id}`,
      headers: dataHeaders(),
      payload: { notes: "Keep rollups intact" },
    });
    expect(notePatchRes.statusCode, notePatchRes.body).toBe(200);
    const notePatched = (notePatchRes.json() as { data: SalesOrderRecord }).data;
    expect(Number(notePatched.line_count)).toBe(2);
    expect(notePatched.lines_total).toBe("500.00");
    expect(notePatched.subtotal).toBe("500.00");
    expect(notePatched.tax_amount).toBe("70.00");
    expect(notePatched.total).toBe("570.00");
  });

  it("D418: sales_order_line.line_total formula computes round(quantity * unit_price * (1 - discount_pct / 100), 2)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "M83 Discounted Line Order",
        customer_id: contactId,
        order_date: "2026-12-28",
        tax_rate: "14.00",
        _draftLines: {
          order_lines: [
            {
              description: "Enterprise Server",
              quantity: 4,
              unit_price: "25000.00",
              discount_pct: "10.00",
            },
          ],
        },
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const created = (createRes.json() as { data: SalesOrderRecord }).data;
    // 4 * 25,000 * (1 - 10/100) = 90,000.00; + 14% VAT (12,600.00) = 102,600.00
    expect(created.order_lines?.[0]?.line_total).toBe("90000.00");
    expect(Number(created.line_count)).toBe(1);
    expect(created.lines_total).toBe("90000.00");
    expect(created.subtotal).toBe("90000.00");
    expect(created.tax_amount).toBe("12600.00");
    expect(created.total).toBe("102600.00");

    // Verify updating discount_pct on the child line via direct PATCH updates line_total and parent
    const lineId = created.order_lines?.[0]?.id ?? "";
    const linePatchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales/sales_order_line/${lineId}`,
      headers: dataHeaders(),
      payload: { discount_pct: "20.00" },
    });
    expect(linePatchRes.statusCode, linePatchRes.body).toBe(200);
    const updatedLine = (linePatchRes.json() as { data: { line_total: string } }).data;
    expect(updatedLine.line_total).toBe("80000.00");

    const getOrderRes = await app.inject({
      method: "GET",
      url: `/data/sales/sales_order/${created.id}`,
      headers: dataHeaders(),
    });
    expect(getOrderRes.statusCode, getOrderRes.body).toBe(200);
    const orderAfter = (getOrderRes.json() as { data: SalesOrderRecord }).data;
    expect(Number(orderAfter.line_count)).toBe(1);
    expect(orderAfter.lines_total).toBe("80000.00");
    expect(orderAfter.subtotal).toBe("80000.00");
    expect(orderAfter.tax_amount).toBe("11200.00");
    expect(orderAfter.total).toBe("91200.00");
  });

  it("D419: sales_order allows creation without header quantity/unit_price when _draftLines are provided, while preserving single-line fallback when 0 lines exist", async () => {
    // 1. Multi-line order without header quantity or unit_price
    const multiLineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "M83 Lines-First No Header Qty/Price",
        customer_id: contactId,
        order_date: "2026-12-28",
        tax_rate: "14.00",
        _draftLines: {
          order_lines: [
            { description: "Service Fee", quantity: 2, unit_price: "500.00", discount_pct: "0.00" },
          ],
        },
      },
    });
    expect(multiLineRes.statusCode, multiLineRes.body).toBe(201);
    const multiLineOrder = (multiLineRes.json() as { data: SalesOrderRecord }).data;
    expect(Number(multiLineOrder.line_count)).toBe(1);
    expect(multiLineOrder.lines_total).toBe("1000.00");
    expect(multiLineOrder.subtotal).toBe("1000.00");
    expect(multiLineOrder.tax_amount).toBe("140.00");
    expect(multiLineOrder.total).toBe("1140.00");

    // 2. Single-line header fallback when 0 order_lines exist
    const singleLineRes = await app.inject({
      method: "POST",
      url: "/data/sales/sales_order",
      headers: dataHeaders(),
      payload: {
        title: "M83 Legacy Single-Line Fallback",
        customer_id: contactId,
        order_date: "2026-12-28",
        quantity: 3,
        unit_price: "200.00",
        discount_pct: "10.00",
        tax_rate: "14.00",
      },
    });
    expect(singleLineRes.statusCode, singleLineRes.body).toBe(201);
    const singleLineOrder = (singleLineRes.json() as { data: SalesOrderRecord }).data;
    // 3 * 200 * 0.9 = 540.00; + 14% VAT (75.60) = 615.60
    expect(Number(singleLineOrder.line_count)).toBe(0);
    expect(singleLineOrder.lines_total).toBe("0.00");
    expect(singleLineOrder.subtotal).toBe("540.00");
    expect(singleLineOrder.tax_amount).toBe("75.60");
    expect(singleLineOrder.total).toBe("615.60");
  });
});
