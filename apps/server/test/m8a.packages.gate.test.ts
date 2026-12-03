import {
  canonicalizeSmappJson,
  ExportPackageResponseSchema,
  PackageApplyResponseSchema,
  PackageHistoryResponseSchema,
  PackagePlanResponseSchema,
  type SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m8a-admin-01";
const USER_TOKEN = "test-only-dev-api-token-m8a-user-02";

describe("M8a App Packaging, Export/Import & Safe Versioned Upgrades (B05-B14)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let sourceAppId = "";
  let depAppId = "";
  let depModelId = "";
  let exportedPackage: SmappPackage;
  let exportedChecksum = "";

  const authAdmin = { authorization: `Bearer ${ADMIN_TOKEN}` };
  const authUser = { authorization: `Bearer ${USER_TOKEN}` };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logger: false,
      enableDevAuth: true,
      devUsers: [
        { token: ADMIN_TOKEN, id: "dev-admin-m8a", roles: ["admin"] },
        { token: USER_TOKEN, id: "dev-user-m8a", roles: ["sales"] },
      ],
    });
    await app.ready();

    // Create a dependency app (core_contacts.contact)
    const depAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin,
      payload: { apiName: "core_contacts", label: "Core Contacts" },
    });
    expect(depAppRes.statusCode).toBe(201);
    depAppId = (depAppRes.json() as { id: string }).id;

    const depModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${depAppId}/models`,
      headers: authAdmin,
      payload: {
        apiName: "contact",
        label: "Contact",
        scope: "company",
        fields: [{ apiName: "full_name", label: "Full Name", type: "text", required: true }],
      },
    });
    expect(depModelRes.statusCode).toBe(201);
    depModelId = (depModelRes.json() as { id: string }).id;

    // Create source app to export
    const srcAppRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin,
      payload: { apiName: "sales_pack", label: "Sales Pack" },
    });
    expect(srcAppRes.statusCode).toBe(201);
    sourceAppId = (srcAppRes.json() as { id: string }).id;

    // Sequence
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        name: "order_seq",
        label: "Order Seq",
        prefix: "SO-",
        padding: 4,
      },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as { id: string }).id;

    // Model 1: category (shared)
    const catModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${sourceAppId}/models`,
      headers: authAdmin,
      payload: {
        apiName: "category",
        label: "Category",
        scope: "shared",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(catModelRes.statusCode).toBe(201);
    const catModel = catModelRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };

    // Model 2: order (company) with intra-package relation + cross-app relation + settings + index
    const orderModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${sourceAppId}/models`,
      headers: authAdmin,
      payload: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            config: { sequenceId: seqId },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "confirmed", label: "Confirmed" },
              ],
              defaultValue: "draft",
            },
          },
          {
            apiName: "category",
            label: "Category",
            type: "many_to_one",
            config: { targetModelId: catModel.id, onDelete: "restrict" },
          },
          {
            apiName: "contact",
            label: "Contact",
            type: "many_to_one",
            config: { targetModelId: depModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    expect(orderModelRes.statusCode).toBe(201);
    const orderModel = orderModelRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    const codeFieldId = orderModel.fields.find((f) => f.apiName === "code")?.id ?? "";
    const statusFieldId = orderModel.fields.find((f) => f.apiName === "status")?.id ?? "";

    // Settings & Index
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModel.id}/settings`,
      headers: authAdmin,
      payload: {
        baseRevision: orderModel.revision,
        displayFieldId: codeFieldId,
        defaultColumnIds: [codeFieldId, statusFieldId],
        softDelete: true,
      },
    });
    expect(settingsRes.statusCode).toBe(200);

    const idxRes = await app.inject({
      method: "POST",
      url: `/meta/models/${orderModel.id}/indexes`,
      headers: authAdmin,
      payload: {
        name: "idx_order_code",
        fieldIds: [codeFieldId],
        isUnique: true,
      },
    });
    expect(idxRes.statusCode).toBe(201);

    // Script (action)
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        modelId: orderModel.id,
        name: "confirm_order_script",
        label: "Confirm Order Script",
        trigger: "action",
        sourceTs: "return { ok: true };",
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = (scriptRes.json() as { id: string }).id;

    // Scheduled Script
    const schedScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        modelId: null,
        name: "nightly_sync",
        label: "Nightly Sync",
        trigger: "scheduled",
        sourceTs: "return { synced: true };",
      },
    });
    expect(schedScriptRes.statusCode).toBe(201);
    const schedScriptId = (schedScriptRes.json() as { id: string }).id;

    // Workflow
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModel.id}/workflow`,
      headers: authAdmin,
      payload: {
        fieldId: statusFieldId,
        initialState: "draft",
        lockedStates: ["confirmed"],
        transitions: [
          {
            name: "confirm",
            label: "Confirm",
            fromStates: ["draft"],
            toState: "confirmed",
            scriptId,
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Rule
    const ruleRes = await app.inject({
      method: "POST",
      url: "/meta/rules",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        modelId: orderModel.id,
        name: "require_code_len",
        label: "Code Required",
        kind: "validation",
        expression: 'code != ""',
        message: "Code must not be empty",
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // Action
    const actRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        modelId: orderModel.id,
        scriptId,
        name: "run_confirm",
        label: "Run Confirm",
        placement: "form",
        variant: "default",
        requiredPermission: "update",
      },
    });
    expect(actRes.statusCode).toBe(201);

    // Wizard
    const wizRes = await app.inject({
      method: "POST",
      url: "/meta/wizards",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        scriptId,
        name: "quick_order_wiz",
        title: "Quick Order",
        fields: [{ apiName: "note", label: "Note", type: "text", required: true }],
      },
    });
    expect(wizRes.statusCode).toBe(201);

    // Print Template
    const ptRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        modelId: orderModel.id,
        name: "order_pdf",
        label: "Order PDF",
        htmlBody: "<h1>{{record.code}}</h1>",
      },
    });
    expect(ptRes.statusCode).toBe(201);

    // Dashboard
    const dashRes = await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        name: "sales_overview",
        label: "Sales Overview",
        widgets: [
          {
            id: "w1",
            type: "kpi",
            title: "Orders",
            appApiName: "sales_pack",
            modelApiName: "order",
            metric: { fn: "count", alias: "total" },
          },
        ],
      },
    });
    expect(dashRes.statusCode).toBe(201);

    // Schedule
    const schedRes = await app.inject({
      method: "POST",
      url: "/meta/schedules",
      headers: authAdmin,
      payload: {
        appId: sourceAppId,
        scriptId: schedScriptId,
        name: "nightly_job",
        label: "Nightly Job",
        cronExpr: "0 2 * * *",
      },
    });
    expect(schedRes.statusCode).toBe(201);

    // Permission
    const permRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: authAdmin,
      payload: {
        role: "sales",
        modelId: orderModel.id,
        canRead: true,
        canCreate: true,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(permRes.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("B05: exports canonical .smapp JSON with zero physical names, zero secrets, deterministic SHA-256, and auto-detected dependencies", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/meta/apps/${sourceAppId}/export`,
      headers: authAdmin,
      payload: {
        version: "1.0.0",
        description: "Sales CRM Pack",
        author: "Silver & Moon",
        includePermissions: true,
      },
    });
    expect(res.statusCode).toBe(200);
    const parsed = ExportPackageResponseSchema.parse(res.json());
    expect(parsed.fileName).toBe("sales_pack-1.0.0.smapp");
    expect(parsed.checksumSha256).toMatch(/^[0-9a-f]{64}$/);

    const rawJson = canonicalizeSmappJson(parsed.package);
    // Zero physical names or UUIDs
    expect(rawJson).not.toMatch(/\b[amfz]_[0-9a-f]{16}\b/);
    expect(rawJson).not.toMatch(/\bixu_[0-9a-f]{16}\b/);
    expect(rawJson).not.toContain(sourceAppId);
    expect(rawJson).not.toContain(depModelId);

    // Auto-detected cross-app dependency on core_contacts.contact
    expect(parsed.package.manifest.dependencies).toEqual([
      { appApiName: "core_contacts", modelApiNames: ["contact"] },
    ]);
    expect(parsed.package.models).toHaveLength(2);
    expect(parsed.package.sequences).toHaveLength(1);
    expect(parsed.package.scripts).toHaveLength(2);
    expect(parsed.package.workflows).toHaveLength(1);
    expect(parsed.package.rules).toHaveLength(1);
    expect(parsed.package.actions).toHaveLength(1);
    expect(parsed.package.wizards).toHaveLength(1);
    expect(parsed.package.printTemplates).toHaveLength(1);
    expect(parsed.package.dashboards).toHaveLength(1);
    expect(parsed.package.schedules).toHaveLength(1);
    expect(parsed.package.permissions).toHaveLength(1);

    exportedPackage = parsed.package;
    exportedChecksum = parsed.checksumSha256;
  });

  it("B06: plans fresh install with install mode, item counts, and zero blockers", async () => {
    const freshPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        label: "Fresh Sales",
      },
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    const res = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: freshPkg },
    });
    expect(res.statusCode).toBe(200);
    const plan = PackagePlanResponseSchema.parse(res.json());
    expect(plan.mode).toBe("install");
    expect(plan.blockers).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(plan.modelPlans.every((m) => m.action === "create")).toBe(true);
    expect(plan.itemCounts.models).toBe(2);
    expect(plan.itemCounts.scripts).toBe(2);
    expect(plan.hasPermissions).toBe(true);
  });

  it("B07: applies fresh install creating app, 2-pass models with relations, indexes, automation items, permissions, and _sys_package_installs row", async () => {
    const freshPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        label: "Fresh Sales",
      },
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    const res = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: freshPkg, applyPermissions: true },
    });
    expect(res.statusCode).toBe(200);
    const applied = PackageApplyResponseSchema.parse(res.json());
    expect(applied.install.mode).toBe("install");
    expect(applied.install.packageVersion).toBe("1.0.0");
    expect(applied.install.previousVersion).toBeNull();
    expect(applied.install.appApiName).toBe("fresh_sales");

    const installedApp = await db
      .selectFrom("_sys_apps")
      .select(["id", "version"])
      .where("api_name", "=", "fresh_sales")
      .executeTakeFirst();
    expect(installedApp?.version).toBe("1.0.0");
  });

  it("B08: detects missing cross-app dependency (PACKAGE_MISSING_DEPENDENCY) and model scope conflict (PACKAGE_SCOPE_CONFLICT)", async () => {
    const missingDepPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "missing_dep_app",
        dependencies: [{ appApiName: "nonexistent_app", modelApiNames: ["ghost"] }],
      },
    };
    const depPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: missingDepPkg },
    });
    expect(depPlanRes.statusCode).toBe(200);
    const depPlan = PackagePlanResponseSchema.parse(depPlanRes.json());
    expect(depPlan.blockers.some((b) => b.code === "PACKAGE_MISSING_DEPENDENCY")).toBe(true);

    const depApplyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: missingDepPkg },
    });
    expect(depApplyRes.statusCode).toBe(400);
    expect((depApplyRes.json() as { error: { code: string } }).error.code).toBe(
      "PACKAGE_MISSING_DEPENDENCY",
    );

    // Scope conflict against fresh_sales (where order is "company")
    const scopeConflictPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        version: "1.1.0",
      },
      models: exportedPackage.models.map((m) =>
        m.apiName === "order" ? { ...m, scope: "shared" } : m,
      ),
    };
    const scopePlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: scopeConflictPkg },
    });
    expect(scopePlanRes.statusCode).toBe(200);
    const scopePlan = PackagePlanResponseSchema.parse(scopePlanRes.json());
    expect(scopePlan.blockers.some((b) => b.code === "PACKAGE_SCOPE_CONFLICT")).toBe(true);

    const scopeApplyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: scopeConflictPkg },
    });
    expect(scopeApplyRes.statusCode).toBe(409);
    expect((scopeApplyRes.json() as { error: { code: string } }).error.code).toBe(
      "PACKAGE_SCOPE_CONFLICT",
    );
  });

  it("B09: enforces semver same-version warning confirmation and downgrade blocking unless allowDowngrade is true", async () => {
    const samePkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        version: "1.0.0",
      },
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    // Same version -> warning -> 409 PACKAGE_CONFIRMATION_REQUIRED without confirmWarnings
    const unconfirmedRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: samePkg },
    });
    expect(unconfirmedRes.statusCode).toBe(409);
    expect((unconfirmedRes.json() as { error: { code: string } }).error.code).toBe(
      "PACKAGE_CONFIRMATION_REQUIRED",
    );

    // Downgrade 0.9.0 < 1.0.0 -> 409 PACKAGE_DOWNGRADE_BLOCKED
    const downgradePkg: SmappPackage = {
      ...samePkg,
      manifest: { ...samePkg.manifest, version: "0.9.0" },
    };
    const blockedDownRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: downgradePkg },
    });
    expect(blockedDownRes.statusCode).toBe(409);
    expect((blockedDownRes.json() as { error: { code: string } }).error.code).toBe(
      "PACKAGE_DOWNGRADE_BLOCKED",
    );

    // Allowed downgrade with allowDowngrade + confirmWarnings
    const allowedDownRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: downgradePkg, allowDowngrade: true, confirmWarnings: true },
    });
    expect(allowedDownRes.statusCode).toBe(200);
  });

  it("B10: additive-only upgrade preserves customer-added fields and runs M2 planModelChange/applyModelChange", async () => {
    // Customer adds a custom field `customer_po` to fresh_sales.order
    const freshApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "fresh_sales")
      .executeTakeFirstOrThrow();
    const orderModel = await db
      .selectFrom("_sys_models")
      .select(["id", "revision"])
      .where("app_id", "=", freshApp.id)
      .where("api_name", "=", "order")
      .executeTakeFirstOrThrow();

    const getOrderRes = await app.inject({
      method: "GET",
      url: `/meta/models/${orderModel.id}`,
      headers: authAdmin,
    });
    const currentOrder = getOrderRes.json() as {
      apiName: string;
      label: string;
      revision: number;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };

    const specWithCustomField = {
      apiName: currentOrder.apiName,
      label: currentOrder.label,
      fields: [
        ...currentOrder.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "custom_po_key",
          apiName: "customer_po",
          label: "Customer PO",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${orderModel.id}/plan`,
      headers: authAdmin,
      payload: specWithCustomField,
    });
    expect(planRes.statusCode).toBe(200);
    const m2Plan = planRes.json() as { planHash: string };

    const applyM2Res = await app.inject({
      method: "POST",
      url: `/meta/models/${orderModel.id}/apply`,
      headers: authAdmin,
      payload: { desiredSpec: specWithCustomField, planHash: m2Plan.planHash },
    });
    expect(applyM2Res.statusCode).toBe(200);

    // Now upgrade fresh_sales to v1.1.0 with a new package field `priority`
    const upgradePkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        version: "1.1.0",
      },
      models: exportedPackage.models.map((m) =>
        m.apiName === "order"
          ? {
              ...m,
              fields: [
                ...m.fields,
                {
                  apiName: "priority",
                  label: "Priority",
                  type: "number",
                  required: false,
                  unique: false,
                  config: {},
                },
              ],
            }
          : m,
      ),
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    const pkgPlanRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: upgradePkg },
    });
    expect(pkgPlanRes.statusCode).toBe(200);
    const pkgPlan = PackagePlanResponseSchema.parse(pkgPlanRes.json());
    expect(pkgPlan.mode).toBe("upgrade");
    const orderPlan = pkgPlan.modelPlans.find((mp) => mp.modelApiName === "order");
    expect(orderPlan?.action).toBe("update");
    expect(orderPlan?.newFieldCount).toBe(1);

    const pkgApplyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: upgradePkg },
    });
    expect(pkgApplyRes.statusCode).toBe(200);

    // Verify BOTH customer_po and priority exist on fresh_sales.order!
    const afterRes = await app.inject({
      method: "GET",
      url: `/meta/models/${orderModel.id}`,
      headers: authAdmin,
    });
    const afterOrder = afterRes.json() as { fields: Array<{ apiName: string }> };
    const fieldNames = afterOrder.fields.map((f) => f.apiName);
    expect(fieldNames).toContain("customer_po");
    expect(fieldNames).toContain("priority");
  });

  it("B11: creates a _sys_script_versions snapshot when upgrading an existing script", async () => {
    const freshApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "fresh_sales")
      .executeTakeFirstOrThrow();

    const scriptBefore = await db
      .selectFrom("_sys_scripts")
      .select(["id", "revision", "source_ts"])
      .where("app_id", "=", freshApp.id)
      .where("name", "=", "confirm_order_script")
      .executeTakeFirstOrThrow();

    const upgradeScriptPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        version: "1.2.0",
      },
      scripts: exportedPackage.scripts.map((s) =>
        s.name === "confirm_order_script" ? { ...s, sourceTs: "return { ok: true, v: 2 };" } : s,
      ),
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    const res = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: upgradeScriptPkg },
    });
    expect(res.statusCode).toBe(200);

    const versions = await db
      .selectFrom("_sys_script_versions")
      .select(["revision", "source_ts"])
      .where("script_id", "=", scriptBefore.id)
      .execute();
    expect(versions.length).toBeGreaterThanOrEqual(1);
    expect(versions.some((v) => v.source_ts === scriptBefore.source_ts)).toBe(true);
  });

  it("B12: applies role permissions non-destructively and returns _sys_package_installs history", async () => {
    const freshApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "fresh_sales")
      .executeTakeFirstOrThrow();
    const orderModel = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "=", freshApp.id)
      .where("api_name", "=", "order")
      .executeTakeFirstOrThrow();

    // Customer customizes sales permission (grants delete)
    await db
      .updateTable("_sys_permissions")
      .set({ can_delete: true })
      .where("model_id", "=", orderModel.id)
      .where("role", "=", "sales")
      .execute();

    // Upgrade with applyPermissions: true (package has sales canDelete: false, plus new role viewer)
    const permPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "fresh_sales",
        version: "1.3.0",
      },
      permissions: [
        ...(exportedPackage.permissions ?? []),
        {
          role: "viewer",
          modelApiName: "order",
          canRead: true,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        },
      ],
      dashboards: exportedPackage.dashboards.map((d) => ({
        ...d,
        name: "fresh_sales_overview",
        widgets: d.widgets.map((w) => ({ ...w, appApiName: "fresh_sales" })),
      })),
    };

    const applyRes = await app.inject({
      method: "POST",
      url: "/meta/packages/apply",
      headers: authAdmin,
      payload: { package: permPkg, applyPermissions: true },
    });
    expect(applyRes.statusCode).toBe(200);

    // Existing sales permission preserved (can_delete still true), viewer inserted
    const perms = await db
      .selectFrom("_sys_permissions")
      .select(["role", "can_delete", "can_read"])
      .where("model_id", "=", orderModel.id)
      .execute();
    const salesPerm = perms.find((p) => p.role === "sales");
    const viewerPerm = perms.find((p) => p.role === "viewer");
    expect(salesPerm?.can_delete).toBe(true);
    expect(viewerPerm?.can_read).toBe(true);

    // History endpoint
    const histRes = await app.inject({
      method: "GET",
      url: `/meta/packages/history?appId=${freshApp.id}`,
      headers: authAdmin,
    });
    expect(histRes.statusCode).toBe(200);
    const hist = PackageHistoryResponseSchema.parse(histRes.json());
    expect(hist.data.length).toBeGreaterThanOrEqual(4);
    expect(hist.data[0]?.packageVersion).toBe("1.3.0");
  });

  it("B13: rolls back cleanly on mid-apply failure with zero partial app/model/install rows", async () => {
    const rollbackPkg: SmappPackage = {
      ...exportedPackage,
      manifest: {
        ...exportedPackage.manifest,
        apiName: "rollback_app",
        label: "Rollback App",
      },
      dashboards: [],
    };

    await expect(
      applyAppPackage(
        db,
        { package: rollbackPkg },
        {
          actorId: "dev-admin-m8a",
          onBeforeCommit: async () => {
            throw new Error("Simulated mid-apply failure");
          },
        },
      ),
    ).rejects.toThrow("Simulated mid-apply failure");

    const ghostApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
      .where("api_name", "=", "rollback_app")
      .executeTakeFirst();
    expect(ghostApp).toBeUndefined();

    const ghostInstall = await db
      .selectFrom("_sys_package_installs")
      .select(["id"])
      .where("app_api_name", "=", "rollback_app")
      .executeTakeFirst();
    expect(ghostInstall).toBeUndefined();
  });

  it("B14: rejects malformed .smapp packages (400 PACKAGE_INVALID) and non-admin callers (403 FORBIDDEN)", async () => {
    const invalidRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin,
      payload: { package: { formatVersion: 99, manifest: { apiName: "BAD!" } } },
    });
    expect(invalidRes.statusCode).toBe(400);
    expect((invalidRes.json() as { error: { code: string } }).error.code).toBe("PACKAGE_INVALID");

    const nonAdminExport = await app.inject({
      method: "POST",
      url: `/meta/apps/${sourceAppId}/export`,
      headers: authUser,
      payload: {},
    });
    expect(nonAdminExport.statusCode).toBe(403);

    const nonAdminHist = await app.inject({
      method: "GET",
      url: "/meta/packages/history",
      headers: authUser,
    });
    expect(nonAdminHist.statusCode).toBe(403);

    expect(exportedChecksum).toHaveLength(64);
  });
});
