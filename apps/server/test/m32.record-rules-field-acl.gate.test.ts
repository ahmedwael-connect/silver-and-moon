import type { SmappPackage } from "@erp/shared";
import { TEST_DEV_TOKEN } from "@erp/shared/routes";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const DEV_HEADERS = {
  authorization: `Bearer ${TEST_DEV_TOKEN}`,
  "content-type": "application/json",
};

const ORIGIN = "http://localhost:5173";

describe("M32 Row-Level Record Rules (ir.rule) & Field-Level Permissions (D203–D210)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let mainCompanyId: string;
  let appId: string;
  let modelId: string;
  let salaryFieldId: string;
  let notesFieldId: string;
  let statusFieldId: string;

  let adminCookie: string;
  let aliceCookie: string;
  let aliceId: string;
  let bobCookie: string;
  let bobId: string;
  let hrCookie: string;

  const login = async (email: string, password: string): Promise<string> => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers["set-cookie"];
    const first = Array.isArray(setCookie) ? setCookie[0] : setCookie;
    return first?.split(";")[0] ?? "";
  };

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

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: DEV_HEADERS,
    });
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    mainCompanyId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(mainCompanyId).toBeTruthy();

    const createUser = async (payload: {
      email: string;
      displayName: string;
      password: string;
      roles: string[];
      companyIds: string[];
    }): Promise<{ id: string }> => {
      const res = await app.inject({
        method: "POST",
        url: "/admin/users",
        headers: DEV_HEADERS,
        payload,
      });
      expect(res.statusCode).toBe(201);
      return (res.json() as { data: { id: string } }).data;
    };

    const admin = await createUser({
      email: "m32-admin@example.com",
      displayName: "M32 Admin",
      password: "m32-strong-password-123",
      roles: ["admin"],
      companyIds: [mainCompanyId],
    });
    expect(admin.id).toBeTruthy();

    const alice = await createUser({
      email: "m32-alice@example.com",
      displayName: "Alice",
      password: "m32-strong-password-123",
      roles: ["sales"],
      companyIds: [mainCompanyId],
    });
    aliceId = alice.id;

    const bob = await createUser({
      email: "m32-bob@example.com",
      displayName: "Bob",
      password: "m32-strong-password-123",
      roles: ["sales"],
      companyIds: [mainCompanyId],
    });
    bobId = bob.id;

    await createUser({
      email: "m32-hr@example.com",
      displayName: "HR",
      password: "m32-strong-password-123",
      roles: ["hr"],
      companyIds: [mainCompanyId],
    });

    adminCookie = await login("m32-admin@example.com", "m32-strong-password-123");
    aliceCookie = await login("m32-alice@example.com", "m32-strong-password-123");
    bobCookie = await login("m32-bob@example.com", "m32-strong-password-123");
    hrCookie = await login("m32-hr@example.com", "m32-strong-password-123");

    const meta = new MetadataService(db);
    const createdApp = await meta.createApp({ apiName: "m32_crm", label: "M32 CRM" });
    appId = createdApp.id;

    const createdModel = await meta.createModel(appId, {
      apiName: "deal",
      label: "Deal",
      scope: "company",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          config: {
            options: [
              { value: "open", label: "Open" },
              { value: "public", label: "Public" },
              { value: "closed", label: "Closed" },
            ],
          },
        },
        {
          apiName: "salary",
          label: "Salary",
          type: "number",
          readableRoles: ["hr"],
          writableRoles: ["hr"],
        },
        {
          apiName: "notes",
          label: "Internal Notes",
          type: "text",
          writableRoles: ["hr"],
        },
      ],
    });
    modelId = createdModel.id;
    salaryFieldId = createdModel.fields.find((f) => f.apiName === "salary")?.id ?? "";
    notesFieldId = createdModel.fields.find((f) => f.apiName === "notes")?.id ?? "";
    statusFieldId = createdModel.fields.find((f) => f.apiName === "status")?.id ?? "";
    expect(salaryFieldId).toBeTruthy();
    expect(notesFieldId).toBeTruthy();
    expect(statusFieldId).toBeTruthy();

    for (const role of ["sales", "hr"]) {
      const permRes = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: DEV_HEADERS,
        payload: {
          role,
          modelId,
          canRead: true,
          canCreate: true,
          canUpdate: true,
          canDelete: true,
        },
      });
      expect(permRes.statusCode).toBe(200);
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (db) {
      await db.destroy();
    }
    if (container) {
      await container.stop();
    }
  });

  it("D203: migration 034 creates _sys_record_rules with sm_app_user revoked and _sys_fields ACL columns", async () => {
    const privRes = await sql<{ can_select: boolean; can_insert: boolean }>`
      SELECT
        has_table_privilege('sm_app_user', 'public._sys_record_rules', 'SELECT') AS can_select,
        has_table_privilege('sm_app_user', 'public._sys_record_rules', 'INSERT') AS can_insert
    `.execute(db);
    expect(privRes.rows[0]?.can_select).toBe(false);
    expect(privRes.rows[0]?.can_insert).toBe(false);

    const cols = await sql<{ column_name: string }>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = '_sys_fields'
        AND column_name IN ('readable_roles', 'writable_roles')
      ORDER BY column_name ASC
    `.execute(db);
    expect(cols.rows.map((r) => r.column_name)).toEqual(["readable_roles", "writable_roles"]);
  });

  it("D204: record rule CRUD endpoints create, list, update, delete, and return 404 when missing", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/meta/models/${modelId}/record-rules`,
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: {
        name: "temp_rule",
        description: "Temporary rule",
        role: "sales",
        domain: { field: "status", op: "eq", value: "open" },
        permRead: true,
        permUpdate: false,
        permDelete: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as { id: string; name: string };
    expect(created.name).toBe("temp_rule");

    const listRes = await app.inject({
      method: "GET",
      url: `/meta/models/${modelId}/record-rules`,
      headers: { origin: ORIGIN, cookie: adminCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(
      (listRes.json() as { data: Array<{ id: string }> }).data.some((r) => r.id === created.id),
    ).toBe(true);

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/record-rules/${created.id}`,
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: { description: "Updated desc", active: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { description: string; active: boolean }).description).toBe(
      "Updated desc",
    );
    expect((patchRes.json() as { active: boolean }).active).toBe(false);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/record-rules/${created.id}`,
      headers: { origin: ORIGIN, cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(204);

    const missingRes = await app.inject({
      method: "PATCH",
      url: "/meta/record-rules/rr_nonexistent",
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: { active: true },
    });
    expect(missingRes.statusCode).toBe(404);
    expect((missingRes.json() as { error: { code: string } }).error.code).toBe(
      "RECORD_RULE_NOT_FOUND",
    );
  });

  it("D205: $user.id read record rule isolates own records for non-admins while admin bypasses", async () => {
    const createAlice = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
      payload: { title: "Alice Deal", status: "open" },
    });
    expect(createAlice.statusCode).toBe(201);
    const aliceDealId = (createAlice.json() as { data: { id: string } }).data.id;

    const createBob = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: bobCookie, "x-company-id": mainCompanyId },
      payload: { title: "Bob Deal", status: "open" },
    });
    expect(createBob.statusCode).toBe(201);
    const bobDealId = (createBob.json() as { data: { id: string } }).data.id;

    const ruleRes = await app.inject({
      method: "POST",
      url: `/meta/models/${modelId}/record-rules`,
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: {
        name: "sales_own_records",
        role: "sales",
        domain: { field: "created_by", op: "eq", value: "$user.id" },
        permRead: true,
        permUpdate: true,
        permDelete: true,
      },
    });
    expect(ruleRes.statusCode).toBe(201);
    const ownRuleId = (ruleRes.json() as { id: string }).id;

    const aliceList = await app.inject({
      method: "GET",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(aliceList.statusCode).toBe(200);
    const aliceTitles = (aliceList.json() as { data: Array<{ title: string }> }).data.map(
      (r) => r.title,
    );
    expect(aliceTitles).toContain("Alice Deal");
    expect(aliceTitles).not.toContain("Bob Deal");

    const aliceGetBob = await app.inject({
      method: "GET",
      url: `/data/m32_crm/deal/${bobDealId}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(aliceGetBob.statusCode).toBe(404);

    const adminList = await app.inject({
      method: "GET",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: adminCookie, "x-company-id": mainCompanyId },
    });
    const adminIds = (adminList.json() as { data: Array<{ id: string }> }).data.map((r) => r.id);
    expect(adminIds).toContain(aliceDealId);
    expect(adminIds).toContain(bobDealId);

    // Keep ownRuleId active for D206/D207 or delete after D207
    expect(ownRuleId).toBeTruthy();
    expect(aliceId).not.toBe(bobId);
  });

  it("D206: global rules are ANDed and matching role rules are ORed with global rules", async () => {
    const publicBob = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: bobCookie, "x-company-id": mainCompanyId },
      payload: { title: "Bob Public Deal", status: "public" },
    });
    expect(publicBob.statusCode).toBe(201);

    const closedAlice = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
      payload: { title: "Alice Closed Deal", status: "closed" },
    });
    expect(closedAlice.statusCode).toBe(201);

    const roleOrRule = await app.inject({
      method: "POST",
      url: `/meta/models/${modelId}/record-rules`,
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: {
        name: "sales_public_records",
        role: "sales",
        domain: { field: "status", op: "eq", value: "public" },
        permRead: true,
        permUpdate: false,
        permDelete: false,
      },
    });
    expect(roleOrRule.statusCode).toBe(201);

    const globalRule = await app.inject({
      method: "POST",
      url: `/meta/models/${modelId}/record-rules`,
      headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "application/json" },
      payload: {
        name: "global_hide_closed",
        role: null,
        domain: { field: "status", op: "ne", value: "closed" },
        permRead: true,
        permUpdate: false,
        permDelete: false,
      },
    });
    expect(globalRule.statusCode).toBe(201);

    const aliceList = await app.inject({
      method: "GET",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(aliceList.statusCode).toBe(200);
    const titles = (aliceList.json() as { data: Array<{ title: string }> }).data.map(
      (r) => r.title,
    );
    expect(titles).toContain("Alice Deal");
    expect(titles).toContain("Bob Public Deal");
    expect(titles).not.toContain("Bob Deal");
    expect(titles).not.toContain("Alice Closed Deal");
  });

  it("D207: permUpdate and permDelete record rules block unauthorized PATCH and DELETE", async () => {
    const bobDealRes = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: bobCookie, "x-company-id": mainCompanyId },
      payload: { title: "Bob Protected Deal", status: "public" },
    });
    expect(bobDealRes.statusCode).toBe(201);
    const bobDealId = (bobDealRes.json() as { data: { id: string } }).data.id;

    // Alice can read Bob's public deal (due to sales_public_records),
    // but cannot PATCH or DELETE it (sales_own_records requires created_by = $user.id).
    const aliceRead = await app.inject({
      method: "GET",
      url: `/data/m32_crm/deal/${bobDealId}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(aliceRead.statusCode).toBe(200);

    const alicePatch = await app.inject({
      method: "PATCH",
      url: `/data/m32_crm/deal/${bobDealId}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
      payload: { title: "Hacked" },
    });
    expect(alicePatch.statusCode).toBe(404);

    const aliceDelete = await app.inject({
      method: "DELETE",
      url: `/data/m32_crm/deal/${bobDealId}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(aliceDelete.statusCode).toBe(404);
  });

  it("D208: unreadable fields are stripped from GET/history/CSV and rejected on filter/sort with 403 FIELD_ACCESS_DENIED", async () => {
    const hrCreate = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: hrCookie, "x-company-id": mainCompanyId },
      payload: { title: "Executive Deal", status: "public", salary: 150000, notes: "Secret note" },
    });
    expect(hrCreate.statusCode).toBe(201);
    const dealId = (hrCreate.json() as { data: { id: string } }).data.id;

    const salesGet = await app.inject({
      method: "GET",
      url: `/data/m32_crm/deal/${dealId}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(salesGet.statusCode).toBe(200);
    const salesRecord = (salesGet.json() as { data: Record<string, unknown> }).data;
    expect(salesRecord.title).toBe("Executive Deal");
    expect("salary" in salesRecord).toBe(false);
    expect(salesRecord.notes).toBe("Secret note");

    const filterDenied = await app.inject({
      method: "GET",
      url: `/data/m32_crm/deal?filter=${encodeURIComponent(JSON.stringify({ field: "salary", op: "gt", value: 100000 }))}`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(filterDenied.statusCode).toBe(403);
    expect((filterDenied.json() as { error: { code: string } }).error.code).toBe(
      "FIELD_ACCESS_DENIED",
    );

    const sortDenied = await app.inject({
      method: "GET",
      url: "/data/m32_crm/deal?sort=-salary",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(sortDenied.statusCode).toBe(403);
    expect((sortDenied.json() as { error: { code: string } }).error.code).toBe(
      "FIELD_ACCESS_DENIED",
    );

    const histRes = await app.inject({
      method: "GET",
      url: `/data/m32_crm/deal/${dealId}/history`,
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(histRes.statusCode).toBe(200);
    const firstEntry = (histRes.json() as { data: Array<{ changes: Record<string, unknown> }> })
      .data[0];
    expect(firstEntry).toBeTruthy();
    expect("salary" in (firstEntry?.changes ?? {})).toBe(false);

    const csvRes = await app.inject({
      method: "GET",
      url: "/data/m32_crm/deal/export.csv",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
    });
    expect(csvRes.statusCode).toBe(200);
    const headerLine = csvRes.body.replace(/^\uFEFF/, "").split(/\r?\n/)[0] ?? "";
    expect(headerLine).toContain("title");
    expect(headerLine).not.toContain("salary");
  });

  it("D209: writableRoles rejects unauthorized writes with 403 FIELD_ACCESS_DENIED and /catalog reflects readonly/omission", async () => {
    const salesCreateSalary = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
      payload: { title: "Bad Salary", salary: 99999 },
    });
    expect(salesCreateSalary.statusCode).toBe(403);
    expect((salesCreateSalary.json() as { error: { code: string } }).error.code).toBe(
      "FIELD_ACCESS_DENIED",
    );

    const salesCreateNotes = await app.inject({
      method: "POST",
      url: "/data/m32_crm/deal",
      headers: { origin: ORIGIN, cookie: aliceCookie, "x-company-id": mainCompanyId },
      payload: { title: "Bad Notes", notes: "Unauthorized" },
    });
    expect(salesCreateNotes.statusCode).toBe(403);
    expect((salesCreateNotes.json() as { error: { code: string } }).error.code).toBe(
      "FIELD_ACCESS_DENIED",
    );

    const salesCatalog = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { origin: ORIGIN, cookie: aliceCookie },
    });
    expect(salesCatalog.statusCode).toBe(200);
    const salesApps = (
      salesCatalog.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{
            apiName: string;
            fields: Array<{ apiName: string; readonly?: boolean }>;
          }>;
        }>;
      }
    ).apps;
    const salesDeal = salesApps
      .find((a) => a.apiName === "m32_crm")
      ?.models.find((m) => m.apiName === "deal");
    expect(salesDeal?.fields.find((f) => f.apiName === "salary")).toBeUndefined();
    expect(salesDeal?.fields.find((f) => f.apiName === "notes")?.readonly).toBe(true);

    const hrCatalog = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { origin: ORIGIN, cookie: hrCookie },
    });
    const hrApps = (
      hrCatalog.json() as {
        apps: Array<{
          apiName: string;
          models: Array<{
            apiName: string;
            fields: Array<{ apiName: string; readonly?: boolean }>;
          }>;
        }>;
      }
    ).apps;
    const hrDeal = hrApps
      .find((a) => a.apiName === "m32_crm")
      ?.models.find((m) => m.apiName === "deal");
    expect(hrDeal?.fields.find((f) => f.apiName === "salary")?.readonly).toBeUndefined();
    expect(hrDeal?.fields.find((f) => f.apiName === "notes")?.readonly).toBeUndefined();
  });

  it("D210: .smapp export/import round-trips recordRules, readableRoles, and writableRoles", async () => {
    const exported = await exportAppPackage(db, appId, { version: "1.0.0" });
    const pkg = exported.package;
    expect(pkg.recordRules?.length).toBeGreaterThanOrEqual(3);

    const dealModel = pkg.models.find((m) => m.apiName === "deal");
    const salaryField = dealModel?.fields.find((f) => f.apiName === "salary");
    expect(salaryField?.readableRoles).toEqual(["hr"]);
    expect(salaryField?.writableRoles).toEqual(["hr"]);

    // Import into a brand new app apiName to verify clean round-trip creation
    const clonedPkg: SmappPackage = {
      ...pkg,
      manifest: {
        ...pkg.manifest,
        apiName: "m32_crm_clone",
        label: "M32 CRM Clone",
      },
    };
    const applied = await applyAppPackage(db, { package: clonedPkg, confirmWarnings: true });
    expect(applied.install.appApiName).toBe("m32_crm_clone");

    const clonedRules = await db
      .selectFrom("_sys_record_rules")
      .selectAll()
      .where("app_id", "=", applied.install.appId)
      .execute();
    expect(clonedRules.length).toBe(pkg.recordRules?.length);

    const clonedSalary = await db
      .selectFrom("_sys_fields as f")
      .innerJoin("_sys_models as m", "m.id", "f.model_id")
      .select(["f.readable_roles", "f.writable_roles"])
      .where("m.app_id", "=", applied.install.appId)
      .where("f.api_name", "=", "salary")
      .executeTakeFirstOrThrow();
    expect(clonedSalary.readable_roles).toEqual(["hr"]);
    expect(clonedSalary.writable_roles).toEqual(["hr"]);
  });
});
