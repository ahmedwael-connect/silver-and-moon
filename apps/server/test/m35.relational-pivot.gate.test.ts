import type { AuthUser, CatalogResponse, PivotResult } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const DEV_HEADERS = {
  authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "content-type": "application/json",
};

describe("M35 Relational Intelligence, Group-By Subtotals & 2D Pivot (D217–D222)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let appId: string;
  let customerModelId: string;
  let orderModelId: string;
  let orderModelRev: number;
  let mainCompanyId: string;
  let restrictedToken: string;
  let noCustomerToken: string;
  let acmeId: string;
  let betaId: string;
  let order1Id: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    await runMigrations(db);
    const config = loadConfig({
      DATABASE_URL: uri,
      NODE_ENV: "test",
      DEV_BEARER_TOKEN: TEST_DEV_TOKEN,
    });
    app = await buildApp({
      db,
      databaseUrl: uri,
      version: config.APP_VERSION,
      appOrigin: "http://localhost:5173",
      enableDevAuth: true,
      devApiToken: TEST_DEV_TOKEN,
      scryptN: 1024,
    });
    await app.ready();

    // Lookup MAIN company
    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: DEV_HEADERS,
    });
    const companiesBody = companiesRes.json<{ data: Array<{ id: string; code: string }> }>();
    mainCompanyId = companiesBody.data.find((c) => c.code === "MAIN")?.id ?? "";
    expect(mainCompanyId).toBeTruthy();

    // Create app
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: DEV_HEADERS,
      payload: { apiName: "m35_sales", label: "M35 Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = appRes.json<{ id: string }>().id;

    // Create customer model with a restricted tax_id field
    const custRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: DEV_HEADERS,
      payload: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "country", label: "Country", type: "text", required: false },
          {
            apiName: "tax_id",
            label: "Tax ID",
            type: "text",
            required: false,
            readableRoles: ["admin"],
          },
        ],
      },
    });
    expect(custRes.statusCode).toBe(201);
    customerModelId = custRes.json<{ id: string }>().id;

    // Create order model referencing customer
    const ordRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: DEV_HEADERS,
      payload: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "confirmed", label: "Confirmed" },
              ],
            },
          },
          { apiName: "order_date", label: "Order Date", type: "date" },
          { apiName: "total", label: "Total", type: "number" },
          {
            apiName: "margin",
            label: "Margin",
            type: "number",
            readableRoles: ["admin"],
          },
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: customerModelId, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(ordRes.statusCode).toBe(201);
    const ordBody = ordRes.json<{ id: string; revision: number }>();
    orderModelId = ordBody.id;
    orderModelRev = ordBody.revision;

    // Grant permissions for two non-admin roles
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: DEV_HEADERS,
      payload: {
        role: "sales_rep",
        modelId: customerModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: DEV_HEADERS,
      payload: {
        role: "sales_rep",
        modelId: orderModelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
    });
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: DEV_HEADERS,
      payload: {
        role: "order_only",
        modelId: orderModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });

    // Create users and log them in
    const createAndLogin = async (email: string, role: string): Promise<string> => {
      const uRes = await app.inject({
        method: "POST",
        url: "/admin/users",
        headers: DEV_HEADERS,
        payload: {
          email,
          displayName: role,
          password: "m35-password-123",
          roles: [role],
          companyIds: [mainCompanyId],
        },
      });
      expect(uRes.statusCode).toBe(201);
      const loginRes = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email, password: "m35-password-123" },
      });
      expect(loginRes.statusCode).toBe(200);
      const setCookies = loginRes.headers["set-cookie"];
      const cookieList = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
      return cookieList.map((c) => c.split(";")[0]).join("; ");
    };

    restrictedToken = await createAndLogin("m35-rep@example.com", "sales_rep");
    noCustomerToken = await createAndLogin("m35-orderonly@example.com", "order_only");

    // Seed customers
    const acmeRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/customer",
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      payload: { name: "Acme Nile", country: "EG", tax_id: "EG-SECRET-999" },
    });
    expect(acmeRes.statusCode).toBe(201);
    acmeId = acmeRes.json<{ data: { id: string } }>().data.id;

    const betaRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/customer",
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      payload: { name: "Beta Gulf", country: "AE", tax_id: "AE-SECRET-111" },
    });
    expect(betaRes.statusCode).toBe(201);
    betaId = betaRes.json<{ data: { id: string } }>().data.id;

    // Seed orders
    const o1 = await app.inject({
      method: "POST",
      url: "/data/m35_sales/order",
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      payload: {
        number: "SO-001",
        status: "confirmed",
        order_date: "2026-01-15",
        total: 100,
        margin: 25,
        customer_id: acmeId,
      },
    });
    expect(o1.statusCode).toBe(201);
    order1Id = o1.json<{ data: { id: string } }>().data.id;

    await app.inject({
      method: "POST",
      url: "/data/m35_sales/order",
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
      payload: {
        number: "SO-002",
        status: "draft",
        order_date: "2026-02-10",
        total: 250,
        margin: 50,
        customer_id: betaId,
      },
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("D217: 1-hop M2O dot-path filtering enforces target ACL, readableRoles, and rejects >1 hop", async () => {
    const filterEg = encodeURIComponent(
      JSON.stringify({ field: "customer_id.country", op: "eq", value: "EG" }),
    );
    const okRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order?filter=${filterEg}`,
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(okRes.statusCode).toBe(200);
    const rows = okRes.json<{ data: Array<{ number: string }> }>().data;
    expect(rows.map((r) => r.number)).toEqual(["SO-001"]);

    // Target model read denied -> 403
    const deniedModelRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order?filter=${filterEg}`,
      headers: {
        cookie: noCustomerToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(deniedModelRes.statusCode).toBe(403);

    // Target field unreadable -> 403 FIELD_ACCESS_DENIED
    const filterSecret = encodeURIComponent(
      JSON.stringify({ field: "customer_id.tax_id", op: "eq", value: "EG-SECRET-999" }),
    );
    const deniedFieldRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order?filter=${filterSecret}`,
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(deniedFieldRes.statusCode).toBe(403);

    // >1 hop rejected cleanly
    const tooDeep = encodeURIComponent(
      JSON.stringify({ field: "customer_id.parent.name", op: "eq", value: "X" }),
    );
    const deepRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order?filter=${tooDeep}`,
      headers: DEV_HEADERS,
    });
    expect(deepRes.statusCode).toBe(400);
  });

  it("D218: ?q= quick search matches expanded 1-hop M2O display labels while respecting target read ACL", async () => {
    const canSeeRes = await app.inject({
      method: "GET",
      url: "/data/m35_sales/order?q=Acme%20Nile",
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(canSeeRes.statusCode).toBe(200);
    expect(canSeeRes.json<{ data: Array<{ number: string }> }>().data.map((r) => r.number)).toEqual(
      ["SO-001"],
    );

    // Actor without customer read permission cannot discover orders via customer name
    const hiddenRes = await app.inject({
      method: "GET",
      url: "/data/m35_sales/order?q=Acme%20Nile",
      headers: {
        cookie: noCustomerToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(hiddenRes.statusCode).toBe(200);
    expect(hiddenRes.json<{ data: unknown[] }>().data).toEqual([]);
  });

  it("D219: displayTemplate validation rejects unknown placeholders, persists, and exposes in /catalog", async () => {
    const badRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/settings`,
      headers: DEV_HEADERS,
      payload: {
        baseRevision: orderModelRev,
        displayTemplate: "{number} — {does_not_exist}",
      },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json<{ error: { code: string } }>().error.code).toBe("SETTINGS_INVALID");

    const okRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/settings`,
      headers: DEV_HEADERS,
      payload: {
        baseRevision: orderModelRev,
        displayTemplate: "{number} — {customer_id}",
      },
    });
    expect(okRes.statusCode).toBe(200);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: DEV_HEADERS,
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json<CatalogResponse>();
    const orderCat = catalog.apps
      .find((a) => a.apiName === "m35_sales")
      ?.models.find((m) => m.apiName === "order");
    expect(orderCat?.displayTemplate).toBe("{number} — {customer_id}");
  });

  it("D220: Print template auto-expands 1-hop M2O fields while stripping unreadable target fields", async () => {
    const tplRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: DEV_HEADERS,
      payload: {
        modelId: orderModelId,
        name: "order_rel_tpl",
        label: "Order Rel Template",
        paperSize: "A4",
        orientation: "portrait",
        direction: "ltr",
        htmlBody: "<p>{{record.customer_id.name}}|{{record.customer_id.tax_id}}</p>",
        css: "",
        enabled: true,
      },
    });
    expect(tplRes.statusCode).toBe(201);

    const repHtmlRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order/${order1Id}/print/order_rel_tpl?format=html`,
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
    });
    expect(repHtmlRes.statusCode).toBe(200);
    expect(repHtmlRes.body).toContain("Acme Nile");
    expect(repHtmlRes.body).not.toContain("EG-SECRET-999");

    const adminHtmlRes = await app.inject({
      method: "GET",
      url: `/data/m35_sales/order/${order1Id}/print/order_rel_tpl?format=html`,
      headers: { ...DEV_HEADERS, "x-company-id": mainCompanyId },
    });
    expect(adminHtmlRes.statusCode).toBe(200);
    expect(adminHtmlRes.body).toContain("EG-SECRET-999");
  });

  it("D221: 2-level aggregate group-by enforces M32 readableRoles on groupBy and metrics", async () => {
    const okRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/order/aggregate",
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
      payload: {
        groupBy: [{ field: "status" }, { field: "customer_id" }],
        metrics: [
          { fn: "count", alias: "cnt" },
          { fn: "sum", field: "total", alias: "sum_total" },
        ],
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json<{ rows: unknown[] }>().rows.length).toBe(2);

    const deniedMetricRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/order/aggregate",
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
      payload: {
        groupBy: [{ field: "status" }],
        metrics: [{ fn: "sum", field: "margin", alias: "sum_margin" }],
      },
    });
    expect(deniedMetricRes.statusCode).toBe(403);
    expect(deniedMetricRes.json<{ error: { code: string } }>().error.code).toBe(
      "FIELD_ACCESS_DENIED",
    );
  });

  it("D222: POST /data/:app/:model/pivot returns 2D matrix with M2O labels, date buckets, totals, and M32 ACL", async () => {
    const okRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/order/pivot",
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
      payload: {
        row: { field: "customer_id" },
        col: { field: "order_date", dateBucket: "month" },
        measure: { fn: "sum", field: "total" },
      },
    });
    expect(okRes.statusCode).toBe(200);
    const pivot = okRes.json<PivotResult>();
    expect(pivot.grandTotal).toBe(350);
    expect(pivot.totalCount).toBe(2);
    expect(pivot.rows.map((r) => r.label)).toEqual(
      expect.arrayContaining(["Acme Nile", "Beta Gulf"]),
    );
    expect(pivot.cols.map((c) => c.key)).toEqual(["2026-01", "2026-02"]);
    expect(pivot.rowTotals[acmeId]).toBe(100);
    expect(pivot.rowTotals[betaId]).toBe(250);
    expect(pivot.colTotals["2026-01"]).toBe(100);
    expect(pivot.colTotals["2026-02"]).toBe(250);

    // Unreadable measure field denied
    const deniedRes = await app.inject({
      method: "POST",
      url: "/data/m35_sales/order/pivot",
      headers: {
        cookie: restrictedToken,
        origin: "http://localhost:5173",
        "x-company-id": mainCompanyId,
      },
      payload: {
        row: { field: "status" },
        measure: { fn: "sum", field: "margin" },
      },
    });
    expect(deniedRes.statusCode).toBe(403);
    const _unused: AuthUser | null = null;
    expect(_unused).toBeNull();
  });
});
