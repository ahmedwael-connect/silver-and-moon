import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  type AuthUser,
  type CreateSavedViewInput,
  type SmappPackage,
  SmappPackageSchema,
} from "@erp/shared";
import { sql } from "kysely";
import { hashPassword } from "../../apps/server/src/auth/password.js";
import { loadConfig } from "../../apps/server/src/config.js";
import { createDb, type DbClient } from "../../apps/server/src/db/client.js";
import { runMigrations } from "../../apps/server/src/db/migrate.js";
import { QueryService } from "../../apps/server/src/data/query.js";
import { ModelRuntimeCache } from "../../apps/server/src/data/runtime.js";
import { SavedViewsService } from "../../apps/server/src/data/views.js";
import { applyAppPackage } from "../../apps/server/src/packages/applier.js";
import { ScriptDispatcher } from "../../apps/server/src/scripting/dispatcher.js";
import { WorkflowExecutor } from "../../apps/server/src/workflows/executor.js";

const SHOWCASE_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SHOWCASE_DIR, "../..");

export const SHOWCASE_APP_NAMES = [
  "electro_catalog",
  "electro_inventory",
  "electro_sales",
  "electro_service",
] as const;

export const SHOWCASE_PACKAGE_FILES = [
  "electro_catalog-1.0.0.smapp",
  "electro_inventory-1.0.0.smapp",
  "electro_sales-1.0.0.smapp",
  "electro_service-1.0.0.smapp",
] as const;

export const SHOWCASE_COMPANIES = [
  { code: "RETAIL", name: "NovaTech Retail (Cairo Flagship)" },
  { code: "ONLINE", name: "NovaTech Online (Alexandria Fulfillment)" },
] as const;

export const SHOWCASE_PASSWORD = "NovaTech!2026";

export const SHOWCASE_USERS = [
  { email: "ceo@novatech.demo", name: "Tarek Mansour", roles: ["admin"] },
  { email: "manager@novatech.demo", name: "Nadia Hassan", roles: ["sales_manager"] },
  { email: "sales@novatech.demo", name: "Omar Adel", roles: ["sales_rep"] },
  { email: "warehouse@novatech.demo", name: "Karim Fathy", roles: ["warehouse_clerk"] },
  { email: "tech@novatech.demo", name: "Lina Samir", roles: ["service_tech"] },
] as const;

export interface SeedElectronicsOptions {
  db: DbClient;
  reset?: boolean;
}

export interface SeedElectronicsResult {
  companies: Record<string, string>;
  users: Record<string, { id: string; email: string; roles: string[] }>;
  appsInstalled: string[];
  recordsSeeded: number;
  savedViewsSeeded: number;
}

function loadSmappPackage(filename: string): SmappPackage {
  const fullPath = resolve(SHOWCASE_DIR, filename);
  const raw = JSON.parse(readFileSync(fullPath, "utf8")) as unknown;
  return SmappPackageSchema.parse(raw);
}

async function resetShowcaseData(db: DbClient): Promise<void> {
  const appRows = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name"])
    .where("api_name", "in", [...SHOWCASE_APP_NAMES])
    .execute();

  for (const appRow of appRows) {
    const schemaName = `a_${appRow.id.replace(/-/g, "").slice(0, 16)}`;
    await sql.raw(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`).execute(db);
  }

  if (appRows.length > 0) {
    const appIds = appRows.map((a) => a.id);
    const modelRows = await db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("app_id", "in", appIds)
      .execute();
    const modelIds = modelRows.map((m) => m.id);
    if (modelIds.length > 0) {
      const fieldRows = await db
        .selectFrom("_sys_fields")
        .select(["id"])
        .where("model_id", "in", modelIds)
        .execute();
      const fieldIds = fieldRows.map((f) => f.id);
      if (fieldIds.length > 0) {
        await db.deleteFrom("_sys_relations").where("field_id", "in", fieldIds).execute();
      }
      await db.deleteFrom("_sys_relations").where("target_model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_saved_views").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_record_history").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_record_archives").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_attachments").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_print_templates").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_workflows").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_actions").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_rules").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_permissions").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_indexes").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_archives").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_change_log").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_change_log").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_wizards").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_scheduled_jobs").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_sequences").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_dashboards").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_scripts").where("app_id", "in", appIds).execute();
      await db.deleteFrom("_sys_fields").where("model_id", "in", modelIds).execute();
      await db.deleteFrom("_sys_models").where("id", "in", modelIds).execute();
    }
    await db
      .deleteFrom("_sys_package_installs")
      .where("app_api_name", "in", [...SHOWCASE_APP_NAMES])
      .execute();
    await db.deleteFrom("_sys_apps").where("id", "in", appIds).execute();
  }

  const emails = SHOWCASE_USERS.map((u) => u.email.toLowerCase());
  await db.deleteFrom("_sys_users").where("email", "in", emails).execute();

  const codes = SHOWCASE_COMPANIES.map((c) => c.code);
  await db.deleteFrom("_sys_companies").where("code", "in", codes).execute();
}

async function ensureCompanies(db: DbClient): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const comp of SHOWCASE_COMPANIES) {
    const existing = await db
      .selectFrom("_sys_companies")
      .select(["id", "code"])
      .where("code", "=", comp.code)
      .executeTakeFirst();
    if (existing) {
      result[comp.code] = existing.id;
    } else {
      const inserted = await db
        .insertInto("_sys_companies")
        .values({
          code: comp.code,
          name: comp.name,
          is_active: true,
        })
        .returning(["id", "code"])
        .executeTakeFirstOrThrow();
      result[comp.code] = inserted.id;
    }
  }
  return result;
}

async function ensureUsers(
  db: DbClient,
  companyIds: string[],
): Promise<Record<string, { id: string; email: string; roles: string[] }>> {
  const passwordHash = await hashPassword(SHOWCASE_PASSWORD);
  const result: Record<string, { id: string; email: string; roles: string[] }> = {};

  for (const u of SHOWCASE_USERS) {
    const email = u.email.toLowerCase();
    let userRow = await db
      .selectFrom("_sys_users")
      .select(["id", "email"])
      .where("email", "=", email)
      .executeTakeFirst();

    if (!userRow) {
      userRow = await db
        .insertInto("_sys_users")
        .values({
          email,
          display_name: u.name,
          password_hash: passwordHash,
          is_active: true,
        })
        .returning(["id", "email"])
        .executeTakeFirstOrThrow();
    }

    for (const role of u.roles) {
      await db
        .insertInto("_sys_user_roles")
        .values({ user_id: userRow.id, role })
        .onConflict((oc) => oc.columns(["user_id", "role"]).doNothing())
        .execute();
    }

    for (const companyId of companyIds) {
      await db
        .insertInto("_sys_user_companies")
        .values({ user_id: userRow.id, company_id: companyId })
        .onConflict((oc) => oc.columns(["user_id", "company_id"]).doNothing())
        .execute();
    }

    result[email] = {
      id: userRow.id,
      email: userRow.email,
      roles: [...u.roles],
    };
  }

  return result;
}

async function ensureSavedView(
  views: SavedViewsService,
  db: DbClient,
  cache: ModelRuntimeCache,
  params: {
    appApiName: string;
    modelApiName: string;
    actor: AuthUser;
    companyId: string;
    input: CreateSavedViewInput;
  },
): Promise<boolean> {
  const runtime = await cache.resolveByApiName(db, params.appApiName, params.modelApiName);
  if (!runtime) {
    throw new Error(`Model "${params.appApiName}.${params.modelApiName}" not found`);
  }
  const existing = await db
    .selectFrom("_sys_saved_views")
    .select(["id"])
    .where("model_id", "=", runtime.modelId)
    .where("company_id", "=", params.companyId)
    .where("name", "=", params.input.name)
    .executeTakeFirst();
  if (existing) {
    return false;
  }
  await views.createView({
    runtime,
    actor: params.actor,
    companyId: params.companyId,
    input: params.input,
  });
  return true;
}

export async function seedElectronicsShowcase(
  options: SeedElectronicsOptions,
): Promise<SeedElectronicsResult> {
  const { db, reset = false } = options;

  if (reset) {
    await resetShowcaseData(db);
  }

  const companies = await ensureCompanies(db);
  const companyIds = Object.values(companies);
  const users = await ensureUsers(db, companyIds);

  const adminInfo = users["ceo@novatech.demo"];
  if (!adminInfo) {
    throw new Error("Admin showcase user ceo@novatech.demo was not created");
  }
  const adminActor: AuthUser = {
    id: adminInfo.id,
    email: adminInfo.email,
    displayName: "Tarek Mansour",
    roles: adminInfo.roles,
  };

  const appsInstalled: string[] = [];
  for (const file of SHOWCASE_PACKAGE_FILES) {
    const pkg = loadSmappPackage(file);
    const existingApp = await db
      .selectFrom("_sys_apps")
      .select(["id", "version"])
      .where("api_name", "=", pkg.manifest.apiName)
      .executeTakeFirst();
    if (!existingApp) {
      await applyAppPackage(
        db,
        {
          package: pkg,
          allowDowngrade: false,
          confirmWarnings: true,
          applyPermissions: true,
        },
        { actorId: adminActor.id },
      );
      appsInstalled.push(pkg.manifest.apiName);
    }
  }

  const cache = new ModelRuntimeCache();
  const dispatcher = new ScriptDispatcher(db, cache);
  const queries = new QueryService(db, cache);
  const workflowExecutor = new WorkflowExecutor(db, cache);
  const savedViews = new SavedViewsService(db);

  let recordsSeeded = 0;
  let savedViewsSeeded = 0;

  const createIfMissing = async (
    appApiName: string,
    modelApiName: string,
    companyId: string | null,
    uniqueField: string,
    uniqueValue: string,
    body: Record<string, unknown>,
  ): Promise<string> => {
    const existing = await queries.listRecords(
      appApiName,
      modelApiName,
      {
        filter: JSON.stringify({ op: "eq", field: uniqueField, value: uniqueValue }),
        limit: 1,
      },
      undefined,
      undefined,
      companyId,
    );
    const first = existing.data[0];
    if (first && typeof first.id === "string") {
      return first.id;
    }
    const created = await dispatcher.createRecordWithHooks({
      appApiName,
      modelApiName,
      body,
      actor: adminActor,
      companyId,
      correlationId: null,
    });
    recordsSeeded += 1;
    return created.id;
  };

  // Shared Brands & Tags
  const appleId = await createIfMissing("electro_catalog", "brand", null, "name", "Apple", {
    name: "Apple",
    website: "https://www.apple.com",
    rating: 5,
    brand_color: "#111827",
    is_active: true,
  });
  const asusId = await createIfMissing("electro_catalog", "brand", null, "name", "ASUS ROG", {
    name: "ASUS ROG",
    website: "https://rog.asus.com",
    rating: 5,
    brand_color: "#dc2626",
    is_active: true,
  });
  const sonyId = await createIfMissing("electro_catalog", "brand", null, "name", "Sony", {
    name: "Sony",
    website: "https://www.sony.com",
    rating: 4,
    brand_color: "#2563eb",
    is_active: true,
  });
  const nvidiaId = await createIfMissing("electro_catalog", "brand", null, "name", "NVIDIA", {
    name: "NVIDIA",
    website: "https://www.nvidia.com",
    rating: 5,
    brand_color: "#16a34a",
    is_active: true,
  });

  const flagshipTagId = await createIfMissing("electro_catalog", "tag", null, "name", "Flagship", {
    name: "Flagship",
    color: "#0284c7",
  });
  const gamingTagId = await createIfMissing("electro_catalog", "tag", null, "name", "Gaming", {
    name: "Gaming",
    color: "#dc2626",
  });
  const bestsellerTagId = await createIfMissing(
    "electro_catalog",
    "tag",
    null,
    "name",
    "Bestseller",
    {
      name: "Bestseller",
      color: "#16a34a",
    },
  );

  // Company-specific data for RETAIL and ONLINE
  for (const comp of SHOWCASE_COMPANIES) {
    const companyId = companies[comp.code];
    if (!companyId) continue;

    const existingProducts = await queries.listRecords(
      "electro_catalog",
      "product",
      { limit: 1 },
      undefined,
      undefined,
      companyId,
    );
    if (existingProducts.data.length === 0) {
      const iphoneId = await createIfMissing(
        "electro_catalog",
        "product",
        companyId,
        "sku",
        `SKU-${comp.code}-001`,
        {
          sku: `SKU-${comp.code}-001`,
          name: "iPhone 16 Pro Max 256GB",
          brand_id: appleId,
          tag_ids: [flagshipTagId, bestsellerTagId],
          category: "smartphones",
          cost_usd: "980.00",
          price_usd: "1199.00",
          stock_qty: comp.code === "RETAIL" ? 28 : 64,
          specs: "6.9-inch Super Retina XDR, A18 Pro chip, 256GB Titanium.",
          is_featured: true,
        },
      );

      const laptopId = await createIfMissing(
        "electro_catalog",
        "product",
        companyId,
        "sku",
        `SKU-${comp.code}-002`,
        {
          sku: `SKU-${comp.code}-002`,
          name: "ROG Zephyrus G16 OLED",
          brand_id: asusId,
          tag_ids: [flagshipTagId, gamingTagId],
          category: "laptops",
          cost_usd: "1750.00",
          price_usd: "2299.00",
          stock_qty: comp.code === "RETAIL" ? 12 : 22,
          specs: "Intel Core Ultra 9, RTX 4080, 32GB RAM, 1TB NVMe, 240Hz OLED.",
          is_featured: true,
        },
      );

      const gpuId = await createIfMissing(
        "electro_catalog",
        "product",
        companyId,
        "sku",
        `SKU-${comp.code}-003`,
        {
          sku: `SKU-${comp.code}-003`,
          name: "GeForce RTX 5090 Founders",
          brand_id: nvidiaId,
          tag_ids: [flagshipTagId, gamingTagId],
          category: "gpus",
          cost_usd: "1650.00",
          price_usd: "1999.00",
          stock_qty: comp.code === "RETAIL" ? 6 : 15,
          specs: "32GB GDDR7, PCIe 5.0, Dual-slot Founders Edition.",
          is_featured: true,
        },
      );

      const ps5Id = await createIfMissing(
        "electro_catalog",
        "product",
        companyId,
        "sku",
        `SKU-${comp.code}-004`,
        {
          sku: `SKU-${comp.code}-004`,
          name: "PlayStation 5 Pro 2TB",
          brand_id: sonyId,
          tag_ids: [gamingTagId, bestsellerTagId],
          category: "consoles",
          cost_usd: "580.00",
          price_usd: "699.00",
          stock_qty: comp.code === "RETAIL" ? 18 : 40,
          specs: "2TB SSD, PlayStation Spectral Super Resolution, Wi-Fi 7.",
          is_featured: false,
        },
      );

      // Warehouse & Stock Moves
      const whId = await createIfMissing(
        "electro_inventory",
        "warehouse",
        companyId,
        "code",
        `WH-${comp.code}-01`,
        {
          code: `WH-${comp.code}-01`,
          name:
            comp.code === "RETAIL" ? "Cairo Flagship Showroom Vault" : "Alexandria Fulfillment Hub",
          location: comp.code === "RETAIL" ? "New Cairo, 5th Settlement" : "Alexandria Free Zone",
        },
      );

      await createIfMissing(
        "electro_inventory",
        "stock_move",
        companyId,
        "move_number",
        `STK-${comp.code}-001`,
        {
          move_number: `STK-${comp.code}-001`,
          product_id: iphoneId,
          warehouse_id: whId,
          move_type: "in",
          qty: 10,
          status: "draft",
          notes: "Incoming Apple authorized distributor batch",
        },
      );

      // Customers
      const vipCustId = await createIfMissing(
        "electro_sales",
        "customer",
        companyId,
        "name",
        comp.code === "RETAIL" ? "Nile Tech Ventures" : "Delta Digital Hub",
        {
          name: comp.code === "RETAIL" ? "Nile Tech Ventures" : "Delta Digital Hub",
          email: comp.code === "RETAIL" ? "procurement@niletech.eg" : "orders@deltadigital.eg",
          phone: comp.code === "RETAIL" ? "+20-100-555-0101" : "+20-100-555-0202",
          tier: "vip",
          credit_limit: "25000.00",
        },
      );

      const stdCustId = await createIfMissing(
        "electro_sales",
        "customer",
        companyId,
        "name",
        comp.code === "RETAIL" ? "Youssef Ibrahim" : "Mona El-Sayed",
        {
          name: comp.code === "RETAIL" ? "Youssef Ibrahim" : "Mona El-Sayed",
          email: comp.code === "RETAIL" ? "youssef.i@example.com" : "mona.s@example.com",
          phone: comp.code === "RETAIL" ? "+20-111-222-3344" : "+20-122-333-4455",
          tier: "standard",
          credit_limit: "5000.00",
        },
      );

      // Sales Orders across statuses
      // 1) Draft order
      await dispatcher.createRecordWithHooks({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        body: {
          customer_id: stdCustId,
          order_date: "2026-12-01",
          status: "draft",
          payment_status: "unpaid",
          discount_pct: "0.00",
          subtotal_usd: "699.00",
          tax_usd: "69.90",
          total_usd: "768.90",
          lines: {
            create: [
              {
                product_id: ps5Id,
                qty: 1,
                unit_price: "699.00",
              },
            ],
          },
        },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
      recordsSeeded += 1;

      // 2) Pending approval order
      const pendingRes = await dispatcher.createRecordWithHooks({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        body: {
          customer_id: vipCustId,
          order_date: "2026-12-02",
          status: "draft",
          payment_status: "unpaid",
          discount_pct: "5.00",
          subtotal_usd: "2184.05",
          tax_usd: "218.41",
          total_usd: "2402.46",
          approval_note: "VIP 5% corporate discount requested.",
          lines: {
            create: [
              {
                product_id: laptopId,
                qty: 1,
                unit_price: "2299.00",
              },
            ],
          },
        },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
      recordsSeeded += 1;
      await workflowExecutor.executeTransition({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        recordId: pendingRes.id,
        transitionName: "submit_for_approval",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });

      // 3) Approved & Invoiced order
      const invoicedRes = await dispatcher.createRecordWithHooks({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        body: {
          customer_id: vipCustId,
          order_date: "2026-12-03",
          status: "draft",
          payment_status: "paid",
          discount_pct: "0.00",
          subtotal_usd: "1999.00",
          tax_usd: "199.90",
          total_usd: "2198.90",
          paid_usd: "2198.90",
          approval_note: "Prepaid wire transfer confirmed.",
          lines: {
            create: [
              {
                product_id: gpuId,
                qty: 1,
                unit_price: "1999.00",
              },
            ],
          },
        },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
      recordsSeeded += 1;
      await workflowExecutor.executeTransition({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        recordId: invoicedRes.id,
        transitionName: "submit_for_approval",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
      await workflowExecutor.executeTransition({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        recordId: invoicedRes.id,
        transitionName: "approve_order",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
      await workflowExecutor.executeTransition({
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        recordId: invoicedRes.id,
        transitionName: "issue_invoice",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });

      // Repair tickets
      await createIfMissing(
        "electro_service",
        "repair_ticket",
        companyId,
        "serial_number",
        `SN-${comp.code}-9001`,
        {
          customer_id: vipCustId,
          customer_name: comp.code === "RETAIL" ? "Nile Tech Ventures" : "Delta Digital Hub",
          customer_phone: comp.code === "RETAIL" ? "+20-100-555-0101" : "+20-100-555-0202",
          product_id: laptopId,
          serial_number: `SN-${comp.code}-9001`,
          issue: "Thermal throttling under sustained GPU load; fan bearing inspection needed.",
          priority: "urgent",
          progress_pct: 35,
          status: "intake",
        },
      );

      await createIfMissing(
        "electro_service",
        "repair_ticket",
        companyId,
        "serial_number",
        `SN-${comp.code}-9002`,
        {
          customer_id: stdCustId,
          customer_name: comp.code === "RETAIL" ? "Youssef Ibrahim" : "Mona El-Sayed",
          customer_phone: comp.code === "RETAIL" ? "+20-111-222-3344" : "+20-122-333-4455",
          product_id: iphoneId,
          serial_number: `SN-${comp.code}-9002`,
          issue: "USB-C port intermittent charging under warranty.",
          priority: "high",
          progress_pct: 60,
          status: "intake",
        },
      );
    }

    // M15 Saved Views
    const salesRepInfo = users["sales@novatech.demo"];
    const salesRepActor: AuthUser = salesRepInfo
      ? {
          id: salesRepInfo.id,
          email: salesRepInfo.email,
          displayName: "Omar Adel",
          roles: salesRepInfo.roles,
        }
      : adminActor;

    if (
      await ensureSavedView(savedViews, db, cache, {
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        actor: adminActor,
        companyId,
        input: {
          name: "Pending Approvals",
          scope: "role",
          targetRole: "sales_manager",
          isDefault: true,
          config: {
            filter: {
              match: "all",
              conditions: [{ field: "status", op: "eq", value: "pending_approval" }],
            },
            sort: [{ field: "order_date", direction: "desc" }],
          },
        },
      })
    ) {
      savedViewsSeeded += 1;
    }

    if (
      await ensureSavedView(savedViews, db, cache, {
        appApiName: "electro_sales",
        modelApiName: "sales_order",
        actor: salesRepActor,
        companyId,
        input: {
          name: "My Draft Orders",
          scope: "personal",
          isDefault: true,
          config: {
            filter: {
              match: "all",
              conditions: [{ field: "status", op: "eq", value: "draft" }],
            },
            sort: [{ field: "order_date", direction: "desc" }],
          },
        },
      })
    ) {
      savedViewsSeeded += 1;
    }

    if (
      await ensureSavedView(savedViews, db, cache, {
        appApiName: "electro_service",
        modelApiName: "repair_ticket",
        actor: adminActor,
        companyId,
        input: {
          name: "High Priority Repairs",
          scope: "role",
          targetRole: "service_tech",
          isDefault: true,
          config: {
            filter: {
              match: "all",
              conditions: [{ field: "priority", op: "in", value: ["high", "urgent"] }],
            },
            sort: [{ field: "promised_date", direction: "asc" }],
          },
        },
      })
    ) {
      savedViewsSeeded += 1;
    }
  }

  return {
    companies,
    users,
    appsInstalled,
    recordsSeeded,
    savedViewsSeeded,
  };
}

function loadLocalEnv(): void {
  if (process.env.NODE_ENV === "test" || process.env.NODE_ENV === "production") {
    return;
  }
  const envPath = resolve(REPO_ROOT, ".env");
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }
}

async function runCli(): Promise<void> {
  loadLocalEnv();
  const reset = process.argv.includes("--reset");
  const config = loadConfig();
  const db = createDb(config.DATABASE_URL);
  try {
    await runMigrations(db);
    const result = await seedElectronicsShowcase({ db, reset });
    console.log(
      JSON.stringify(
        {
          status: "ok",
          reset,
          companies: Object.keys(result.companies),
          users: Object.keys(result.users),
          appsInstalled: result.appsInstalled,
          recordsSeeded: result.recordsSeeded,
          savedViewsSeeded: result.savedViewsSeeded,
        },
        null,
        2,
      ),
    );
  } finally {
    await db.destroy();
  }
}

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectEntry) {
  runCli().catch((err: unknown) => {
    console.error("Electronics showcase seed failed:", err);
    process.exit(1);
  });
}
