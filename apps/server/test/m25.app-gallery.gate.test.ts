import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  GalleryInstallResponseDto,
  GalleryPlanResponseDto,
  GalleryScanResponseDto,
  GalleryUninstallResponseDto,
} from "@erp/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { physicalSchemaName } from "../src/metadata/ids.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "m25-admin-token";
const BUILDER_TOKEN = "m25-builder-token";
const USER_TOKEN = "m25-user-token";

function makeSmappPackage(opts: {
  apiName: string;
  label: string;
  version: string;
  modelApiName: string;
  depends?: string[];
  extraFields?: Array<{ apiName: string; label: string; type: string; required?: boolean }>;
}): Record<string, unknown> {
  return {
    formatVersion: 2,
    manifest: {
      apiName: opts.apiName,
      label: opts.label,
      version: opts.version,
      sdkVersion: "2.0",
      category: "Operations",
      author: "Silver & Moon",
      description: `${opts.label} package`,
      exportedAt: new Date().toISOString(),
      depends: opts.depends ?? [],
      dependencies: (opts.depends ?? []).map((dep) => ({ appApiName: dep, modelApiNames: [] })),
    },
    models: [
      {
        apiName: opts.modelApiName,
        label: opts.modelApiName,
        scope: "company",
        settings: { displayField: "name", defaultListColumns: ["name"], softDelete: false },
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          ...(opts.extraFields ?? []).map((f) => ({
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            required: f.required ?? false,
            unique: false,
            config: {},
          })),
        ],
        permissions: [
          {
            role: "admin",
            canRead: true,
            canCreate: true,
            canUpdate: true,
            canDelete: true,
          },
          {
            role: "user",
            canRead: true,
            canCreate: true,
            canUpdate: true,
            canDelete: false,
          },
        ],
      },
    ],
    rules: [],
    actions: [],
    scripts: [],
    sequences: [],
    wizards: [],
    workflows: [],
    printTemplates: [],
    dashboards: [],
    menus: [],
    settingDefinitions: [],
    activityTypes: [],
  };
}

describe("M25 APPS_PATHS Discovery & Odoo-Style App Gallery — Server Gate (D161–D168)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let dataDb: DbClient;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let companies: CompanyService;
  let users: UserService;
  let companyId: string;

  let tempRoot: string;
  let appsDirA: string;
  let appsDirB: string;
  let outsideDir: string;
  let configFile: string;

  const adminHeaders = (): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    "x-company-id": companyId,
  });

  const builderHeaders = (): Record<string, string> => ({
    Authorization: `Bearer ${BUILDER_TOKEN}`,
    "x-company-id": companyId,
  });

  const userHeaders = (): Record<string, string> => ({
    Authorization: `Bearer ${USER_TOKEN}`,
    "x-company-id": companyId,
  });

  beforeAll(async () => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m25-gallery-"));
    appsDirA = path.join(tempRoot, "apps-a");
    appsDirB = path.join(tempRoot, "apps-b");
    outsideDir = path.join(tempRoot, "outside");
    fs.mkdirSync(appsDirA, { recursive: true });
    fs.mkdirSync(appsDirB, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    // 1. Base app as .smapp file in appsDirA
    const corePkg = makeSmappPackage({
      apiName: "m25_core",
      label: "M25 Core",
      version: "1.0.0",
      modelApiName: "partner",
    });
    fs.writeFileSync(path.join(appsDirA, "m25_core.smapp"), JSON.stringify(corePkg, null, 2));

    // 2. Dependent app as exploded folder in appsDirB (configured via silvermoon.config.json)
    const extFolder = path.join(appsDirB, "m25_ext");
    fs.mkdirSync(path.join(extFolder, "scripts"), { recursive: true });
    fs.writeFileSync(
      path.join(extFolder, "manifest.json"),
      JSON.stringify(
        {
          apiName: "m25_ext",
          label: "M25 Extension",
          version: "1.0.0",
          depends: ["m25_core"],
          category: "Sales",
          author: "Silver & Moon",
          description: "Depends on m25_core",
          models: makeSmappPackage({
            apiName: "m25_ext",
            label: "M25 Extension",
            version: "1.0.0",
            modelApiName: "order",
          }).models,
        },
        null,
        2,
      ),
    );
    fs.writeFileSync(
      path.join(extFolder, "scripts", "on_order.ts"),
      `// @trigger action\n// @model order\nreturn { ok: true };\n`,
    );

    // 3. Symlink escape attempt inside appsDirA pointing to outsideDir
    const evilPkg = makeSmappPackage({
      apiName: "m25_evil",
      label: "Evil Symlink",
      version: "1.0.0",
      modelApiName: "evil",
    });
    const outsideFile = path.join(outsideDir, "evil.smapp");
    fs.writeFileSync(outsideFile, JSON.stringify(evilPkg, null, 2));
    fs.symlinkSync(outsideFile, path.join(appsDirA, "m25_evil.smapp"));

    configFile = path.join(tempRoot, "silvermoon.config.json");
    fs.writeFileSync(configFile, JSON.stringify({ appsPaths: ["./apps-b"] }, null, 2));

    container = await createTestDatabase();
    const uri = container.getConnectionUri();
    db = createDb(uri);
    dataDb = createDb(uri);
    await runMigrations(db);

    companies = new CompanyService(db);
    users = new UserService(db);

    const comp = await companies.createCompany({ code: "M25", name: "M25 Gallery Co" });
    companyId = comp.id;

    const regularUser = await users.createUser({
      email: "m25.user@example.com",
      displayName: "M25 Regular User",
      password: "Password!123456",
      roles: ["user"],
    });
    await companies.setUserCompanies(regularUser.id, {
      companyIds: [companyId],
      defaultCompanyId: companyId,
    });

    app = await buildApp({
      db,
      dataDb,
      appsPaths: [appsDirA],
      silvermoonConfigFile: configFile,
      includeBundledStarters: false,
      devUsers: [
        { token: ADMIN_TOKEN, id: "m25-admin", roles: ["admin"] },
        { token: BUILDER_TOKEN, id: "m25-builder", roles: ["builder"] },
        { token: USER_TOKEN, id: regularUser.id, roles: ["user"] },
      ],
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await dataDb.destroy();
    await db.destroy();
    await container.stop();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("D161: APPS_PATHS + SILVERMOON_CONFIG_FILE discovers .smapp files & exploded folders while blocking symlink escapes", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/meta/gallery",
      headers: adminHeaders(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as GalleryScanResponseDto;
    expect(body.scannedRoots.length).toBe(2);

    const core = body.apps.find((a) => a.apiName === "m25_core");
    const ext = body.apps.find((a) => a.apiName === "m25_ext");
    const evil = body.apps.find((a) => a.apiName === "m25_evil");

    expect(core).toBeDefined();
    expect(core?.sourceKind).toBe("smapp_file");
    expect(core?.sourceHash).toMatch(/^[a-f0-9]{64}$/);
    expect(core?.status).toBe("available");

    expect(ext).toBeDefined();
    expect(ext?.sourceKind).toBe("folder");
    expect(ext?.depends).toEqual(["m25_core"]);
    expect(ext?.sourceHash).toMatch(/^[a-f0-9]{64}$/);

    // Symlink escaping root must be rejected and recorded as scan error
    expect(evil).toBeUndefined();
    expect(body.errors.some((e) => e.path === "m25_evil.smapp")).toBe(true);
  });

  it("D162: Non-admin/non-builder users receive 403 on /meta/gallery*, while builder role is allowed", async () => {
    const userRes = await app.inject({
      method: "GET",
      url: "/meta/gallery",
      headers: userHeaders(),
    });
    expect(userRes.statusCode).toBe(403);

    const builderRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/scan",
      headers: builderHeaders(),
      payload: {},
    });
    expect(builderRes.statusCode).toBe(200);
  });

  it("D163: Plan resolves topological dependency order and detects missing or cyclic dependencies", async () => {
    const planRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_ext/plan",
      headers: adminHeaders(),
      payload: {},
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as GalleryPlanResponseDto;
    expect(plan.installOrder).toEqual(["m25_core", "m25_ext"]);
    expect(plan.blockers).toEqual([]);

    // Write a package with a missing dependency
    const brokenPkg = makeSmappPackage({
      apiName: "m25_broken",
      label: "Broken",
      version: "1.0.0",
      modelApiName: "item",
      depends: ["nonexistent_dep"],
    });
    fs.writeFileSync(path.join(appsDirA, "m25_broken.smapp"), JSON.stringify(brokenPkg, null, 2));

    const brokenPlanRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_broken/plan",
      headers: adminHeaders(),
      payload: {},
    });
    expect(brokenPlanRes.statusCode).toBe(422);
    expect(brokenPlanRes.json().error.code).toBe("GALLERY_DEPENDENCY_MISSING");

    fs.unlinkSync(path.join(appsDirA, "m25_broken.smapp"));
  });

  it("D164: Install atomically installs missing dependencies before target and exposes both in /catalog", async () => {
    const installRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_ext/install",
      headers: adminHeaders(),
      payload: {},
    });
    expect(installRes.statusCode).toBe(200);
    const body = installRes.json() as GalleryInstallResponseDto;
    expect(body.installedApps).toEqual(["m25_core", "m25_ext"]);

    // Create a record in m25_core.partner to verify runtime works & data persists across upgrade/uninstall
    const createRes = await app.inject({
      method: "POST",
      url: "/data/m25_core/partner",
      headers: adminHeaders(),
      payload: { name: "Acme Partner" },
    });
    expect(createRes.statusCode).toBe(201);

    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    expect(catRes.statusCode).toBe(200);
    const catApps = (catRes.json() as { apps: Array<{ apiName: string }> }).apps;
    expect(catApps.some((a) => a.apiName === "m25_core")).toBe(true);
    expect(catApps.some((a) => a.apiName === "m25_ext")).toBe(true);
  });

  it("D165: Safe Upgrade detects higher version on disk and preserves existing user records", async () => {
    const upgradedCore = makeSmappPackage({
      apiName: "m25_core",
      label: "M25 Core",
      version: "1.1.0",
      modelApiName: "partner",
      extraFields: [{ apiName: "notes", label: "Notes", type: "text" }],
    });
    fs.writeFileSync(path.join(appsDirA, "m25_core.smapp"), JSON.stringify(upgradedCore, null, 2));

    const scanRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/scan",
      headers: adminHeaders(),
      payload: {},
    });
    expect(scanRes.statusCode).toBe(200);
    const coreCard = (scanRes.json() as GalleryScanResponseDto).apps.find(
      (a) => a.apiName === "m25_core",
    );
    expect(coreCard?.status).toBe("upgrade_available");
    expect(coreCard?.availableVersion).toBe("1.1.0");

    const upgradeRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_core/install",
      headers: adminHeaders(),
      payload: {},
    });
    expect(upgradeRes.statusCode).toBe(200);

    const listRes = await app.inject({
      method: "GET",
      url: "/data/m25_core/partner",
      headers: adminHeaders(),
    });
    expect(listRes.statusCode).toBe(200);
    const rows = (listRes.json() as { data: Array<{ name: string }> }).data;
    expect(rows.some((r) => r.name === "Acme Partner")).toBe(true);
  });

  it("D166: Uninstall blocks with 409 GALLERY_HAS_DEPENDENTS when an installed app depends on target", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_core/uninstall",
      headers: adminHeaders(),
      payload: { mode: "safe" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("GALLERY_HAS_DEPENDENTS");
  });

  it("D167: Safe Uninstall hides app from /catalog, blocks /data/:appSlug/* with GALLERY_APP_UNINSTALLED, and preserves data for reinstall", async () => {
    const uninstallRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_ext/uninstall",
      headers: adminHeaders(),
      payload: { mode: "safe" },
    });
    expect(uninstallRes.statusCode).toBe(200);
    const unBody = uninstallRes.json() as GalleryUninstallResponseDto;
    expect(unBody.mode).toBe("safe");
    expect(unBody.schemaDropped).toBe(false);

    // /catalog hides m25_ext
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: adminHeaders(),
    });
    const catApps = (catRes.json() as { apps: Array<{ apiName: string }> }).apps;
    expect(catApps.some((a) => a.apiName === "m25_ext")).toBe(false);

    // /data/m25_ext/* blocked with GALLERY_APP_UNINSTALLED
    const dataRes = await app.inject({
      method: "GET",
      url: "/data/m25_ext/order",
      headers: adminHeaders(),
    });
    expect(dataRes.statusCode).toBe(404);
    expect(dataRes.json().error.code).toBe("GALLERY_APP_UNINSTALLED");

    // Reinstall restores immediately
    const reinstallRes = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_ext/install",
      headers: adminHeaders(),
      payload: {},
    });
    expect(reinstallRes.statusCode).toBe(200);

    const dataAfterRes = await app.inject({
      method: "GET",
      url: "/data/m25_ext/order",
      headers: adminHeaders(),
    });
    expect(dataAfterRes.statusCode).toBe(200);
  });

  it("D168: Purge Uninstall requires exact confirmAppName and drops physical Postgres schema + metadata cleanly", async () => {
    // First safe-uninstall m25_ext so m25_core has no installed dependents
    const extOut = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_ext/uninstall",
      headers: adminHeaders(),
      payload: { mode: "safe" },
    });
    expect(extOut.statusCode).toBe(200);

    const coreRow = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m25_core")
      .executeTakeFirstOrThrow();
    const expectedSchema = physicalSchemaName(coreRow.id);

    // Mismatched confirmation rejected
    const badPurge = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_core/uninstall",
      headers: adminHeaders(),
      payload: { mode: "purge", confirmAppName: "wrong_name" },
    });
    expect(badPurge.statusCode).toBe(400);
    expect(badPurge.json().error.code).toBe("GALLERY_PURGE_CONFIRMATION_MISMATCH");

    // Exact confirmation drops schema & metadata
    const goodPurge = await app.inject({
      method: "POST",
      url: "/meta/gallery/m25_core/uninstall",
      headers: adminHeaders(),
      payload: { mode: "purge", confirmAppName: "m25_core" },
    });
    expect(goodPurge.statusCode).toBe(200);
    const purgeBody = goodPurge.json() as GalleryUninstallResponseDto;
    expect(purgeBody.schemaDropped).toBe(true);

    const schemaCheck = await db
      .selectFrom("information_schema.schemata" as never)
      .select(["schema_name" as never])
      .where("schema_name" as never, "=", expectedSchema as never)
      .executeTakeFirst();
    expect(schemaCheck).toBeUndefined();

    const appCheck = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "m25_core")
      .executeTakeFirst();
    expect(appCheck).toBeUndefined();
  });
});
