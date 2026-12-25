import crypto from "node:crypto";
import {
  type AppCompatibilityReport,
  getSmappSigningPayload,
  type PackageApplyResponse,
  type PackagePlanResponse,
  PLATFORM_VERSION,
} from "@erp/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { generateEd25519Keypair } from "../src/packages/crypto.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { compileScriptSource } from "../src/scripting/compiler.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m24-admin-token";

describe("M24 Zero-Rewrite Version Compatibility Engine — Server Gate (D153–D160)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let dataDb: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let meta: MetadataService;
  let companies: CompanyService;
  let users: UserService;

  let companyId: string;
  let userSessionToken: string;

  const keypair = generateEd25519Keypair();
  const publisherName = "Silver & Moon M24 Publisher";
  let prevTrustedKeysEnv: string | undefined;

  const adminHeaders = (): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const userCookieHeaders = (): Record<string, string> => ({
    cookie: `erp_session=${userSessionToken}`,
    origin: "http://localhost:5173",
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    dataDb = createDb(uri);
    await runMigrations(db);

    companies = new CompanyService(db);
    users = new UserService(db);
    meta = new MetadataService(db);

    const comp = await companies.createCompany({ code: "M24", name: "M24 Compat Co" });
    companyId = comp.id;

    const regularUser = await users.createUser({
      email: "m24.user@example.com",
      displayName: "M24 Regular User",
      password: "Password!123456",
      roles: ["user"],
    });
    await companies.setUserCompanies(regularUser.id, {
      companyIds: [companyId],
      defaultCompanyId: companyId,
    });

    prevTrustedKeysEnv = process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
    process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = JSON.stringify([
      {
        keyId: keypair.keyId,
        publisher: publisherName,
        publicKeyPem: keypair.publicKeyPem,
      },
    ]);

    app = await buildApp({
      db,
      dataDb,
      devUsers: [{ token: ADMIN_TOKEN, id: "m24-admin", roles: ["admin"] }],
    });
    await app.ready();

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { origin: "http://localhost:5173" },
      payload: { email: "m24.user@example.com", password: "Password!123456" },
    });
    expect(loginRes.statusCode).toBe(200);
    const cookie = loginRes.cookies.find((c) => c.name === "erp_session");
    expect(cookie?.value).toBeTruthy();
    userSessionToken = cookie?.value ?? "";
  });

  afterAll(async () => {
    if (prevTrustedKeysEnv === undefined) {
      delete process.env.PACKAGE_TRUSTED_PUBLIC_KEYS;
    } else {
      process.env.PACKAGE_TRUSTED_PUBLIC_KEYS = prevTrustedKeysEnv;
    }
    await app.close();
    await dataDb.destroy();
    await db.destroy();
    await container.stop();
  });

  it("D153: Deterministic v1 -> v2 manifest migration upgrades formatVersion 1 package cleanly without mutating script sourceTs", async () => {
    const legacySourceTs = `
      const res = db.find("m24_v1_app", "customer", { limit: 5 });
      return { note: "runtime=" + ctx.runtime.sdkVersion + ",count=" + res.data.length };
    `.trim();

    const v1Package = {
      formatVersion: 1,
      manifest: {
        apiName: "m24_v1_app",
        label: "M24 Legacy V1 App",
        version: "1.0.0",
        exportedAt: "2025-01-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [
        {
          apiName: "customer",
          label: "Customer",
          scope: "company",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
        {
          apiName: "order",
          label: "Order",
          scope: "company",
          fields: [
            { apiName: "code", label: "Code", type: "text", required: true },
            { apiName: "note", label: "Note", type: "text", required: false },
            {
              apiName: "customer_id",
              label: "Customer",
              type: "relation",
              required: false,
              relation: {
                targetAppApiName: "m24_v1_app",
                targetModelApiName: "customer",
                onDelete: "restrict",
              },
            },
          ],
        },
      ],
      scripts: [
        {
          name: "order_before_create",
          label: "Order Before Create",
          trigger: "before_create",
          modelApiName: "order",
          sourceTs: legacySourceTs,
          enabled: true,
        },
      ],
      actions: [
        {
          modelApiName: "order",
          scriptName: "order_before_create",
          name: "legacy_action",
          label: "Legacy Action",
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: v1Package },
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as PackagePlanResponse;
    expect(plan.blockers).toHaveLength(0);
    expect(plan.compatibility).toBeDefined();
    expect(plan.compatibility?.sourceFormatVersion).toBe(1);
    expect(plan.compatibility?.targetFormatVersion).toBe(2);
    expect(plan.compatibility?.effectiveSdkVersion).toBe("1.5");
    expect(plan.compatibility?.migrated).toBe(true);
    expect(plan.compatibility?.appliedMigrations.map((m) => m.id)).toEqual(
      expect.arrayContaining([
        "v1_to_v2_format_version",
        "v1_to_v2_default_sdk_version",
        "v1_to_v2_relation_field_alias",
        "v1_to_v2_action_form_location",
        "v1_to_v2_default_collections",
      ]),
    );

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: adminHeaders(),
      payload: { package: v1Package, confirmWarnings: true },
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = applyRes.json() as PackageApplyResponse;
    expect(applied.install.appApiName).toBe("m24_v1_app");

    const appRow = await db
      .selectFrom("_sys_apps")
      .select(["id", "sdk_version", "source_format_version", "compat_migrations_json"])
      .where("api_name", "=", "m24_v1_app")
      .executeTakeFirstOrThrow();
    expect(appRow.sdk_version).toBe("1.5");
    expect(appRow.source_format_version).toBe(1);
    expect(appRow.compat_migrations_json.length).toBeGreaterThanOrEqual(5);

    const scriptRow = await db
      .selectFrom("_sys_scripts")
      .select(["source_ts"])
      .where("app_id", "=", appRow.id)
      .where("name", "=", "order_before_create")
      .executeTakeFirstOrThrow();
    // Script source must remain untouched
    expect(scriptRow.source_ts).toBe(legacySourceTs);
  });

  it("D154: Cryptographic signature verification runs on raw incoming package BEFORE manifest migration", async () => {
    const rawV1Unsigned = {
      formatVersion: 1,
      manifest: {
        apiName: "m24_signed_v1",
        label: "M24 Signed V1",
        version: "1.0.0",
        exportedAt: "2025-01-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [
        {
          apiName: "item",
          label: "Item",
          scope: "company",
          fields: [
            { apiName: "title", label: "Title", type: "text", required: true },
            {
              apiName: "parent_id",
              label: "Parent",
              type: "relation",
              required: false,
              relation: {
                targetAppApiName: "m24_signed_v1",
                targetModelApiName: "item",
                onDelete: "restrict",
              },
            },
          ],
        },
      ],
    };

    const sigMeta = {
      algorithm: "ed25519" as const,
      keyId: keypair.keyId,
      publisher: publisherName,
      signedAt: "2025-01-01T00:00:00.000Z",
      locked: false,
      requiresLicense: false,
    };
    const payload = getSmappSigningPayload({
      ...rawV1Unsigned,
      signature: sigMeta,
    } as Parameters<typeof getSmappSigningPayload>[0]);
    const signatureBase64 = crypto
      .sign(null, Buffer.from(payload, "utf8"), keypair.privateKeyPem)
      .toString("base64");

    const signedRawV1 = {
      ...rawV1Unsigned,
      signature: {
        ...sigMeta,
        signatureBase64,
      },
    };

    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: signedRawV1 },
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as PackagePlanResponse;
    expect(plan.signatureStatus).toBe("verified");
    expect(plan.blockers).toHaveLength(0);
    expect(plan.compatibility?.migrated).toBe(true);

    // Tampering with raw v1 payload must fail signature verification
    const tampered = {
      ...signedRawV1,
      manifest: { ...signedRawV1.manifest, label: "Tampered Label" },
    };
    const tamperedRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: tampered },
    });
    expect(tamperedRes.statusCode).toBe(200);
    const tamperedPlan = tamperedRes.json() as PackagePlanResponse;
    expect(tamperedPlan.signatureStatus).toBe("invalid");
    expect(tamperedPlan.blockers[0]?.code).toBe("PACKAGE_SIGNATURE_INVALID");
  });

  it("D155: Rejects minPlatformVersion > PLATFORM_VERSION (422 PLATFORM_VERSION_TOO_OLD) and formatVersion > 2 (422 UNSUPPORTED_FORMAT_VERSION)", async () => {
    const futurePlatformPkg = {
      formatVersion: 2,
      manifest: {
        apiName: "m24_future_plat",
        label: "Future Platform App",
        version: "1.0.0",
        minPlatformVersion: "9.9.0",
        exportedAt: "2026-12-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [],
    };
    const futureRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: futurePlatformPkg },
    });
    expect(futureRes.statusCode).toBe(422);
    expect((futureRes.json() as { error: { code: string } }).error.code).toBe(
      "PLATFORM_VERSION_TOO_OLD",
    );

    const futureFormatPkg = {
      formatVersion: 3,
      manifest: {
        apiName: "m24_future_fmt",
        label: "Future Format App",
        version: "1.0.0",
        exportedAt: "2026-12-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [],
    };
    const fmtRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: futureFormatPkg },
    });
    expect(fmtRes.statusCode).toBe(422);
    expect((fmtRes.json() as { error: { code: string } }).error.code).toBe(
      "UNSUPPORTED_FORMAT_VERSION",
    );

    // Malformed manifest with formatVersion: 99 still returns 400 PACKAGE_INVALID
    const malformedRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: { formatVersion: 99, manifest: { apiName: "BAD!" } } },
    });
    expect(malformedRes.statusCode).toBe(400);
    expect((malformedRes.json() as { error: { code: string } }).error.code).toBe("PACKAGE_INVALID");
  });

  it("D156: Export emits formatVersion 2 with sdkVersion and minPlatformVersion, and re-imports with migrated=false", async () => {
    const v1App = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m24_v1_app")
      .executeTakeFirstOrThrow();

    const exported = await exportAppPackage(db, v1App.id, { version: "1.1.0" });
    expect(exported.package.formatVersion).toBe(2);
    expect(exported.package.manifest.sdkVersion).toBe("1.5");
    expect(exported.package.manifest.minPlatformVersion).toBe(PLATFORM_VERSION);

    const rePlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: adminHeaders(),
      payload: { package: exported.package },
    });
    expect(rePlanRes.statusCode).toBe(200);
    const rePlan = rePlanRes.json() as PackagePlanResponse;
    expect(rePlan.compatibility?.sourceFormatVersion).toBe(2);
    expect(rePlan.compatibility?.migrated).toBe(false);
    expect(rePlan.compatibility?.appliedMigrations).toHaveLength(0);
  });

  it("D157: ctx.runtime exposes frozen { sdkVersion, platformVersion } and per-script sdk_version override takes precedence", async () => {
    const v1App = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m24_v1_app")
      .executeTakeFirstOrThrow();

    // Create a second script with per-script sdk_version override = "2.0"
    const overrideSource = `
      "use strict";
      try { ctx.runtime.sdkVersion = "9.9"; } catch (_) {}
      return { patch: { code: "SDK-" + ctx.runtime.sdkVersion + "-" + ctx.runtime.platformVersion } };
    `.trim();
    const compiled = await compileScriptSource(overrideSource, { trigger: "before_create" });

    await db
      .insertInto("_sys_scripts")
      .values({
        id: "m24_override_script",
        app_id: v1App.id,
        model_id: (
          await db
            .selectFrom("_sys_models")
            .select(["id"])
            .where("app_id", "=", v1App.id)
            .where("api_name", "=", "order")
            .executeTakeFirstOrThrow()
        ).id,
        name: "a_override_runtime",
        label: "Override Runtime",
        trigger: "before_create",
        source_ts: overrideSource,
        compiled_js: compiled,
        sdk_version: "2.0",
        enabled: true,
      })
      .execute();

    // First insert a customer so db.find has 1 row
    const custRes = await app.inject({
      method: "POST",
      url: "/data/m24_v1_app/customer",
      headers: adminHeaders(),
      payload: { name: "Acme Legacy" },
    });
    expect(custRes.statusCode).toBe(201);

    const orderRes = await app.inject({
      method: "POST",
      url: "/data/m24_v1_app/order",
      headers: adminHeaders(),
      payload: { code: "INIT" },
    });
    expect(orderRes.statusCode).toBe(201);
    const createdOrder = (orderRes.json() as { data: { code: string; note: string } }).data;
    expect(createdOrder.code).toBe(`SDK-2.0-${PLATFORM_VERSION}`);
    expect(createdOrder.note).toBe("runtime=1.5,count=1");
  });

  it("D158: Legacy 1.5 shims (db.find + plain-object return) work without rewrite and upsert _sys_compat_notices with hit_count", async () => {
    // Trigger a second record creation to verify hit_count increments
    const orderRes2 = await app.inject({
      method: "POST",
      url: "/data/m24_v1_app/order",
      headers: adminHeaders(),
      payload: { code: "INIT2" },
    });
    expect(orderRes2.statusCode).toBe(201);

    const v1App = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m24_v1_app")
      .executeTakeFirstOrThrow();

    const notices = await db
      .selectFrom("_sys_compat_notices")
      .select(["code", "hit_count", "severity"])
      .where("app_id", "=", v1App.id)
      .orderBy("code", "asc")
      .execute();

    expect(notices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "SHIM_DB_FIND", hit_count: 2, severity: "warning" }),
        expect.objectContaining({
          code: "SHIM_PLAIN_HOOK_RETURN",
          hit_count: 2,
          severity: "warning",
        }),
      ]),
    );
  });

  it("D159: Native 2.0 runtime does not expose db.find and rejects plain-object hook return", async () => {
    const nativeApp = await meta.createApp({ apiName: "m24_native_app", label: "M24 Native App" });
    const model = await meta.createModel(nativeApp.id, {
      apiName: "ticket",
      label: "Ticket",
      scope: "company",
      fields: [{ apiName: "subject", label: "Subject", type: "text", required: true }],
    });

    const badFindSource = `
      const rows = db.find("m24_native_app", "ticket", { limit: 1 });
      return { subject: "Found " + rows.length };
    `.trim();
    const badCompiled = await compileScriptSource(badFindSource, { trigger: "before_create" });

    await db
      .insertInto("_sys_scripts")
      .values({
        id: "m24_native_find_script",
        app_id: nativeApp.id,
        model_id: model.id,
        name: "native_db_find_blocked",
        label: "Native db.find Blocked",
        trigger: "before_create",
        source_ts: badFindSource,
        compiled_js: badCompiled,
        enabled: true,
      })
      .execute();

    const createRes = await app.inject({
      method: "POST",
      url: "/data/m24_native_app/ticket",
      headers: adminHeaders(),
      payload: { subject: "Hello" },
    });
    expect(createRes.statusCode).toBe(400);
    expect((createRes.json() as { error: { code: string } }).error.code).toBe(
      "SCRIPT_RUNTIME_ERROR",
    );
  });

  it("D160: GET/PATCH /meta/apps/:appId/compatibility enforces admin RBAC, validates sdkVersion (422), and upgrades SDK / clears notices", async () => {
    const v1App = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m24_v1_app")
      .executeTakeFirstOrThrow();

    // Non-admin blocked
    const userGet = await app.inject({
      method: "GET",
      url: `/meta/apps/${v1App.id}/compatibility`,
      headers: userCookieHeaders(),
    });
    expect(userGet.statusCode).toBe(403);

    // Admin GET returns deprecation_hints + notices
    const adminGet = await app.inject({
      method: "GET",
      url: `/meta/apps/${v1App.id}/compatibility`,
      headers: adminHeaders(),
    });
    expect(adminGet.statusCode).toBe(200);
    const report = adminGet.json() as AppCompatibilityReport;
    expect(report.status).toBe("deprecation_hints");
    expect(report.sdkVersion).toBe("1.5");
    expect(report.notices.length).toBeGreaterThanOrEqual(2);

    // Invalid sdkVersion returns 422 UNSUPPORTED_SDK_VERSION
    const invalidPatch = await app.inject({
      method: "PATCH",
      url: `/meta/apps/${v1App.id}/compatibility`,
      headers: adminHeaders(),
      payload: { sdkVersion: "9.9" },
    });
    expect(invalidPatch.statusCode).toBe(422);
    expect((invalidPatch.json() as { error: { code: string } }).error.code).toBe(
      "UNSUPPORTED_SDK_VERSION",
    );

    // Upgrade SDK to 2.0 and clear notices -> status becomes "native"
    const upgradePatch = await app.inject({
      method: "PATCH",
      url: `/meta/apps/${v1App.id}/compatibility`,
      headers: adminHeaders(),
      payload: { sdkVersion: "2.0", clearNotices: true },
    });
    expect(upgradePatch.statusCode).toBe(200);
    const upgraded = upgradePatch.json() as AppCompatibilityReport;
    expect(upgraded.sdkVersion).toBe("2.0");
    expect(upgraded.notices).toHaveLength(0);
    expect(upgraded.status).toBe("native");

    // Native app reports "native"
    const nativeApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m24_native_app")
      .executeTakeFirstOrThrow();
    const nativeReportRes = await app.inject({
      method: "GET",
      url: `/meta/apps/${nativeApp.id}/compatibility`,
      headers: adminHeaders(),
    });
    expect(nativeReportRes.statusCode).toBe(200);
    expect((nativeReportRes.json() as AppCompatibilityReport).status).toBe("native");
  });
});
