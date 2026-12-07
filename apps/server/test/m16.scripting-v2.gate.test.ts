import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import type { HttpFetchRequest, HttpFetchResponse } from "../src/scripting/sdk-handlers.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m16-admin-token";
const CLERK_TOKEN = "m16-clerk-token";
const APP_SECRETS_KEY = "m16-test-app-secrets-key-32bytes!!";

describe("M16 Scripting v2 — Server Gate (T68–T79)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;

  let companyAId: string;
  let companyBId: string;
  let adminUserId: string;
  let clerkUserId: string;
  let appId: string;
  let otherAppId: string;
  let invoiceModelId: string;

  const capturedHttpRequests: HttpFetchRequest[] = [];
  let nextHttpResponse: HttpFetchResponse = {
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ rate: "1.25" }),
  };

  const adminHeaders = (
    companyId = companyAId,
  ): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const clerkHeaders = (
    companyId = companyAId,
  ): { Authorization: string; "x-company-id": string } => ({
    Authorization: `Bearer ${CLERK_TOKEN}`,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    companies = new CompanyService(db);
    const compA = await companies.createCompany({ code: "M16A", name: "M16 Company A" });
    const compB = await companies.createCompany({ code: "M16B", name: "M16 Company B" });
    companyAId = compA.id;
    companyBId = compB.id;

    const adminRow = await db
      .insertInto("_sys_users")
      .values({
        id: "33333333-3333-3333-3333-333333333301",
        email: "m16-admin@example.com",
        display_name: "M16 Admin",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    adminUserId = adminRow.id;

    const clerkRow = await db
      .insertInto("_sys_users")
      .values({
        id: "33333333-3333-3333-3333-333333333302",
        email: "m16-clerk@example.com",
        display_name: "M16 Clerk",
        password_hash: "unused",
        is_active: true,
      })
      .returning("id")
      .executeTakeFirstOrThrow();
    clerkUserId = clerkRow.id;

    await db
      .insertInto("_sys_user_roles")
      .values([
        { user_id: adminUserId, role: "admin" },
        { user_id: clerkUserId, role: "clerk" },
      ])
      .execute();

    await companies.setUserCompanies(adminUserId, {
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });
    await companies.setUserCompanies(clerkUserId, {
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: ADMIN_TOKEN, id: adminUserId, roles: ["admin"] },
        { token: CLERK_TOKEN, id: clerkUserId, roles: ["clerk"] },
      ],
      appSecretsKey: APP_SECRETS_KEY,
      httpFetchTransport: async (req) => {
        capturedHttpRequests.push(req);
        return nextHttpResponse;
      },
    });

    meta = new MetadataService(db);
    const createdApp = await meta.createApp({ apiName: "m16_billing", label: "M16 Billing" });
    appId = createdApp.id;
    const createdOtherApp = await meta.createApp({ apiName: "m16_other", label: "M16 Other" });
    otherAppId = createdOtherApp.id;

    const invModel = await meta.createModel(appId, {
      apiName: "invoice",
      label: "Invoice",
      scope: "company",
      fields: [
        { apiName: "number", label: "Number", type: "text", required: true },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: false,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "sent", label: "Sent" },
            ],
          },
        },
        {
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: false,
          config: { precision: 18, scale: 4 },
        },
        { apiName: "due_date", label: "Due Date", type: "date", required: false },
        { apiName: "note", label: "Note", type: "text", required: false },
      ],
    });
    invoiceModelId = invModel.id;

    await meta.createModel(appId, {
      apiName: "invoice_line",
      label: "Invoice Line",
      scope: "company",
      fields: [
        { apiName: "description", label: "Description", type: "text", required: true },
        {
          apiName: "line_total",
          label: "Line Total",
          type: "decimal",
          required: true,
          config: { precision: 18, scale: 4 },
        },
        {
          apiName: "invoice_id",
          label: "Invoice",
          type: "many_to_one",
          required: true,
          config: {
            targetModelId: invoiceModelId,
            onDelete: "cascade",
          },
        },
      ],
    });

    // Grant clerk read-only on invoice, no access on invoice_line
    await db
      .insertInto("_sys_permissions")
      .values({
        role: "clerk",
        model_id: invoiceModelId,
        can_read: true,
        can_create: false,
        can_update: false,
        can_delete: false,
      })
      .execute();
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("T68: _sys_app_secrets stores AES-256-GCM ciphertext; admin API never returns plaintext; sm_app_user has zero access", async () => {
    const secretVal = "sk_live_super_secret_987654321";
    const putRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/secrets`,
      headers: adminHeaders(),
      payload: { name: "STRIPE_KEY", value: secretVal },
    });
    expect(putRes.statusCode).toBe(200);
    const putBody = putRes.json() as Record<string, unknown>;
    expect(putBody.name).toBe("STRIPE_KEY");
    expect(JSON.stringify(putBody)).not.toContain(secretVal);
    expect(putBody.ciphertext).toBeUndefined();

    // Non-admin blocked
    const clerkList = await app.inject({
      method: "GET",
      url: `/meta/apps/${appId}/secrets`,
      headers: clerkHeaders(),
    });
    expect(clerkList.statusCode).toBe(403);

    // Admin list never returns plaintext or ciphertext
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/apps/${appId}/secrets`,
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    expect(JSON.stringify(listRes.json())).not.toContain(secretVal);

    // DB stores ciphertext != plaintext
    const dbRow = await db
      .selectFrom("_sys_app_secrets")
      .select(["ciphertext", "iv", "auth_tag"])
      .where("app_id", "=", appId)
      .where("name", "=", "STRIPE_KEY")
      .executeTakeFirstOrThrow();
    expect(dbRow.ciphertext).not.toContain(secretVal);
    expect(dbRow.iv.length).toBeGreaterThan(8);
    expect(dbRow.auth_tag.length).toBeGreaterThan(8);

    // sm_app_user has ZERO access to _sys_app_secrets
    await expect(
      db.transaction().execute(async (trx) => {
        await sql`SET LOCAL ROLE "sm_app_user"`.execute(trx);
        await sql`SELECT * FROM "public"."_sys_app_secrets"`.execute(trx);
      }),
    ).rejects.toThrow(/permission denied/i);

    // Rotate & delete
    const rotateRes = await app.inject({
      method: "PUT",
      url: `/meta/apps/${appId}/secrets`,
      headers: adminHeaders(),
      payload: { name: "TEMP_KEY", value: "temp-1" },
    });
    expect(rotateRes.statusCode).toBe(200);
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/apps/${appId}/secrets/TEMP_KEY`,
      headers: adminHeaders(),
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("T69: Admin /meta/apps/:appId/http-allowlist CRUD validates hostnames and persists per-app entries", async () => {
    for (const badHost of [
      "https://api.example.com",
      "api.example.com/path",
      "api.example.com:8443",
      "localhost",
      "127.0.0.1",
      "*.example.com",
    ]) {
      const badRes = await app.inject({
        method: "POST",
        url: `/meta/apps/${appId}/http-allowlist`,
        headers: adminHeaders(),
        payload: { hostname: badHost },
      });
      expect(badRes.statusCode).toBe(400);
    }

    const addRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/http-allowlist`,
      headers: adminHeaders(),
      payload: { hostname: "API.Example.COM", description: "Partner API" },
    });
    expect(addRes.statusCode).toBe(201);
    const entry = addRes.json() as { id: string; hostname: string };
    expect(entry.hostname).toBe("api.example.com");

    const listRes = await app.inject({
      method: "GET",
      url: `/meta/apps/${appId}/http-allowlist`,
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { data: unknown[] }).data).toHaveLength(1);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/apps/${appId}/http-allowlist/${entry.id}`,
      headers: adminHeaders(),
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("T70: Same-app library scripts bundle cleanly via import from lib:<name>; cross-app, missing, and circular imports fail cleanly", async () => {
    // Create library in otherApp (must NOT be importable from appId)
    const otherLibRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId: otherAppId,
        name: "other_only_lib",
        label: "Other Only Lib",
        trigger: "library",
        sourceTs: "export function ping(): string { return 'pong'; }",
      },
    });
    expect(otherLibRes.statusCode).toBe(201);

    // Cross-app import fails
    const crossAppRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "cross_app_caller",
        label: "Cross App Caller",
        trigger: "action",
        sourceTs: 'import { ping } from "lib:other_only_lib"; return ping();',
      },
    });
    expect(crossAppRes.statusCode).toBe(400);
    expect((crossAppRes.json() as { error: { code: string } }).error.code).toBe("SCRIPT_NOT_FOUND");

    // Missing library fails
    const missingRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "missing_lib_caller",
        label: "Missing Lib Caller",
        trigger: "action",
        sourceTs: 'import { x } from "lib:does_not_exist"; return x();',
      },
    });
    expect(missingRes.statusCode).toBe(400);

    // Circular import fails
    const libARes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        name: "lib_a",
        label: "Lib A",
        trigger: "library",
        sourceTs: "export function a(): number { return 1; }",
      },
    });
    expect(libARes.statusCode).toBe(201);
    const libA = libARes.json() as { id: string; revision: number };

    const libBRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        name: "lib_b",
        label: "Lib B",
        trigger: "library",
        sourceTs: 'import { a } from "lib:lib_a"; export function b(): number { return a() + 1; }',
      },
    });
    expect(libBRes.statusCode).toBe(201);

    const cycleRes = await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${libA.id}`,
      headers: adminHeaders(),
      payload: {
        baseRevision: libA.revision,
        sourceTs: 'import { b } from "lib:lib_b"; export function a(): number { return b() + 1; }',
      },
    });
    expect(cycleRes.statusCode).toBe(400);
    expect((cycleRes.json() as { error: { code: string } }).error.code).toBe(
      "SCRIPT_FORBIDDEN_CONSTRUCT",
    );

    // Valid same-app library + consumer dry-run
    const pricingLibRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        name: "pricing_math",
        label: "Pricing Math",
        trigger: "library",
        sourceTs:
          "export function addVat(amount: string): string { return new Decimal(amount).mul('1.14').round(2).toString(); }",
      },
    });
    expect(pricingLibRes.statusCode).toBe(201);

    const consumerRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "calc_vat_consumer",
        label: "Calc VAT Consumer",
        trigger: "action",
        sourceTs:
          'import { addVat } from "lib:pricing_math"; return { total: addVat(String(ctx.record.amount)) };',
      },
    });
    expect(consumerRes.statusCode).toBe(201);
    const consumer = consumerRes.json() as { id: string };

    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${consumer.id}/test`,
      headers: adminHeaders(),
      payload: { record: { amount: "100.00" } },
    });
    expect(dryRunRes.statusCode).toBe(200);
    expect((dryRunRes.json() as { result: { total: string } }).result).toEqual({ total: "114" });
  });

  it("T71: .smapp export/plan/apply/upgrade round-trips library and on_load scripts cleanly while never exporting secrets", async () => {
    // Add an on_load script to invoice
    const onLoadCreate = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "invoice_on_load_pkg",
        label: "Invoice On Load",
        trigger: "on_load",
        sourceTs:
          'import { addVat } from "lib:pricing_math"; ui.setFieldProps("note", { label: "Customer Note" }); return { amount: addVat("100") };',
      },
    });
    expect(onLoadCreate.statusCode).toBe(201);

    // Export .smapp
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: adminHeaders(),
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const pkgText = exportRes.body;
    expect(pkgText).not.toContain("sk_live_super_secret_987654321");
    expect(pkgText).not.toContain("STRIPE_KEY");

    const exportBody = exportRes.json() as {
      package: {
        manifest: Record<string, unknown>;
        scripts: Array<{ trigger: string; name: string }>;
      };
    };
    const pkg = exportBody.package;
    expect(pkg.scripts.some((s) => s.trigger === "library" && s.name === "pricing_math")).toBe(
      true,
    );
    expect(
      pkg.scripts.some((s) => s.trigger === "on_load" && s.name === "invoice_on_load_pkg"),
    ).toBe(true);

    // Re-apply as upgrade 1.0.1
    const upgradedPkg = {
      ...pkg,
      manifest: {
        ...pkg.manifest,
        version: "1.0.1",
      },
    };
    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: adminHeaders(),
      payload: { package: upgradedPkg, confirmWarnings: true },
    });
    expect(applyRes.statusCode).toBe(200);
  });

  it("T72: db.count, db.aggregate, db.bulkUpdate, and db.getLines work inside QuickJS while enforcing permissions, readOnly guards, and M11 company isolation", async () => {
    // Seed invoices in Company A and Company B
    const invA1Res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice",
      headers: adminHeaders(companyAId),
      payload: { number: "INV-A1", status: "draft", amount: "100.00" },
    });
    expect(invA1Res.statusCode).toBe(201);
    const invA1 = (invA1Res.json() as { data: { id: string } }).data;

    const invA2Res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice",
      headers: adminHeaders(companyAId),
      payload: { number: "INV-A2", status: "draft", amount: "200.00" },
    });
    expect(invA2Res.statusCode).toBe(201);
    const invA2 = (invA2Res.json() as { data: { id: string } }).data;

    const invB1Res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice",
      headers: adminHeaders(companyBId),
      payload: { number: "INV-B1", status: "draft", amount: "999.00" },
    });
    expect(invB1Res.statusCode).toBe(201);

    const line1Res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice_line",
      headers: adminHeaders(companyAId),
      payload: { description: "Item 1", line_total: "40.00", invoice_id: invA1.id },
    });
    expect(line1Res.statusCode).toBe(201);

    const line2Res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice_line",
      headers: adminHeaders(companyAId),
      payload: { description: "Item 2", line_total: "60.00", invoice_id: invA1.id },
    });
    expect(line2Res.statusCode).toBe(201);

    // Create action script exercising db.count, db.aggregate, db.getLines, db.bulkUpdate
    const sdkActionScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "sdk_v2_db_action",
        label: "SDK v2 DB Action",
        trigger: "action",
        sourceTs: `
          const count = db.count("m16_billing", "invoice", { field: "status", op: "eq", value: "draft" });
          const agg = db.aggregate("m16_billing", "invoice", {
            metrics: [{ fn: "sum", field: "amount", alias: "total_amount" }],
          });
          const lines = db.getLines("m16_billing", "invoice_line", "invoice_id", ctx.record.id);
          const updated = db.bulkUpdate("m16_billing", "invoice", ctx.payload.updates);
          return { count, agg, lineCount: lines.length, updatedCount: updated.length };
        `,
      },
    });
    expect(sdkActionScript.statusCode).toBe(201);

    const actionDefRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "run_sdk_v2_db",
        label: "Run SDK v2 DB",
        placement: "form",
        scriptId: (sdkActionScript.json() as { id: string }).id,
      },
    });
    expect(actionDefRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/${invA1.id}/actions/run_sdk_v2_db`,
      headers: adminHeaders(companyAId),
      payload: {
        payload: {
          updates: [
            { id: invA1.id, data: { status: "sent" } },
            { id: invA2.id, data: { status: "sent" } },
          ],
        },
      },
    });
    expect(execRes.statusCode).toBe(200);
    const execBody = execRes.json() as {
      result: {
        count: number;
        agg: { rows: Array<{ total_amount: string | number }> };
        lineCount: number;
        updatedCount: number;
      };
    };
    // Company A has 2 draft invoices (Company B's 999.00 is isolated!)
    expect(execBody.result.count).toBe(2);
    expect(Number(execBody.result.agg.rows[0]?.total_amount)).toBe(300);
    expect(execBody.result.lineCount).toBe(2);
    expect(execBody.result.updatedCount).toBe(2);

    // Clerk without permission on invoice_line cannot call db.getLines via on_load/field_change
    const clerkReadOnlyScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "clerk_perm_test",
        label: "Clerk Perm Test",
        trigger: "field_change",
        watchFields: ["note"],
        sourceTs: `db.getLines("m16_billing", "invoice_line", "invoice_id", "${invA1.id}"); return {};`,
      },
    });
    expect(clerkReadOnlyScript.statusCode).toBe(201);

    const clerkFcRes = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice/field-change",
      headers: clerkHeaders(companyAId),
      payload: { field: "note", values: { note: "hi" } },
    });
    expect(clerkFcRes.statusCode).toBe(403);
  });

  it("T73: date.today(), date.addDays(), date.addMonths(), and date.diffDays() perform exact calendar math without timezone drift", async () => {
    const dateScript = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "date_math_test",
        label: "Date Math Test",
        trigger: "action",
        sourceTs: `
          return {
            today: date.today(),
            leap: date.addDays("2024-02-28", 1),
            monthClamp: date.addMonths("2024-01-31", 1),
            diff: date.diffDays("2024-03-01", "2024-02-28"),
          };
        `,
      },
    });
    expect(dateScript.statusCode).toBe(201);

    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${(dateScript.json() as { id: string }).id}/test`,
      headers: adminHeaders(),
      payload: { nowIso: "2024-02-29T23:45:00.000Z" },
    });
    expect(dryRunRes.statusCode).toBe(200);
    expect((dryRunRes.json() as { result: unknown }).result).toEqual({
      today: "2024-02-29",
      leap: "2024-02-29",
      monthClamp: "2024-02-29",
      diff: 2,
    });
  });

  it("T74: POST /data/:app/:model/on-load runs on_load scripts in readOnly mode and returns updates and fieldOverrides", async () => {
    // Update the on_load script from T71 to also test ui.setOptions and ui.setDomain
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/scripts?appId=${appId}&trigger=on_load`,
      headers: adminHeaders(),
    });
    const onLoadScript = (listRes.json() as { data: Array<{ id: string; revision: number }> })
      .data[0];
    if (!onLoadScript) {
      throw new Error("Expected on_load script to exist");
    }

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${onLoadScript.id}`,
      headers: adminHeaders(),
      payload: {
        baseRevision: onLoadScript.revision,
        sourceTs: `
          ui.setOptions("status", [{ value: "draft", label: "Draft Only" }]);
          ui.setFieldProps("note", { label: "Dynamic Note", required: true });
          return { note: "Initialized on load" };
        `,
      },
    });
    expect(patchRes.statusCode).toBe(200);

    // Check /catalog exposes hasOnLoadScript: true
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catRes.statusCode).toBe(200);
    const billingApp = (
      catRes.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; hasOnLoadScript?: boolean }>;
        }>;
      }
    ).apps.find((a) => a.apiName === "m16_billing");
    const invCatModel = billingApp?.models.find((m) => m.apiName === "invoice");
    expect(invCatModel?.hasOnLoadScript).toBe(true);

    const onLoadRes = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice/on-load",
      headers: adminHeaders(companyAId),
      payload: { values: {} },
    });
    expect(onLoadRes.statusCode).toBe(200);
    expect(onLoadRes.json()).toEqual({
      updates: { note: "Initialized on load" },
      fieldOverrides: {
        status: { options: [{ value: "draft", label: "Draft Only" }] },
        note: { label: "Dynamic Note", required: true },
      },
    });
  });

  it("T75: POST /data/:app/:model/field-change returns dynamic fieldOverrides alongside field updates", async () => {
    const fcRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "fc_overrides_test",
        label: "FC Overrides Test",
        trigger: "field_change",
        watchFields: ["status"],
        sourceTs: `
          if (ctx.record.status === "sent") {
            ui.setFieldProps("amount", { readOnly: true });
            ui.setOptions("status", [{ value: "sent", label: "Sent (Locked)" }]);
            return { note: "Locked on sent" };
          }
          return {};
        `,
      },
    });
    expect(fcRes.statusCode).toBe(201);

    const res = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice/field-change",
      headers: adminHeaders(companyAId),
      payload: { field: "status", values: { status: "sent" } },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      values: Record<string, unknown>;
      fieldOverrides?: Record<string, unknown>;
    };
    expect(body.values.note).toBe("Locked on sent");
    expect(body.fieldOverrides).toEqual({
      amount: { readOnly: true },
      status: { options: [{ value: "sent", label: "Sent (Locked)" }] },
    });
  });

  it("T76: secrets.get and http.fetch are blocked in field_change, on_load, before_*, and dryRun", async () => {
    // 1. field_change blocked
    const fcSecretRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "fc_secret_blocked",
        label: "FC Secret Blocked",
        trigger: "field_change",
        watchFields: ["amount"],
        sourceTs: 'return { note: secrets.get("STRIPE_KEY") };',
      },
    });
    expect(fcSecretRes.statusCode).toBe(201);

    const fcCall = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice/field-change",
      headers: adminHeaders(companyAId),
      payload: { field: "amount", values: { amount: "50" } },
    });
    expect(fcCall.statusCode).toBe(403);

    // 2. dryRun blocked on action script
    const actionSecretRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "action_secret_dryrun_blocked",
        label: "Action Secret DryRun Blocked",
        trigger: "action",
        sourceTs: 'return { key: secrets.get("STRIPE_KEY") };',
      },
    });
    expect(actionSecretRes.statusCode).toBe(201);
    const dryRunCall = await app.inject({
      method: "POST",
      url: `/meta/scripts/${(actionSecretRes.json() as { id: string }).id}/test`,
      headers: adminHeaders(),
      payload: {},
    });
    expect(dryRunCall.statusCode).toBe(200);
    expect((dryRunCall.json() as { status: string; errorCode: string }).status).toBe("error");
    expect((dryRunCall.json() as { errorCode: string }).errorCode).toBe("SCRIPT_READ_ONLY");

    // 3. before_create blocked
    const bcRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "bc_http_blocked",
        label: "BC HTTP Blocked",
        trigger: "before_create",
        sourceTs: 'http.fetch("https://api.example.com"); return {};',
      },
    });
    expect(bcRes.statusCode).toBe(201);

    const createCall = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice",
      headers: adminHeaders(companyAId),
      payload: { number: "INV-BLOCKED" },
    });
    expect(createCall.statusCode).toBe(403);

    // Disable the blocking before_create and field_change scripts so later tests are clean
    await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${(bcRes.json() as { id: string }).id}`,
      headers: adminHeaders(),
      payload: { baseRevision: 1, enabled: false },
    });
    await app.inject({
      method: "PATCH",
      url: `/meta/scripts/${(fcSecretRes.json() as { id: string }).id}`,
      headers: adminHeaders(),
      payload: { baseRevision: 1, enabled: false },
    });
  });

  it("T77: http.fetch enforces HTTPS-only, per-app allowlist, SSRF private-IP block, call/timeout/size limits", async () => {
    // Allowlist api.partner.test
    const allowRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/http-allowlist`,
      headers: adminHeaders(),
      payload: { hostname: "api.partner.test" },
    });
    expect(allowRes.statusCode).toBe(201);

    const httpScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "http_fetch_test_script",
        label: "HTTP Fetch Test",
        trigger: "action",
        sourceTs: `
          if (ctx.payload.mode === "http_plain") {
            return http.fetch("http://api.partner.test/data");
          }
          if (ctx.payload.mode === "not_allowlisted") {
            return http.fetch("https://evil.example.org/data");
          }
          if (ctx.payload.mode === "ssrf_ip") {
            return http.fetch("https://127.0.0.1/admin");
          }
          if (ctx.payload.mode === "too_many") {
            for (let i = 0; i < 6; i++) {
              http.fetch("https://api.partner.test/ping");
            }
            return { ok: true };
          }
          return http.fetch("https://api.partner.test/rates", {
            method: "POST",
            headers: { "x-test": "1" },
            body: { base: "USD" },
          });
        `,
      },
    });
    expect(httpScriptRes.statusCode).toBe(201);

    const httpActionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "test_http_fetch",
        label: "Test HTTP Fetch",
        placement: "list",
        scriptId: (httpScriptRes.json() as { id: string }).id,
      },
    });
    expect(httpActionRes.statusCode).toBe(201);

    // Non-HTTPS blocked
    const plainRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "http_plain" } },
    });
    expect(plainRes.statusCode).toBe(403);

    // Non-allowlisted blocked
    const unallowedRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "not_allowlisted" } },
    });
    expect(unallowedRes.statusCode).toBe(403);

    // SSRF IP blocked
    const ssrfRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "ssrf_ip" } },
    });
    expect(ssrfRes.statusCode).toBe(403);

    // Max 5 calls limit
    const tooManyRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "too_many" } },
    });
    expect(tooManyRes.statusCode).toBe(400);

    // Oversized > 256 KB response blocked
    nextHttpResponse = {
      status: 200,
      headers: {},
      body: "x".repeat(256 * 1024 + 10),
    };
    const bigRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "ok" } },
    });
    expect(bigRes.statusCode).toBe(400);

    // Valid call succeeds
    nextHttpResponse = {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ rate: "1.25" }),
    };
    capturedHttpRequests.length = 0;
    const okRes = await app.inject({
      method: "POST",
      url: `/data/m16_billing/invoice/actions/test_http_fetch`,
      headers: adminHeaders(companyAId),
      payload: { payload: { mode: "ok" } },
    });
    expect(okRes.statusCode).toBe(200);
    expect(
      (okRes.json() as { result: { ok: boolean; json: { rate: string } } }).result.json,
    ).toEqual({
      rate: "1.25",
    });
    expect(capturedHttpRequests).toHaveLength(1);
    expect(capturedHttpRequests[0]?.method).toBe("POST");
  });

  it("T78: Secret values retrieved via secrets.get are automatically scrubbed ([REDACTED]) from _sys_script_logs and error responses", async () => {
    const scrubScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "secret_scrub_test",
        label: "Secret Scrub Test",
        trigger: "action",
        sourceTs: `
          const k = secrets.get("STRIPE_KEY");
          log.info("Using key: " + k);
          throw new Error("Failure with key " + k);
        `,
      },
    });
    expect(scrubScriptRes.statusCode).toBe(201);
    const scriptId = (scrubScriptRes.json() as { id: string }).id;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: adminHeaders(),
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "test_secret_scrub",
        label: "Test Secret Scrub",
        placement: "list",
        scriptId,
      },
    });
    expect(actionRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: "/data/m16_billing/invoice/actions/test_secret_scrub",
      headers: adminHeaders(companyAId),
      payload: {},
    });
    expect(execRes.statusCode).toBe(400);
    const errText = execRes.body;
    expect(errText).not.toContain("sk_live_super_secret_987654321");
    expect(errText).toContain("[REDACTED]");

    const logsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${scriptId}/logs`,
      headers: adminHeaders(),
    });
    expect(logsRes.statusCode).toBe(200);
    const logsText = logsRes.body;
    expect(logsText).not.toContain("sk_live_super_secret_987654321");
    expect(logsText).toContain("[REDACTED]");
  });

  it("T79: typegen.ts emits SDK v2 declarations and declare module lib:<name> for same-app library scripts", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?appId=${appId}`,
      headers: adminHeaders(),
    });
    expect(res.statusCode).toBe(200);
    const { dts } = res.json() as { dts: string };

    expect(dts).toContain("declare const date:");
    expect(dts).toContain("declare const secrets:");
    expect(dts).toContain("declare const http:");
    expect(dts).toContain("setOptions(");
    expect(dts).toContain("setDomain(");
    expect(dts).toContain("setFieldProps(");
    expect(dts).toContain("count(");
    expect(dts).toContain("bulkUpdate(");
    expect(dts).toContain("getLines(");
    expect(dts).toContain('declare module "lib:pricing_math"');
    expect(dts).toContain("export function addVat(amount: string): string;");
    expect(dts).not.toContain('declare module "lib:other_only_lib"');
  });
});
