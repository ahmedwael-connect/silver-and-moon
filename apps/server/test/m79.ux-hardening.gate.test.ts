import { SmappPackageSchema } from "@erp/shared";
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

interface RecordEnvelope {
  data: Record<string, unknown> & { id: string };
}

interface ListEnvelope {
  data: Array<Record<string, unknown> & { id: string }>;
}

describe("M79 Odoo-Grade Form/List UX Polish & Hardening — Server Gate (D400–D401)", () => {
  let dbHandle: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminCookie: string;
  let companyId: string;

  const authHeaders = (extra?: Record<string, string>): Record<string, string> => ({
    cookie: adminCookie,
    origin: APP_ORIGIN,
    "x-company-id": companyId,
    ...(extra ?? {}),
  });

  async function installStarterApp(apiName: string, userId: string): Promise<void> {
    const rawPkg = await getStarterAppPackage(apiName);
    expect(rawPkg, `Starter app ${apiName} package must exist`).not.toBeNull();
    const pkg = SmappPackageSchema.parse(rawPkg);
    await applyAppPackage(db, { package: pkg, applyPermissions: true }, { actorId: userId });
  }

  async function createRecord(
    appApiName: string,
    modelApiName: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown> & { id: string }> {
    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: authHeaders(),
      payload,
    });
    expect(res.statusCode, `POST /data/${appApiName}/${modelApiName}: ${res.body}`).toBe(201);
    return (res.json() as RecordEnvelope).data;
  }

  beforeAll(async () => {
    dbHandle = await createTestDatabase();
    db = createDb(dbHandle.connectionUri);
    await runMigrations(db);

    const userService = new UserService(db, 1024);
    const admin = await userService.createUser({
      email: "admin-m79@example.com",
      displayName: "Admin M79",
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
      payload: { email: "admin-m79@example.com", password: "Password123!" },
    });
    expect(adminLogin.statusCode).toBe(200);
    const setCookie = adminLogin.headers["set-cookie"];
    const firstCookie = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    expect(firstCookie).toBeTruthy();
    adminCookie = String(firstCookie).split(";")[0] ?? "";

    const companyRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { cookie: adminCookie, origin: APP_ORIGIN },
      payload: { name: "M79 Test Co", code: "M79CO" },
    });
    expect(companyRes.statusCode).toBe(201);
    const compBody = companyRes.json() as { id?: string; data?: { id: string } };
    companyId = compBody.data?.id ?? compBody.id ?? "";
    expect(companyId).toBeTruthy();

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

    await installStarterApp("contacts", admin.id);
    await installStarterApp("products", admin.id);
    await installStarterApp("sales", admin.id);
    await installStarterApp("accounting", admin.id);
    await installStarterApp("inventory", admin.id);
    await installStarterApp("purchase", admin.id);
    await installStarterApp("manufacturing", admin.id);
    await installStarterApp("pos", admin.id);
    await installStarterApp("crm", admin.id);
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await dbHandle.stop();
  });

  it("D400: Rebuilt starter apps define 2-section Odoo-style form layouts, deduplicate purchase_ok, demote Seed Defaults, and compile polished POS views", async () => {
    const layoutTargets: Array<{ app: string; model: string; expectedTabIds: string[] }> = [
      { app: "crm", model: "crm_lead", expectedTabIds: ["extra_info", "internal_notes"] },
      {
        app: "purchase",
        model: "purchase_order",
        expectedTabIds: ["order_lines", "other_info", "notes"],
      },
      {
        app: "manufacturing",
        model: "mrp_production",
        expectedTabIds: ["work_orders", "costing", "notes"],
      },
      {
        app: "sales",
        model: "sales_order",
        expectedTabIds: ["order_lines", "other_info", "notes"],
      },
      {
        app: "accounting",
        model: "invoice",
        expectedTabIds: ["invoice_lines", "other_info", "notes"],
      },
    ];

    for (const target of layoutTargets) {
      const pkg = SmappPackageSchema.parse(await getStarterAppPackage(target.app));
      const model = pkg.models.find((m) => m.apiName === target.model);
      expect(model, `${target.app}.${target.model} must exist`).toBeDefined();
      const layout = model?.settings?.formLayout;
      expect(layout, `${target.app}.${target.model} must define formLayout`).toBeDefined();
      expect(layout?.headerFields?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(layout?.sections?.length).toBe(2);
      const tabIds = (layout?.tabs ?? []).map((t) => t.id);
      for (const expectedId of target.expectedTabIds) {
        expect(tabIds).toContain(expectedId);
      }

      // Every field referenced in headerFields/sections/tabs must exist on the model
      const fieldNames = new Set((model?.fields ?? []).map((f) => f.apiName));
      const referenced = [
        ...(layout?.headerFields ?? []),
        ...(layout?.sections ?? []).flatMap((s) => s.fields),
        ...(layout?.tabs ?? []).flatMap((t) => t.fields),
      ];
      for (const name of referenced) {
        expect(
          fieldNames.has(name),
          `${target.app}.${target.model} formLayout references unknown field "${name}"`,
        ).toBe(true);
      }
    }

    // purchase_ok stays in schema for backward compatibility, removed from visible formLayout patch
    const purchasePkg = SmappPackageSchema.parse(await getStarterAppPackage("purchase"));
    const ext = purchasePkg.modelExtensions?.find(
      (e) => e.targetAppApiName === "products" && e.targetModelApiName === "product",
    );
    expect(ext).toBeDefined();
    expect(ext?.fields.some((f) => f.apiName === "purchase_ok")).toBe(true);
    const purchaseSection = ext?.formLayoutPatches?.find((p) => p.op === "append_section")?.section;
    expect(purchaseSection?.fields).not.toContain("purchase_ok");

    // contacts Seed Defaults button is demoted from default (primary) to secondary
    const contactsPkg = SmappPackageSchema.parse(await getStarterAppPackage("contacts"));
    const seedAction = contactsPkg.actions.find((a) => a.name === "seed_contact_defaults");
    expect(seedAction).toBeDefined();
    expect(seedAction?.variant).toBe("secondary");

    // POS custom views compile cleanly with grid alignment fix, anchored toCents, and currency formatting
    const posPkg = SmappPackageSchema.parse(await getStarterAppPackage("pos"));
    const registerView = posPkg.customViews.find((v) => v.apiName === "pos_register");
    expect(registerView).toBeDefined();
    expect(registerView?.sourceCss ?? "").toContain("align-content: start");
    expect(registerView?.sourceCss ?? "").toContain("align-items: start");
    await compileCustomViewTs(registerView?.sourceTs ?? "");

    const summaryView = posPkg.customViews.find((v) => v.apiName === "session_summary");
    expect(summaryView).toBeDefined();
    const summaryTs = summaryView?.sourceTs ?? "";
    expect(summaryTs).toContain("function formatCurrency(");
    expect(summaryTs).toContain("(?:\\.(\\d+))?$");
    const compiledSummary = await compileCustomViewTs(summaryTs);
    expect(compiledSummary).toContain("formatCurrency");
  });

  it("D401: GET /data/inventory/stock_picking with expand=src_location_id,dst_location_id returns human-readable location objects instead of raw UUIDs", async () => {
    const srcLoc = await createRecord("inventory", "stock_location", {
      name: "Input",
      complete_name: "WH/Input",
      code: "IN",
      usage: "internal",
    });
    const dstLoc = await createRecord("inventory", "stock_location", {
      name: "Stock",
      complete_name: "WH/Stock",
      code: "STK",
      usage: "internal",
    });
    const opType = await createRecord("inventory", "operation_type", {
      name: "Receipts",
      code: "incoming",
      sequence_prefix: "IN",
      default_src_location_id: srcLoc.id,
      default_dst_location_id: dstLoc.id,
    });
    const picking = await createRecord("inventory", "stock_picking", {
      operation_type_id: opType.id,
      src_location_id: srcLoc.id,
      dst_location_id: dstLoc.id,
      status: "ready",
    });

    const listRes = await app.inject({
      method: "GET",
      url: "/data/inventory/stock_picking?expand=src_location_id,dst_location_id",
      headers: authHeaders(),
    });
    expect(listRes.statusCode, listRes.body).toBe(200);
    const listBody = listRes.json() as ListEnvelope;
    const row = listBody.data.find((r) => r.id === picking.id);
    expect(row).toBeDefined();

    const srcExpanded = row?.src_location_id as Record<string, unknown> | null;
    const dstExpanded = row?.dst_location_id as Record<string, unknown> | null;
    expect(typeof srcExpanded).toBe("object");
    expect(typeof dstExpanded).toBe("object");
    expect(srcExpanded?.complete_name).toBe("WH/Input");
    expect(srcExpanded?.name).toBe("Input");
    expect(dstExpanded?.complete_name).toBe("WH/Stock");
    expect(dstExpanded?.name).toBe("Stock");
  });
});
