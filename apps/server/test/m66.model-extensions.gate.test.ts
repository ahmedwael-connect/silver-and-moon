import { type SmappPackage, SmappPackageSchema, type ModelSettings } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { getModelWithFields } from "../src/metadata/repository.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { planAppPackage } from "../src/packages/planner.js";
import { getStarterAppPackage, listStarterApps } from "../src/packages/starter-apps.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

function buildBasePackage(): SmappPackage {
  return SmappPackageSchema.parse({
    formatVersion: 2,
    manifest: {
      apiName: "ext_core",
      label: "Ext Core",
      version: "1.0.0",
      exportedAt: "2026-01-01T00:00:00.000Z",
      dependencies: [],
    },
    models: [
      {
        apiName: "partner",
        label: "Partner",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "status", label: "Status", type: "text", required: false },
          { apiName: "note", label: "Note", type: "text", required: false },
        ],
        settings: {
          displayFieldApiName: "name",
          formLayout: {
            headerFields: ["name"],
            sections: [
              {
                id: "general",
                title: "General",
                fields: ["status", "note"],
              },
            ],
          },
        },
      },
    ],
    permissions: [
      {
        role: "admin",
        modelApiName: "partner",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    ],
  });
}

function buildExtensionPackage(version = "1.0.0"): SmappPackage {
  return SmappPackageSchema.parse({
    formatVersion: 2,
    manifest: {
      apiName: "ext_sales",
      label: "Ext Sales",
      version,
      exportedAt: "2026-01-01T00:00:00.000Z",
      dependencies: [
        {
          appApiName: "ext_core",
          modelApiNames: ["partner"],
        },
      ],
    },
    models: [],
    modelExtensions: [
      {
        targetAppApiName: "ext_core",
        targetModelApiName: "partner",
        fields: [
          {
            apiName: "credit_limit",
            label: "Credit Limit",
            type: "decimal",
            required: false,
            config: {
              precision: 18,
              scale: 2,
            },
          },
          {
            apiName: "tier",
            label: "Customer Tier",
            type: "text",
            required: false,
          },
        ],
        scripts: [
          {
            name: "ext_sales_partner_before_save",
            label: "Default Partner Tier",
            trigger: "before_create",
            sourceTs: `if (!ctx.record.tier) {
              return { tier: "standard" };
            }
            return {};`,
            enabled: true,
          },
          {
            name: "ext_sales_flag_vip",
            label: "Flag VIP",
            trigger: "action",
            sourceTs: `db.update("ext_core", "partner", String(ctx.record.id), { tier: "vip" });
            return { ok: true, tier: "vip" };`,
            enabled: true,
          },
        ],
        actions: [
          {
            modelApiName: "partner",
            scriptName: "ext_sales_flag_vip",
            name: "flag_vip",
            label: "Flag VIP",
            placement: "form",
            variant: "default",
            requiredPermission: "update",
            allowedRoles: [],
            position: 10,
            enabled: true,
          },
        ],
        formLayoutPatches: [
          {
            op: "insert_after",
            target: "status",
            field: "credit_limit",
          },
          {
            op: "append_section",
            section: {
              id: "sales_ext",
              title: "Sales Info",
              fields: ["tier"],
            },
          },
          {
            op: "add_tab",
            tab: {
              id: "sales_tab",
              title: "Sales",
              fields: ["credit_limit", "tier"],
            },
          },
          {
            op: "hide_field",
            field: "note",
          },
        ],
        viewDecorations: [
          {
            label: "VIP Tier",
            condition: { field: "tier", op: "eq", value: "vip" },
            tone: "success",
            bold: true,
          },
        ],
        statButtons: [
          {
            appApiName: "ext_sales",
            modelApiName: "partner",
            filterFieldApiName: "tier",
            label: "Sales Orders",
            metric: "count",
          },
        ],
      },
    ],
  });
}

describe("M66 Track A Cross-App Model Inheritance Gate (D339–D344)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;
  let adminToken: string;
  let companyAId: string;
  let companyBId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    users = new UserService(db, 1024);
    const adminUser = await users.createUser({
      email: "m66-admin@example.com",
      displayName: "M66 Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });

    app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });

    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "m66-admin@example.com", password: "admin-password-1234" },
    });
    adminToken = (loginRes.json() as { token: string }).token;

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const companies = (companiesRes.json() as { data: Array<{ id: string }> }).data;
    companyAId = companies[0]?.id ?? "";

    const createCompanyB = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Branch B", code: "BRB" },
    });
    expect(createCompanyB.statusCode).toBe(201);
    companyBId = (createCompanyB.json() as { data: { id: string } }).data.id;

    // Grant admin membership in both companies so D343 tests record isolation (404), not membership denial (403)
    const setMembershipsRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${adminUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        companyIds: [companyAId, companyBId],
        defaultCompanyId: companyAId,
      },
    });
    expect(setMembershipsRes.statusCode).toBe(200);

    // Install base app
    await applyAppPackage(db, {
      package: buildBasePackage(),
      applyPermissions: true,
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await container.stop();
  });

  it("D340: planAppPackage previews modelExtensions diff and blocks missing dependency or incompatible field type", async () => {
    // Missing target app dependency
    const missingDepPkg = SmappPackageSchema.parse({
      formatVersion: 2,
      manifest: {
        apiName: "ext_bad_dep",
        label: "Bad Dep",
        version: "1.0.0",
        exportedAt: "2026-01-01T00:00:00.000Z",
        dependencies: [],
      },
      models: [],
      modelExtensions: [
        {
          targetAppApiName: "nonexistent_app",
          targetModelApiName: "partner",
          fields: [{ apiName: "extra", label: "Extra", type: "text" }],
        },
      ],
    });
    const missingDepPlan = await planAppPackage(db, { package: missingDepPkg });
    expect(missingDepPlan.blockers.some((b) => b.code === "PACKAGE_MISSING_DEPENDENCY")).toBe(true);

    // Incompatible field type collision on existing field `name` (text vs integer)
    const conflictPkg = SmappPackageSchema.parse({
      formatVersion: 2,
      manifest: {
        apiName: "ext_conflict",
        label: "Conflict",
        version: "1.0.0",
        exportedAt: "2026-01-01T00:00:00.000Z",
        dependencies: [{ appApiName: "ext_core", modelApiNames: ["partner"] }],
      },
      models: [],
      modelExtensions: [
        {
          targetAppApiName: "ext_core",
          targetModelApiName: "partner",
          fields: [{ apiName: "name", label: "Name", type: "number" }],
        },
      ],
    });
    const conflictPlan = await planAppPackage(db, { package: conflictPkg });
    expect(conflictPlan.blockers.some((b) => b.code === "PACKAGE_INVALID")).toBe(true);

    // Valid extension preview
    const validPlan = await planAppPackage(db, { package: buildExtensionPackage() });
    expect(validPlan.blockers).toHaveLength(0);
    expect(validPlan.modelExtensions).toHaveLength(1);
    expect(validPlan.modelExtensions?.[0]?.newFieldCount).toBe(2);
    expect(validPlan.modelExtensions?.[0]?.newFieldApiNames).toEqual(["credit_limit", "tier"]);
    expect(validPlan.modelExtensions?.[0]?.scriptCount).toBe(2);
    expect(validPlan.modelExtensions?.[0]?.actionCount).toBe(1);
    expect(validPlan.modelExtensions?.[0]?.formLayoutPatchCount).toBe(4);

    // Extending a locked target app must be blocked with APP_LOCKED
    await db
      .updateTable("_sys_apps")
      .set({ is_locked: true })
      .where("api_name", "=", "ext_core")
      .execute();
    try {
      const lockedPlan = await planAppPackage(db, { package: buildExtensionPackage() });
      expect(lockedPlan.blockers.some((b) => b.code === "APP_LOCKED")).toBe(true);
    } finally {
      await db
        .updateTable("_sys_apps")
        .set({ is_locked: false })
        .where("api_name", "=", "ext_core")
        .execute();
    }

    // Colliding with a target app's own script name must be blocked with PACKAGE_INVALID
    const coreApp = await db
      .selectFrom("_sys_apps")
      .select("id")
      .where("api_name", "=", "ext_core")
      .executeTakeFirstOrThrow();
    const partnerModel = await db
      .selectFrom("_sys_models")
      .select("id")
      .where("app_id", "=", coreApp.id)
      .where("api_name", "=", "partner")
      .executeTakeFirstOrThrow();

    await db
      .insertInto("_sys_scripts")
      .values({
        id: "core_own_script_1",
        app_id: coreApp.id,
        model_id: partnerModel.id,
        name: "ext_sales_flag_vip",
        label: "Core Own Script",
        trigger: "action",
        watch_fields: null,
        source_ts: "export default function() { return { ok: true }; }",
        compiled_js: "",
        sealed: false,
        package_managed: false,
        enabled: true,
        sdk_version: null,
        revision: 1,
        created_by: null,
        updated_by: null,
      })
      .execute();
    await db
      .insertInto("_sys_actions")
      .values({
        id: "core_own_action_1",
        app_id: coreApp.id,
        model_id: partnerModel.id,
        script_id: "core_own_script_1",
        name: "flag_vip",
        label: "Core Own Action",
        placement: "form",
        form_location: "bar",
        variant: "default",
        required_permission: "update",
        allowed_roles: [],
        visibility_expr: null,
        confirm_title: null,
        confirm_message: null,
        position: 1,
        package_managed: false,
        enabled: true,
        revision: 1,
        created_by: null,
        updated_by: null,
      })
      .execute();
    try {
      const collisionPlan = await planAppPackage(db, { package: buildExtensionPackage() });
      expect(
        collisionPlan.blockers.some(
          (b) =>
            b.code === "PACKAGE_INVALID" && b.message.includes("collides with an existing script"),
        ),
      ).toBe(true);
      expect(
        collisionPlan.blockers.some(
          (b) =>
            b.code === "PACKAGE_INVALID" && b.message.includes("collides with an existing action"),
        ),
      ).toBe(true);
    } finally {
      await db.deleteFrom("_sys_actions").where("id", "=", "core_own_action_1").execute();
      await db.deleteFrom("_sys_scripts").where("id", "=", "core_own_script_1").execute();
    }
  });

  it("D339: applyAppPackage adds real Postgres columns on target model and data CRUD reads/writes them", async () => {
    await applyAppPackage(db, { package: buildExtensionPackage("1.0.0") });

    const createRes = await app.inject({
      method: "POST",
      url: "/data/ext_core/partner",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
      payload: {
        name: "Acme Corp",
        status: "active",
        credit_limit: "15000.50",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (
      createRes.json() as {
        data: {
          id: string;
          credit_limit: string;
          tier: string;
        };
      }
    ).data;
    expect(created.credit_limit).toBe("15000.50");
    // D341: before_create extension hook defaulted tier -> "standard"
    expect(created.tier).toBe("standard");

    const getRes = await app.inject({
      method: "GET",
      url: `/data/ext_core/partner/${created.id}`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
    });
    expect(getRes.statusCode).toBe(200);
    const fetched = (getRes.json() as { data: { credit_limit: string; tier: string } }).data;
    expect(fetched.credit_limit).toBe("15000.50");
    expect(fetched.tier).toBe("standard");
  });

  it("D341: extension hook and action execute on target model lifecycle", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/ext_core/partner",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
      payload: { name: "Beta LLC", status: "active" },
    });
    expect(createRes.statusCode).toBe(201);
    const rec = (createRes.json() as { data: { id: string; tier: string } }).data;
    expect(rec.tier).toBe("standard");

    const actionRes = await app.inject({
      method: "POST",
      url: `/data/ext_core/partner/${rec.id}/actions/flag_vip`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
      payload: {},
    });
    expect(actionRes.statusCode).toBe(200);

    const verifyRes = await app.inject({
      method: "GET",
      url: `/data/ext_core/partner/${rec.id}`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
    });
    expect(verifyRes.statusCode).toBe(200);
    const updatedRec = (verifyRes.json() as { data: { tier: string } }).data;
    expect(updatedRec.tier).toBe("vip");
  });

  it("D342: formLayoutPatches, viewDecorations, and statButtons apply idempotently on re-apply", async () => {
    // Re-apply extension package with confirmWarnings: true
    await applyAppPackage(db, {
      package: buildExtensionPackage("1.0.0"),
      confirmWarnings: true,
    });

    const coreApp = await db
      .selectFrom("_sys_apps")
      .select("id")
      .where("api_name", "=", "ext_core")
      .executeTakeFirstOrThrow();
    const partnerModel = await db
      .selectFrom("_sys_models")
      .select("id")
      .where("app_id", "=", coreApp.id)
      .where("api_name", "=", "partner")
      .executeTakeFirstOrThrow();

    const model = await getModelWithFields(db, partnerModel.id);
    expect(model).not.toBeNull();
    const settings = (model?.settings ?? {}) as ModelSettings;
    const fieldIdByApi = new Map((model?.fields ?? []).map((f) => [f.apiName, f.id]));

    const creditId = fieldIdByApi.get("credit_limit") ?? "";
    const statusId = fieldIdByApi.get("status") ?? "";
    const noteId = fieldIdByApi.get("note") ?? "";

    // insert_after placed credit_limit right after status exactly once
    const generalSection = settings.formLayout?.sections?.find((s) => s.id === "general");
    expect(generalSection?.fieldIds).toEqual([statusId, creditId]);
    // hide_field removed note
    expect(generalSection?.fieldIds).not.toContain(noteId);

    // append_section added sales_ext once
    const extSections = settings.formLayout?.sections?.filter((s) => s.id === "sales_ext") ?? [];
    expect(extSections).toHaveLength(1);

    // add_tab added sales_tab once
    const extTabs = settings.formLayout?.tabs?.filter((t) => t.id === "sales_tab") ?? [];
    expect(extTabs).toHaveLength(1);

    // viewDecorations deduped
    expect(settings.viewConfig?.rowDecorations).toHaveLength(1);

    // statButtons deduped
    expect(settings.statButtons).toHaveLength(1);

    // Unchanged extension script & action revisions must not bump on re-apply
    const extScript = await db
      .selectFrom("_sys_scripts")
      .select(["revision"])
      .where("app_id", "=", coreApp.id)
      .where("name", "=", "ext_sales_flag_vip")
      .executeTakeFirstOrThrow();
    expect(extScript.revision).toBe(1);

    const extAction = await db
      .selectFrom("_sys_actions")
      .select(["revision"])
      .where("model_id", "=", partnerModel.id)
      .where("name", "=", "flag_vip")
      .executeTakeFirstOrThrow();
    expect(extAction.revision).toBe(1);
  });

  it("D343: multi-company isolation is preserved on extended columns of a company-scoped target model", async () => {
    const createA = await app.inject({
      method: "POST",
      url: "/data/ext_core/partner",
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyAId,
      },
      payload: { name: "Company A Partner", credit_limit: "5000.00" },
    });
    expect(createA.statusCode).toBe(201);
    const recAId = (createA.json() as { data: { id: string } }).data.id;

    // Reading Company A's record under Company B context must return 404
    const readFromB = await app.inject({
      method: "GET",
      url: `/data/ext_core/partner/${recAId}`,
      headers: {
        authorization: `Bearer ${adminToken}`,
        "x-company-id": companyBId,
      },
    });
    expect(readFromB.statusCode).toBe(404);
  });

  it("D344: all 6 bundled starter apps install cleanly in topological order via applyAppPackage", async () => {
    const starters = await listStarterApps(db);
    expect(starters.length).toBe(6);
    for (const summary of starters) {
      const pkg = getStarterAppPackage(summary.apiName);
      const res = await applyAppPackage(db, { package: pkg });
      expect(res.install.appApiName).toBe(summary.apiName);
    }
  });
});
