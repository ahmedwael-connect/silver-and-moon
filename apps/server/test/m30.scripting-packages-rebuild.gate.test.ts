import { generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getSmappSigningPayload, type SmappPackage } from "@erp/shared";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ActionExecutor } from "../src/actions/executor.js";
import { CompanyService } from "../src/auth/companies.js";
import { ChatterService } from "../src/chatter/service.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { scanGallerySources } from "../src/gallery/scanner.js";
import { planGalleryInstall, uninstallGalleryApp } from "../src/gallery/service.js";
import { MenuService } from "../src/menus/service.js";
import { createIndexInTrx } from "../src/metadata/indexes.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import { compileScriptSource } from "../src/scripting/compiler.js";
import { ScriptDispatcher } from "../src/scripting/dispatcher.js";
import { runSandboxedScript } from "../src/scripting/runner.js";
import { AppSecretsService } from "../src/scripting/secrets.js";
import { ScriptService } from "../src/scripting/service.js";
import { generateScriptTypeDefinitions } from "../src/scripting/typegen.js";
import { AppSettingsService } from "../src/settings/service.js";
import { WizardExecutor } from "../src/wizards/executor.js";
import { WorkflowExecutor } from "../src/workflows/executor.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_ACTOR = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "admin@m30.test",
  name: "M30 Admin",
  roles: ["admin", "builder"],
  isActive: true,
};

function makeBasePackage(
  overrides: Partial<SmappPackage> & { apiName: string; version: string },
): SmappPackage {
  const { apiName, version, ...rest } = overrides;
  return {
    formatVersion: 2,
    manifest: {
      apiName,
      label: apiName,
      version,
      sdkVersion: "2.0",
      minPlatformVersion: "1.0.0",
      exportedAt: "2026-01-01T00:00:00.000Z",
      dependencies: [],
    },
    models: [],
    sequences: [],
    workflows: [],
    rules: [],
    scripts: [],
    actions: [],
    activityTypes: [],
    wizards: [],
    printTemplates: [],
    dashboards: [],
    schedules: [],
    ...rest,
  };
}

describe("M30 Scripting Engine, Packages, App Gallery & Metadata Rebuild Integrity (D189–D196)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let cache: ModelRuntimeCache;
  let companyId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    cache = new ModelRuntimeCache();
    const companies = await new CompanyService(db).listCompanies();
    const firstCompany = companies[0];
    if (!firstCompany) {
      throw new Error("Expected seeded MAIN company");
    }
    companyId = firstCompany.id;
  });

  afterAll(async () => {
    await db.destroy();
    await container.stop();
  });

  it("D189: .smapp menus insert after dashboards, preserve customer menus on upgrade, and reject cycles", async () => {
    const pkgV1 = makeBasePackage({
      apiName: "m30_menu_app",
      version: "1.0.0",
      dashboards: [
        {
          name: "m30_overview_dash",
          label: "Overview",
          description: null,
          widgets: [],
          allowedRoles: [],
          enabled: true,
        },
      ],
      menus: [
        {
          key: "root_dash",
          parentKey: null,
          kind: "dashboard",
          label: "Overview Dashboard",
          labelAr: null,
          icon: "layout-dashboard",
          modelApiName: null,
          dashboardName: "m30_overview_dash",
          targetUrl: null,
          sequence: 10,
        },
      ],
    });

    const installRes = await applyAppPackage(
      db,
      { package: pkgV1, allowDowngrade: false, confirmWarnings: true, applyPermissions: false },
      { actorId: ADMIN_ACTOR.id, runtimeCache: cache },
    );
    const appId = installRes.install.appId;

    const dashRow = await db
      .selectFrom("_sys_dashboards")
      .select(["id"])
      .where("name", "=", "m30_overview_dash")
      .executeTakeFirstOrThrow();

    const menusAfterInstall = await db
      .selectFrom("_sys_app_menus")
      .select(["id", "label", "dashboard_id", "package_managed"])
      .where("app_id", "=", appId)
      .execute();

    expect(menusAfterInstall).toHaveLength(1);
    expect(menusAfterInstall[0]?.dashboard_id).toBe(dashRow.id);

    // Mark installed menu as package_managed = true and add a customer menu (package_managed = false)
    await db
      .updateTable("_sys_app_menus")
      .set({ package_managed: true })
      .where("app_id", "=", appId)
      .execute();

    await db
      .insertInto("_sys_app_menus")
      .values({
        id: "mn_m30_customer_01",
        app_id: appId,
        parent_id: null,
        kind: "link",
        label: "Customer Custom Link",
        label_ar: null,
        icon: null,
        model_id: null,
        dashboard_id: null,
        target_url: "/custom-link",
        sequence: 99,
        package_managed: false,
      })
      .execute();

    // Upgrade package with a new package menu -> customer menu must be preserved
    const pkgV2 = makeBasePackage({
      apiName: "m30_menu_app",
      version: "1.1.0",
      dashboards: pkgV1.dashboards,
      menus: [
        {
          key: "root_dash",
          parentKey: null,
          kind: "dashboard",
          label: "Overview Dashboard v2",
          labelAr: null,
          icon: "layout-dashboard",
          modelApiName: null,
          dashboardName: "m30_overview_dash",
          targetUrl: null,
          sequence: 10,
        },
      ],
    });

    await applyAppPackage(
      db,
      { package: pkgV2, allowDowngrade: false, confirmWarnings: true, applyPermissions: false },
      { actorId: ADMIN_ACTOR.id, runtimeCache: cache },
    );

    const menusAfterUpgrade = await db
      .selectFrom("_sys_app_menus")
      .select(["label", "package_managed"])
      .where("app_id", "=", appId)
      .execute();
    const labels = menusAfterUpgrade.map((m) => m.label);
    expect(labels).toContain("Customer Custom Link");
    expect(labels).toContain("Overview Dashboard v2");

    // Cyclic menus must fail with APP_MENU_CYCLE
    const cyclicPkg = makeBasePackage({
      apiName: "m30_menu_cycle_app",
      version: "1.0.0",
      menus: [
        {
          key: "menu_a",
          parentKey: "menu_b",
          kind: "folder",
          label: "A",
          labelAr: null,
          icon: null,
          modelApiName: null,
          dashboardName: null,
          targetUrl: null,
          sequence: 1,
        },
        {
          key: "menu_b",
          parentKey: "menu_a",
          kind: "folder",
          label: "B",
          labelAr: null,
          icon: null,
          modelApiName: null,
          dashboardName: null,
          targetUrl: null,
          sequence: 2,
        },
      ],
    });

    await expect(
      applyAppPackage(
        db,
        {
          package: cyclicPkg,
          allowDowngrade: false,
          confirmWarnings: true,
          applyPermissions: false,
        },
        { actorId: ADMIN_ACTOR.id, runtimeCache: cache },
      ),
    ).rejects.toThrow(/APP_MENU_CYCLE/);
  });

  it("D190: library-to-library topological sort in applier and transitive recompilation on updateScript", async () => {
    // Deliberately list consumer and mid-library BEFORE base library
    const pkg = makeBasePackage({
      apiName: "m30_lib_app",
      version: "1.0.0",
      scripts: [
        {
          name: "consumer_action",
          label: "Consumer Action",
          trigger: "action",
          modelApiName: null,
          watchFields: null,
          sourceTs: `import { midVal } from "lib:lib_mid";\nreturn midVal();\n`,
          enabled: true,
        },
        {
          name: "lib_mid",
          label: "Mid Library",
          trigger: "library",
          modelApiName: null,
          watchFields: null,
          sourceTs: `import { baseVal } from "lib:lib_base";\nexport function midVal() { return baseVal() + 1; }\n`,
          enabled: true,
        },
        {
          name: "lib_base",
          label: "Base Library",
          trigger: "library",
          modelApiName: null,
          watchFields: null,
          sourceTs: `export function baseVal() { return 10; }\n`,
          enabled: true,
        },
      ],
    });

    const installRes = await applyAppPackage(
      db,
      { package: pkg, allowDowngrade: false, confirmWarnings: true, applyPermissions: false },
      { actorId: ADMIN_ACTOR.id, runtimeCache: cache },
    );
    const appId = installRes.install.appId;

    const consumerRow1 = await db
      .selectFrom("_sys_scripts")
      .select(["compiled_js"])
      .where("app_id", "=", appId)
      .where("name", "=", "consumer_action")
      .executeTakeFirstOrThrow();

    const run1 = await runSandboxedScript({ compiledJs: consumerRow1.compiled_js, ctx: {} });
    expect(run1.status).toBe("ok");
    expect(run1.result).toBe(11);

    // Update base library -> lib_mid and consumer_action must recompile in same trx
    const baseRow = await db
      .selectFrom("_sys_scripts")
      .select(["id", "revision"])
      .where("app_id", "=", appId)
      .where("name", "=", "lib_base")
      .executeTakeFirstOrThrow();

    const scriptService = new ScriptService(db);
    await scriptService.updateScript(
      baseRow.id,
      {
        baseRevision: baseRow.revision,
        sourceTs: `export function baseVal() { return 41; }\n`,
      },
      ADMIN_ACTOR.id,
    );

    const consumerRow2 = await db
      .selectFrom("_sys_scripts")
      .select(["compiled_js"])
      .where("app_id", "=", appId)
      .where("name", "=", "consumer_action")
      .executeTakeFirstOrThrow();

    const run2 = await runSandboxedScript({ compiledJs: consumerRow2.compiled_js, ctx: {} });
    expect(run2.status).toBe("ok");
    expect(run2.result).toBe(42);
  });

  it("D191: gallery purge FK guard, multi-app model deps, exporter cross-app O2M, and scanner metadata", async () => {
    // 1. Setup parent app & child app with cross-app FK + O2M inverse field
    const meta = new MetadataService(db);
    const appParent = await meta.createApp({ apiName: "m30_gal_parent", label: "Gal Parent" });
    const appChild = await meta.createApp({ apiName: "m30_gal_child", label: "Gal Child" });

    const parentModel = await meta.createModel(appParent.id, {
      apiName: "order",
      label: "Order",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true, unique: false }],
    });

    const childModel = await meta.createModel(appChild.id, {
      apiName: "line",
      label: "Line",
      scope: "company",
      fields: [
        { apiName: "desc", label: "Desc", type: "text", required: true, unique: false },
        {
          apiName: "order_ref",
          label: "Order Ref",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: parentModel.id, onDelete: "restrict" },
        },
      ],
    });
    const orderRefField = childModel.fields.find((f) => f.apiName === "order_ref");
    if (!orderRefField) throw new Error("Expected order_ref field");

    // Add cross-app one_to_many on parentModel pointing to childModel.order_ref
    const o2mDesired = {
      apiName: parentModel.apiName,
      label: parentModel.label,
      fields: [
        ...parentModel.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "lines_o2m",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: {
            targetModelId: childModel.id,
            inverseFieldId: orderRefField.id,
          },
        },
      ],
    };
    const o2mPlan = await planModelChange(db, parentModel.id, o2mDesired);
    await applyModelChange(db, parentModel.id, o2mDesired, o2mPlan.planHash);

    // Exporter must resolve cross-app inverseFieldApiName
    const exported = await exportAppPackage(db, appParent.id, {
      version: "1.0.0",
      includePermissions: false,
    });
    const expOrder = exported.package.models.find((m) => m.apiName === "order");
    const expLines = expOrder?.fields.find((f) => f.apiName === "lines");
    expect(expLines?.relation?.inverseFieldApiName).toBe("order_ref");

    // Gallery purge on appParent must be blocked by cross-app FK in _sys_relations even with empty depends_json
    await expect(
      uninstallGalleryApp(db, cache, "m30_gal_parent", {
        mode: "purge",
        confirmAppName: "m30_gal_parent",
      }),
    ).rejects.toThrow(/Cannot uninstall "m30_gal_parent"/);

    // 2. Scanner preserves schedules, permissions, merged inline + folder scripts, and @watchFields
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-m30-scan-"));
    try {
      const baseAppDir = path.join(tmpDir, "m30_dep_base");
      const extAppDir = path.join(tmpDir, "m30_dep_ext");
      fs.mkdirSync(path.join(baseAppDir, "scripts"), { recursive: true });
      fs.mkdirSync(path.join(extAppDir, "scripts"), { recursive: true });

      fs.writeFileSync(
        path.join(baseAppDir, "manifest.json"),
        JSON.stringify({
          apiName: "m30_dep_base",
          label: "Dep Base",
          version: "1.0.0",
          models: [
            {
              apiName: "partner",
              label: "Partner",
              scope: "company",
              fields: [
                {
                  apiName: "name",
                  label: "Name",
                  type: "text",
                  required: true,
                  unique: false,
                  config: {},
                },
              ],
            },
          ],
          scripts: [
            {
              name: "inline_lib",
              label: "Inline Lib",
              trigger: "library",
              modelApiName: null,
              watchFields: null,
              sourceTs: "export const X = 1;",
              enabled: true,
            },
          ],
          schedules: [
            {
              scriptName: "inline_lib",
              name: "nightly_job",
              label: "Nightly",
              cronExpr: "0 0 * * *",
              payload: {},
              maxAttempts: 3,
              enabled: true,
            },
          ],
          permissions: [
            {
              role: "user",
              modelApiName: "partner",
              canRead: true,
              canCreate: false,
              canUpdate: false,
              canDelete: false,
            },
          ],
        }),
      );
      fs.writeFileSync(
        path.join(baseAppDir, "scripts", "watch_partner.ts"),
        `// @trigger field_change\n// @model partner\n// @watchFields name, code\nreturn {};\n`,
      );

      fs.writeFileSync(
        path.join(extAppDir, "manifest.json"),
        JSON.stringify({
          apiName: "m30_dep_ext",
          label: "Dep Ext",
          version: "1.0.0",
          depends: ["m30_dep_base"],
          dependencies: [{ appApiName: "m30_dep_base", modelApiNames: ["partner"] }],
          models: [],
        }),
      );

      const scanRes = scanGallerySources({ appsPaths: [tmpDir] });
      const baseDiscovered = scanRes.packages.get("m30_dep_base");
      expect(baseDiscovered?.migratedPackage?.schedules).toHaveLength(1);
      expect(baseDiscovered?.migratedPackage?.permissions).toHaveLength(1);
      const scriptNames = baseDiscovered?.migratedPackage?.scripts.map((s) => s.name) ?? [];
      expect(scriptNames).toContain("inline_lib");
      expect(scriptNames).toContain("watch_partner");
      const watchScript = baseDiscovered?.migratedPackage?.scripts.find(
        (s) => s.name === "watch_partner",
      );
      expect(watchScript?.watchFields).toEqual(["name", "code"]);

      // planGalleryInstall clears model-level dependency blocker when depApp is scheduled earlier
      const galPlan = await planGalleryInstall(db, "m30_dep_ext", {}, { appsPaths: [tmpDir] });
      expect(galPlan.installOrder).toEqual(["m30_dep_base", "m30_dep_ext"]);
      expect(galPlan.blockers).toEqual([]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("D192: enforces assertPackageItemUnlocked on locked menus and setting definitions", async () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const keyId = "m30-test-key";
    const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();

    const basePkg = makeBasePackage({
      apiName: "m30_locked_app",
      version: "1.0.0",
      menus: [
        {
          key: "locked_grp",
          parentKey: null,
          kind: "folder",
          label: "Locked Group",
          labelAr: null,
          icon: null,
          modelApiName: null,
          dashboardName: null,
          targetUrl: null,
          sequence: 1,
        },
      ],
      settingDefinitions: [
        {
          modelApiName: null,
          key: "locked_flag",
          label: "Locked Flag",
          labelAr: null,
          description: null,
          fieldType: "boolean",
          options: [],
          defaultValue: true,
          groupName: "General",
          sequence: 1,
        },
      ],
    });

    const sigMeta = {
      algorithm: "ed25519" as const,
      keyId,
      publisher: "M30 Publisher",
      signedAt: "2026-01-01T00:00:00.000Z",
      locked: true,
      requiresLicense: false,
    };
    const payloadBytes = Buffer.from(
      getSmappSigningPayload({ ...basePkg, signature: sigMeta }),
      "utf8",
    );
    const sigB64 = sign(null, payloadBytes, privateKey).toString("base64");
    const signedPkg: SmappPackage = {
      ...basePkg,
      signature: {
        ...sigMeta,
        signatureBase64: sigB64,
      },
    };

    const installRes = await applyAppPackage(
      db,
      { package: signedPkg, allowDowngrade: false, confirmWarnings: true, applyPermissions: false },
      {
        actorId: ADMIN_ACTOR.id,
        runtimeCache: cache,
        trustedPublicKeys: [{ keyId, publicKeyPem: pubPem, publisher: "M30 Publisher" }],
      },
    );
    const appId = installRes.install.appId;

    const menuService = new MenuService(db);
    await expect(menuService.replaceAppMenus(appId, { nodes: [] })).rejects.toThrow(
      /vendor-managed/i,
    );

    const settingService = new AppSettingsService(db);
    const defs = await settingService.listDefinitions(appId);
    const lockedDef = defs[0];
    if (!lockedDef) throw new Error("Expected locked setting definition");

    await expect(
      settingService.updateDefinition(lockedDef.id, { label: "Hacked" }),
    ).rejects.toThrow(/vendor-managed/i);
    await expect(settingService.deleteDefinition(lockedDef.id)).rejects.toThrow(/vendor-managed/i);
  });

  it("D193: rebuild preserves user indexes on change_type, checks cast uniqueness, blocks workflow/O2M archive, and validates desired backfill", async () => {
    const meta = new MetadataService(db);
    const app = await meta.createApp({ apiName: "m30_rebuild_app", label: "Rebuild App" });
    const model = await meta.createModel(app.id, {
      apiName: "item",
      label: "Item",
      scope: "company",
      fields: [
        { apiName: "code", label: "Code", type: "text", required: false, unique: true },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          required: false,
          unique: false,
          config: { options: [{ value: "draft", label: "Draft" }] },
        },
      ],
    });
    const codeField = model.fields.find((f) => f.apiName === "code");
    const statusField = model.fields.find((f) => f.apiName === "status");
    if (!codeField || !statusField) throw new Error("Expected code and status fields");

    // Create user-defined index on `code`
    const createdIdx = await db
      .transaction()
      .execute((trx) =>
        createIndexInTrx(
          trx,
          model.id,
          { name: "ix_item_code", fieldIds: [codeField.id], isUnique: true },
          ADMIN_ACTOR.id,
        ),
      );

    // Insert two rows whose trimmed text values are distinct strings "1" and "01" but collide after ::bigint cast
    const recService = new RecordService(db, cache);
    await recService.createRecord(
      "m30_rebuild_app",
      "item",
      { code: "1", status: "draft" },
      ADMIN_ACTOR.id,
      undefined,
      companyId,
    );
    await recService.createRecord(
      "m30_rebuild_app",
      "item",
      { code: "01", status: "draft" },
      ADMIN_ACTOR.id,
      undefined,
      companyId,
    );

    // Plan change_type text -> number while current.unique is already true -> MUST be blocked by DUPLICATES_EXIST
    const dupCastDesired = {
      apiName: "item",
      label: "Item",
      fields: [
        {
          id: codeField.id,
          apiName: "code",
          label: "Code",
          type: "number" as const,
          required: false,
          unique: true,
          config: {},
        },
        {
          id: statusField.id,
          apiName: "status",
          label: "Status",
          type: "select" as const,
          required: false,
          unique: false,
          config: statusField.config,
        },
      ],
    };
    const dupPlan = await planModelChange(db, model.id, dupCastDesired);
    expect(dupPlan.highestClass).toBe("blocked");
    expect(dupPlan.steps.some((s) => s.blockedCode === "DUPLICATES_EXIST")).toBe(true);

    // Fix colliding value so cast succeeds and verify user index is rebuilt onto new column
    const tableRef = `${model.physicalSchema}.${model.physicalTable}`;
    const colName = `f_${codeField.id}`;
    await sql
      .raw(
        `UPDATE "${model.physicalSchema}"."${model.physicalTable}" SET "${colName}" = '2' WHERE "${colName}" = '01'`,
      )
      .execute(db);

    const okPlan = await planModelChange(db, model.id, dupCastDesired);
    expect(okPlan.highestClass).not.toBe("blocked");
    const applied = await applyModelChange(
      db,
      model.id,
      dupCastDesired,
      okPlan.planHash,
      "needs_confirmation",
    );
    expect(applied.model.fields.find((f) => f.id === codeField.id)?.type).toBe("number");

    const verifyReport = await verifyModel(db, model.id);
    expect(verifyReport.clean).toBe(true);
    expect(tableRef.length).toBeGreaterThan(0);

    // Confirm index row still exists and is bound to live column in pg_index
    const idxRow = await db
      .selectFrom("_sys_indexes")
      .select(["physical_name"])
      .where("id", "=", createdIdx.id)
      .executeTakeFirstOrThrow();
    const pgIdxCols = await sql<{ col_names: string[] }>`
      SELECT array_agg(a.attname::text ORDER BY u.ord) AS col_names
      FROM pg_index ix
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN LATERAL unnest(ix.indkey::int2[]) WITH ORDINALITY AS u(attnum, ord) ON true
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
      WHERE n.nspname = ${model.physicalSchema} AND i.relname = ${idxRow.physical_name}
    `.execute(db);
    expect(pgIdxCols.rows[0]?.col_names).toEqual(["company_id", colName]);

    // Validate change_required backfillValue against desired select options in same plan
    const reqDesired = {
      apiName: "item",
      label: "Item",
      fields: [
        {
          id: codeField.id,
          apiName: "code",
          label: "Code",
          type: "number" as const,
          required: false,
          unique: true,
          config: {},
        },
        {
          id: statusField.id,
          apiName: "status",
          label: "Status",
          type: "select" as const,
          required: true,
          unique: false,
          backfillValue: "archived_new",
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "archived_new", label: "Archived New" },
            ],
          },
        },
      ],
    };
    const reqPlan = await planModelChange(db, model.id, reqDesired);
    expect(reqPlan.highestClass).not.toBe("blocked");

    // Block archiving a select field referenced by an active workflow
    await db
      .insertInto("_sys_workflows")
      .values({
        id: "wf_m30_block",
        app_id: app.id,
        model_id: model.id,
        field_id: statusField.id,
        initial_state: "draft",
        locked_states: sql`'[]'::jsonb`,
        transitions: sql`'[]'::jsonb`,
        enabled: true,
        revision: 1,
        created_by: ADMIN_ACTOR.id,
        updated_by: ADMIN_ACTOR.id,
      })
      .execute();

    const archiveWfFieldDesired = {
      apiName: "item",
      label: "Item",
      fields: [
        {
          id: codeField.id,
          apiName: "code",
          label: "Code",
          type: "number" as const,
          required: false,
          unique: true,
          config: {},
        },
      ],
    };
    const archiveWfPlan = await planModelChange(db, model.id, archiveWfFieldDesired);
    expect(archiveWfPlan.highestClass).toBe("blocked");
    expect(archiveWfPlan.steps[0]?.blockedReason).toContain("FIELD_REFERENCED_BY_WORKFLOW");

    // Block archiving a many_to_one field referenced by an active one_to_many inverse_field_id
    const child = await meta.createModel(app.id, {
      apiName: "subitem",
      label: "Subitem",
      scope: "company",
      fields: [
        {
          apiName: "item_id",
          label: "Item",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: model.id, onDelete: "restrict" },
        },
      ],
    });
    const m2oField = child.fields.find((f) => f.apiName === "item_id");
    if (!m2oField) throw new Error("Expected item_id field");
    const addO2mDesired = {
      apiName: "item",
      label: "Item",
      fields: [
        {
          id: codeField.id,
          apiName: "code",
          label: "Code",
          type: "number" as const,
          required: false,
          unique: true,
          config: {},
        },
        {
          id: statusField.id,
          apiName: "status",
          label: "Status",
          type: "select" as const,
          required: false,
          unique: false,
          config: statusField.config,
        },
        {
          clientKey: "subs_o2m",
          apiName: "subs",
          label: "Subs",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: { targetModelId: child.id, inverseFieldId: m2oField.id },
        },
      ],
    };
    const addO2mPlan = await planModelChange(db, model.id, addO2mDesired);
    await applyModelChange(db, model.id, addO2mDesired, addO2mPlan.planHash);

    const archiveM2oDesired = {
      apiName: "subitem",
      label: "Subitem",
      fields: [],
    };
    const archiveM2oPlan = await planModelChange(db, child.id, archiveM2oDesired);
    expect(archiveM2oPlan.highestClass).toBe("blocked");
    expect(archiveM2oPlan.steps[0]?.blockedReason).toContain("FIELD_REFERENCED_BY_O2M");
  });

  it("D194: OrmQueryBuilder.updateWhere enforces 100-row batch cap and throws BULK_LIMIT_EXCEEDED", async () => {
    const meta = new MetadataService(db);
    const app = await meta.createApp({ apiName: "m30_bulk_app", label: "Bulk App" });
    const model = await meta.createModel(app.id, {
      apiName: "task",
      label: "Task",
      scope: "company",
      fields: [
        { apiName: "title", label: "Title", type: "text", required: true, unique: false },
        { apiName: "done", label: "Done", type: "boolean", required: false, unique: false },
      ],
    });

    // Seed 101 rows via raw SQL for speed
    const colTitle = `f_${model.fields.find((f) => f.apiName === "title")?.id ?? ""}`;
    const colDone = `f_${model.fields.find((f) => f.apiName === "done")?.id ?? ""}`;
    await sql`
      INSERT INTO ${sql.id(model.physicalSchema, model.physicalTable)} (company_id, ${sql.id(colTitle)}, ${sql.id(colDone)})
      SELECT ${companyId}::uuid, 'Task ' || g, false
      FROM generate_series(1, 101) AS g
    `.execute(db);

    const scriptService = new ScriptService(db);
    const overLimitScript = await scriptService.createScript(
      {
        appId: app.id,
        modelId: model.id,
        name: "bulk_over_limit",
        label: "Bulk Over Limit",
        trigger: "action",
        sourceTs: `return env.m30_bulk_app.task.where({ done: false }).updateWhere({ done: true }).length;`,
        enabled: true,
      },
      ADMIN_ACTOR.id,
    );

    const limitedScript = await scriptService.createScript(
      {
        appId: app.id,
        modelId: model.id,
        name: "bulk_limited",
        label: "Bulk Limited",
        trigger: "action",
        sourceTs: `return env.m30_bulk_app.task.where({ done: false }).limit(5).updateWhere({ done: true }).length;`,
        enabled: true,
      },
      ADMIN_ACTOR.id,
    );

    await db
      .insertInto("_sys_actions")
      .values([
        {
          id: "act_m30_bulk_over",
          app_id: app.id,
          model_id: model.id,
          script_id: overLimitScript.id,
          name: "bulk_over",
          label: "Bulk Over",
          placement: "list",
          form_location: "bar",
          variant: "default",
          required_permission: "update",
          allowed_roles: sql`'[]'::jsonb`,
          position: 1,
          enabled: true,
          revision: 1,
          created_by: ADMIN_ACTOR.id,
          updated_by: ADMIN_ACTOR.id,
        },
        {
          id: "act_m30_bulk_ok",
          app_id: app.id,
          model_id: model.id,
          script_id: limitedScript.id,
          name: "bulk_ok",
          label: "Bulk OK",
          placement: "list",
          form_location: "bar",
          variant: "default",
          required_permission: "update",
          allowed_roles: sql`'[]'::jsonb`,
          position: 2,
          enabled: true,
          revision: 1,
          created_by: ADMIN_ACTOR.id,
          updated_by: ADMIN_ACTOR.id,
        },
      ])
      .execute();

    const actionExec = new ActionExecutor(db, cache);
    await expect(
      actionExec.executeAction({
        appApiName: "m30_bulk_app",
        modelApiName: "task",
        recordId: null,
        actionName: "bulk_over",
        input: { confirmed: true, payload: {} },
        actor: ADMIN_ACTOR,
        companyId,
        correlationId: "m30-bulk-over",
      }),
    ).rejects.toThrow(/100/);

    const okRes = await actionExec.executeAction({
      appApiName: "m30_bulk_app",
      modelApiName: "task",
      recordId: null,
      actionName: "bulk_ok",
      input: { confirmed: true, payload: {} },
      actor: ADMIN_ACTOR,
      companyId,
      correlationId: "m30-bulk-ok",
    });
    expect(okRes.result).toBe(5);
  });

  it("D195: WizardExecutor secrets/changedField, uniform sdkVersion shims across executors, and hookless parent flushes child hook logs", async () => {
    const meta = new MetadataService(db);
    const app = await meta.createApp({ apiName: "m30_exec_app", label: "Exec App" });
    await db
      .updateTable("_sys_apps")
      .set({ sdk_version: "1.5" })
      .where("id", "=", app.id)
      .execute();

    const parent = await meta.createModel(app.id, {
      apiName: "parent",
      label: "Parent",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
    });
    const child = await meta.createModel(app.id, {
      apiName: "child",
      label: "Child",
      scope: "company",
      fields: [
        { apiName: "label", label: "Label", type: "text", required: true, unique: false },
        {
          apiName: "parent_id",
          label: "Parent",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: parent.id, onDelete: "cascade" },
        },
      ],
    });
    const parentRefField = child.fields.find((f) => f.apiName === "parent_id");
    if (!parentRefField) throw new Error("Expected parent_id");

    const addO2mDesired = {
      apiName: "parent",
      label: "Parent",
      fields: [
        ...parent.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "children_o2m",
          apiName: "children",
          label: "Children",
          type: "one_to_many" as const,
          required: false,
          unique: false,
          config: { targetModelId: child.id, inverseFieldId: parentRefField.id },
        },
      ],
    };
    const addO2mPlan = await planModelChange(db, parent.id, addO2mDesired);
    await applyModelChange(db, parent.id, addO2mDesired, addO2mPlan.planHash);

    const scriptService = new ScriptService(db);
    // Secret + legacy db.find() wizard script
    const secretsService = new AppSecretsService(db, "0123456789abcdef0123456789abcdef");
    await secretsService.upsertSecret(
      app.id,
      { name: "M30_TOKEN", value: "top-secret-xyz" },
      ADMIN_ACTOR.id,
    );

    const wizScript = await scriptService.createScript(
      {
        appId: app.id,
        modelId: null,
        name: "m30_wiz_script",
        label: "Wizard Script",
        trigger: "action",
        sourceTs: `const tok = secrets.get("M30_TOKEN");\nconst rows = db.find("m30_exec_app", "parent", {});\nreturn { hasSecret: tok === "top-secret-xyz", count: rows.data.length };`,
        enabled: true,
      },
      ADMIN_ACTOR.id,
    );
    await db
      .insertInto("_sys_wizards")
      .values({
        id: "wiz_m30_test",
        app_id: app.id,
        script_id: wizScript.id,
        name: "m30_wizard",
        title: "M30 Wizard",
        fields: sql`'[]'::jsonb`,
        allowed_roles: sql`'[]'::jsonb`,
        enabled: true,
        revision: 1,
        created_by: ADMIN_ACTOR.id,
        updated_by: ADMIN_ACTOR.id,
      })
      .execute();

    const fieldChangeScript = await scriptService.createScript(
      {
        appId: app.id,
        modelId: parent.id,
        name: "m30_fc_script",
        label: "FC Script",
        trigger: "field_change",
        watchFields: ["name"],
        sourceTs: `return { echoed: ctx.changedField, same: ctx.field === ctx.changedField };`,
        enabled: true,
      },
      ADMIN_ACTOR.id,
    );
    expect(fieldChangeScript.id).toBeTruthy();

    const wizardExec = new WizardExecutor(db, cache, undefined, undefined, secretsService);
    const wizRes = await wizardExec.submitWizard({
      appApiName: "m30_exec_app",
      wizardName: "m30_wizard",
      input: { values: {}, confirmed: true },
      actor: ADMIN_ACTOR,
      companyId,
      correlationId: "m30-wiz",
    });
    expect(wizRes.result).toEqual({ hasSecret: true, count: 0 });

    // Confirm compat notice was recorded for legacy db.find() shim in WizardExecutor
    const noticeRows = await db
      .selectFrom("_sys_compat_notices")
      .select(["code"])
      .where("app_id", "=", app.id)
      .where("script_id", "=", wizScript.id)
      .execute();
    expect(noticeRows.map((n) => n.code)).toContain("SHIM_DB_FIND");

    // Confirm ctx.changedField is exposed in runFieldChange
    const fcRes = await wizardExec.runFieldChange({
      appApiName: "m30_exec_app",
      modelApiName: "parent",
      input: { field: "name", values: { name: "Alpha" } },
      actor: ADMIN_ACTOR,
      companyId,
      correlationId: "m30-fc",
    });
    expect(fcRes.values.echoed).toBe("name");
    expect(fcRes.values.same).toBe(true);

    // Child hook log flush on hookless parent fast-path
    const childHookScript = await scriptService.createScript(
      {
        appId: app.id,
        modelId: child.id,
        name: "m30_child_hook",
        label: "Child Hook",
        trigger: "after_create",
        sourceTs: `log.info("child-hook-ran");`,
        enabled: true,
      },
      ADMIN_ACTOR.id,
    );

    const dispatcher = new ScriptDispatcher(db, cache);
    await dispatcher.createRecordWithHooks({
      appApiName: "m30_exec_app",
      modelApiName: "parent",
      body: {
        name: "Hookless Parent",
        children: { create: [{ label: "Nested Child" }] },
      },
      actor: ADMIN_ACTOR,
      companyId,
      correlationId: "m30-child-log-fastpath",
    });

    const flushedLogs = await db
      .selectFrom("_sys_script_logs")
      .select(["script_id", "correlation_id"])
      .where("script_id", "=", childHookScript.id)
      .where("correlation_id", "=", "m30-child-log-fastpath")
      .execute();
    expect(flushedLogs).toHaveLength(1);

    // Instantiate executors to confirm type signatures compile with uniform sdkVersion/platformVersion
    expect(new ActionExecutor(db, cache)).toBeDefined();
    expect(new WorkflowExecutor(db, cache)).toBeDefined();
    expect(new ChatterService(db, cache)).toBeDefined();
  });

  it("D196: typegen emits accurate db.*(app, model), sort: string, abort(code, message), and sandbox hides __hostCall", async () => {
    const dts = generateScriptTypeDefinitions([
      {
        id: "app_1",
        apiName: "sales",
        models: [
          {
            id: "mod_1",
            apiName: "order",
            scope: "company",
            fields: [{ apiName: "total", type: "decimal", required: true, config: {} }],
          },
        ],
      },
    ]);

    expect(dts).toContain("sort?: string;");
    expect(dts).toContain(
      "get(app: string, model: string, id: string): Record<string, unknown> | null;",
    );
    expect(dts).toContain(
      "query(app: string, model: string, options?: DbQueryOptions): DbQueryResult<Record<string, unknown>>;",
    );
    expect(dts).toContain(
      "declare function abort(code: string, message: string, fieldErrors?: ScriptFieldErrorInput[]): never;",
    );
    expect(dts).not.toContain(
      "declare function abort(message: string, fieldErrors?: ScriptFieldErrorInput[]): never;",
    );

    const compiled = await compileScriptSource(
      `return { hostCallType: typeof (globalThis as Record<string, unknown>).__hostCall, directType: typeof __hostCall };`,
      { trigger: "action" },
    );
    const runRes = await runSandboxedScript({ compiledJs: compiled, ctx: {} });
    expect(runRes.status).toBe("ok");
    expect(runRes.result).toEqual({ hostCallType: "undefined", directType: "undefined" });
  });
});
