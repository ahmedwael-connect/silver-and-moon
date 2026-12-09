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

export const ODOO_SALES_PACKAGE_FILES = [
  "odoo_contacts-1.0.0.smapp",
  "odoo_sales-1.0.0.smapp",
] as const;

export const ODOO_SALES_COMPANY = {
  code: "AURORA",
  name: "Aurora Tech Solutions",
} as const;

export const ODOO_SALES_PASSWORD = "Aurora!2026";

export const ODOO_SALES_USERS = [
  { email: "admin@aurora.demo", name: "Layla Mansour", roles: ["admin"] },
  { email: "manager@aurora.demo", name: "Karim El-Sayed", roles: ["sales_manager"] },
  { email: "sales@aurora.demo", name: "Omar Nabil", roles: ["salesperson"] },
  { email: "contacts@aurora.demo", name: "Nourhan Tarek", roles: ["contacts_coordinator"] },
] as const;

export interface SeedOdooSalesOptions {
  db: DbClient;
  reset?: boolean;
}

export interface SeedOdooSalesResult {
  companyId: string;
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

function assertSafeIdentifier(ident: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(ident)) {
    throw new Error(`Unsafe SQL identifier: "${ident}"`);
  }
  return ident;
}

/**
 * Cleanly wipes all dynamic app schemas and `_sys_*` tables (preserving migration history),
 * then re-runs `runMigrations(db)` to leave a spotless single-company starting state.
 */
async function resetDatabaseClean(db: DbClient): Promise<void> {
  const schemaRows = await sql<{ nspname: string }>`
    SELECT nspname
    FROM pg_namespace
    WHERE nspname NOT LIKE 'pg_%'
      AND nspname NOT IN ('public', 'information_schema')
  `.execute(db);

  for (const row of schemaRows.rows) {
    const safeSchema = assertSafeIdentifier(row.nspname);
    await sql.raw(`DROP SCHEMA IF EXISTS "${safeSchema}" CASCADE`).execute(db);
  }

  const sysTablesRes = await sql<{ tablename: string }>`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename LIKE '_sys_%'
      AND tablename <> '_sys_migrations'
    ORDER BY tablename ASC
  `.execute(db);

  if (sysTablesRes.rows.length > 0) {
    const quoted = sysTablesRes.rows
      .map((r) => `"public"."${assertSafeIdentifier(r.tablename)}"`)
      .join(", ");
    await sql.raw(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`).execute(db);
  }

  await runMigrations(db);
}

async function ensureCompany(db: DbClient): Promise<string> {
  const existing = await db
    .selectFrom("_sys_companies")
    .select(["id"])
    .where("code", "=", ODOO_SALES_COMPANY.code)
    .executeTakeFirst();

  if (existing) {
    return existing.id;
  }

  const inserted = await db
    .insertInto("_sys_companies")
    .values({
      code: ODOO_SALES_COMPANY.code,
      name: ODOO_SALES_COMPANY.name,
      is_active: true,
    })
    .returning(["id"])
    .executeTakeFirstOrThrow();

  return inserted.id;
}

async function ensureUsers(
  db: DbClient,
  companyId: string,
): Promise<Record<string, { id: string; email: string; roles: string[] }>> {
  const passwordHash = await hashPassword(ODOO_SALES_PASSWORD);
  const result: Record<string, { id: string; email: string; roles: string[] }> = {};

  for (const u of ODOO_SALES_USERS) {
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

    await db
      .insertInto("_sys_user_companies")
      .values({ user_id: userRow.id, company_id: companyId })
      .onConflict((oc) => oc.columns(["user_id", "company_id"]).doNothing())
      .execute();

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

export async function seedOdooSalesShowcase(
  options: SeedOdooSalesOptions,
): Promise<SeedOdooSalesResult> {
  const { db, reset = false } = options;

  if (reset) {
    await resetDatabaseClean(db);
  } else {
    await runMigrations(db);
  }

  const companyId = await ensureCompany(db);
  const users = await ensureUsers(db, companyId);

  const adminInfo = users["admin@aurora.demo"];
  if (!adminInfo) {
    throw new Error("Admin showcase user admin@aurora.demo was not created");
  }
  const adminActor: AuthUser = {
    id: adminInfo.id,
    email: adminInfo.email,
    displayName: "Layla Mansour",
    roles: adminInfo.roles,
  };

  const appsInstalled: string[] = [];
  for (const file of ODOO_SALES_PACKAGE_FILES) {
    const pkg = loadSmappPackage(file);
    const existingApp = await db
      .selectFrom("_sys_apps")
      .select(["id"])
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
    targetCompanyId: string | null,
    uniqueField: string,
    uniqueValue: string,
    body: Record<string, unknown>,
  ): Promise<{ id: string; created: boolean }> => {
    const existing = await queries.listRecords(
      appApiName,
      modelApiName,
      {
        limit: 1,
        offset: 0,
        filter: JSON.stringify({ op: "eq", field: uniqueField, value: uniqueValue }),
      },
      undefined,
      undefined,
      targetCompanyId,
    );
    const first = existing.data[0];
    if (first && typeof first.id === "string") {
      return { id: first.id, created: false };
    }
    const created = await dispatcher.createRecordWithHooks({
      appApiName,
      modelApiName,
      body,
      actor: adminActor,
      companyId: targetCompanyId,
      correlationId: null,
    });
    recordsSeeded += 1;
    return { id: String(created.id), created: true };
  };

  // ── 1. Contact Tags (6 shared records) ─────────────────────────────────────
  const tagSpecs = [
    { name: "Enterprise", color: "#4f46e5" },
    { name: "Partner", color: "#0f766e" },
    { name: "VIP", color: "#d97706" },
    { name: "SaaS", color: "#2563eb" },
    { name: "Hardware", color: "#7c3aed" },
    { name: "MENA", color: "#059669" },
  ];
  const tagIds: Record<string, string> = {};
  for (const tag of tagSpecs) {
    const res = await createIfMissing("odoo_contacts", "contact_tag", null, "name", tag.name, tag);
    tagIds[tag.name] = res.id;
  }

  // ── 2. Contacts: 6 Companies + 6 Individuals (12 records) ──────────────────
  const companySpecs = [
    {
      name: "Helios Cloud Systems",
      email: "procurement@helioscloud.io",
      phone: "+20 2 2450 1100",
      website: "https://helioscloud.io",
      vat_number: "EG-310-448-901",
      street: "14 Nile Corniche, Maadi",
      city: "Cairo",
      country: "Egypt",
      zip: "11728",
      customer_rank: "vip",
      rating: "5",
      credit_limit: "75000.00",
      tagNames: ["Enterprise", "SaaS", "MENA", "VIP"],
      internal_notes: "Strategic cloud infrastructure account with annual enterprise agreement.",
    },
    {
      name: "Meridian Logistics Group",
      email: "ap@meridianlogistics.com",
      phone: "+971 4 380 2200",
      website: "https://meridianlogistics.com",
      vat_number: "AE-100-882-310",
      street: "Building 4, Jebel Ali Free Zone",
      city: "Dubai",
      country: "UAE",
      zip: "17000",
      customer_rank: "vip",
      rating: "5",
      credit_limit: "100000.00",
      tagNames: ["Enterprise", "Hardware", "MENA", "VIP"],
      internal_notes: "Multi-warehouse fleet rollout; requires Net 30 terms.",
    },
    {
      name: "Cedar Financial Corp",
      email: "it-ops@cedarfin.com",
      phone: "+966 11 490 7700",
      website: "https://cedarfin.com",
      vat_number: "SA-300-119-450",
      street: "King Fahd Road, Olaya",
      city: "Riyadh",
      country: "Saudi Arabia",
      zip: "12214",
      customer_rank: "customer",
      rating: "4",
      credit_limit: "50000.00",
      tagNames: ["Enterprise", "SaaS", "MENA"],
      internal_notes: "Active security & compliance license subscriber.",
    },
    {
      name: "Oasis Retail Holdings",
      email: "buying@oasisretail.co",
      phone: "+20 3 542 8890",
      website: "https://oasisretail.co",
      vat_number: "EG-440-210-772",
      street: "88 Fouad Street",
      city: "Alexandria",
      country: "Egypt",
      zip: "21519",
      customer_rank: "customer",
      rating: "4",
      credit_limit: "35000.00",
      tagNames: ["Partner", "Hardware"],
      internal_notes: "POS & workstation refresh across 12 retail branches.",
    },
    {
      name: "Delta Manufacturing Co.",
      email: "purchasing@deltamfg.com",
      phone: "+20 2 3820 5540",
      website: "https://deltamfg.com",
      vat_number: "EG-512-904-311",
      street: "Plot 22, 6th of October Industrial Zone",
      city: "Giza",
      country: "Egypt",
      zip: "12573",
      customer_rank: "prospect",
      rating: "3",
      credit_limit: "25000.00",
      tagNames: ["Hardware", "MENA"],
      internal_notes: "Evaluating ERP workstation bundle for Q1.",
    },
    {
      name: "Vanguard Media Labs",
      email: "studio@vanguardlabs.tv",
      phone: "+971 4 412 9900",
      website: "https://vanguardlabs.tv",
      vat_number: "AE-204-559-881",
      street: "Dubai Media City, Loft 9",
      city: "Dubai",
      country: "UAE",
      zip: "502001",
      customer_rank: "prospect",
      rating: "4",
      credit_limit: "20000.00",
      tagNames: ["SaaS", "Partner"],
      internal_notes: "Interested in annual cloud seats + onboarding.",
    },
  ];

  const companyContactIds: Record<string, string> = {};
  for (const c of companySpecs) {
    const { tagNames, ...rest } = c;
    const res = await createIfMissing("odoo_contacts", "contact", companyId, "name", c.name, {
      ...rest,
      contact_type: "company",
      is_active: true,
      tag_ids: tagNames.map((n) => tagIds[n]).filter((id): id is string => Boolean(id)),
    });
    companyContactIds[c.name] = res.id;
  }

  const individualSpecs = [
    {
      name: "Rami El-Masry",
      parentCompany: "Helios Cloud Systems",
      job_position: "VP of Infrastructure",
      email: "rami.elmasry@helioscloud.io",
      phone: "+20 2 2450 1105",
      mobile: "+20 100 555 0101",
      city: "Cairo",
      country: "Egypt",
      customer_rank: "vip",
      rating: "5",
      tagNames: ["Enterprise", "VIP"],
    },
    {
      name: "Dana Al-Maktoum",
      parentCompany: "Meridian Logistics Group",
      job_position: "Head of Procurement",
      email: "dana.m@meridianlogistics.com",
      phone: "+971 4 380 2210",
      mobile: "+971 50 555 0102",
      city: "Dubai",
      country: "UAE",
      customer_rank: "vip",
      rating: "5",
      tagNames: ["Enterprise", "VIP"],
    },
    {
      name: "Faisal Al-Harbi",
      parentCompany: "Cedar Financial Corp",
      job_position: "IT Director",
      email: "faisal.harbi@cedarfin.com",
      phone: "+966 11 490 7712",
      mobile: "+966 55 555 0103",
      city: "Riyadh",
      country: "Saudi Arabia",
      customer_rank: "customer",
      rating: "4",
      tagNames: ["SaaS"],
    },
    {
      name: "Salma Abdelrahman",
      parentCompany: "Oasis Retail Holdings",
      job_position: "Retail Operations Manager",
      email: "salma.a@oasisretail.co",
      phone: "+20 3 542 8894",
      mobile: "+20 122 555 0104",
      city: "Alexandria",
      country: "Egypt",
      customer_rank: "customer",
      rating: "4",
      tagNames: ["Partner"],
    },
    {
      name: "Hossam Zaki",
      parentCompany: "Delta Manufacturing Co.",
      job_position: "Plant Systems Lead",
      email: "hossam.zaki@deltamfg.com",
      phone: "+20 2 3820 5548",
      mobile: "+20 111 555 0105",
      city: "Giza",
      country: "Egypt",
      customer_rank: "prospect",
      rating: "3",
      tagNames: ["Hardware"],
    },
    {
      name: "Maya Khoury",
      parentCompany: "Vanguard Media Labs",
      job_position: "Creative Operations Director",
      email: "maya@vanguardlabs.tv",
      phone: "+971 4 412 9908",
      mobile: "+971 52 555 0106",
      city: "Dubai",
      country: "UAE",
      customer_rank: "prospect",
      rating: "4",
      tagNames: ["SaaS"],
    },
  ];

  for (const ind of individualSpecs) {
    const { parentCompany, tagNames, ...rest } = ind;
    await createIfMissing("odoo_contacts", "contact", companyId, "email", ind.email, {
      ...rest,
      contact_type: "individual",
      parent_id: companyContactIds[parentCompany] ?? null,
      is_active: true,
      tag_ids: tagNames.map((n) => tagIds[n]).filter((id): id is string => Boolean(id)),
    });
  }

  // ── 3. Payment Terms (5 shared records) ────────────────────────────────────
  const termSpecs = [
    {
      name: "Immediate Payment",
      days: 0,
      note: "Payment due immediately upon invoice confirmation.",
      is_active: true,
    },
    { name: "15 Days", days: 15, note: "Net 15 days from order date.", is_active: true },
    { name: "30 Days", days: 30, note: "Standard Net 30 commercial terms.", is_active: true },
    { name: "45 Days", days: 45, note: "Extended Net 45 enterprise terms.", is_active: true },
    { name: "60 Days", days: 60, note: "Net 60 approved enterprise credit.", is_active: true },
  ];
  const termIds: Record<string, string> = {};
  for (const term of termSpecs) {
    const res = await createIfMissing("odoo_sales", "payment_term", null, "name", term.name, term);
    termIds[term.name] = res.id;
  }

  // ── 4. Products (10 company records) ───────────────────────────────────────
  const productSpecs = [
    {
      name: "Aurora Cloud ERP Enterprise Seat",
      product_type: "service",
      category: "software",
      list_price: "1200.00",
      standard_cost: "240.00",
      default_tax_pct: "14.00",
      uom: "Licenses",
      qty_on_hand: 100,
      sales_description: "Annual enterprise user license with multi-company RLS and scripting.",
    },
    {
      name: "Aurora Pro Workstation X1",
      product_type: "storable",
      category: "hardware",
      list_price: "2450.00",
      standard_cost: "1780.00",
      default_tax_pct: "14.00",
      uom: "Units",
      qty_on_hand: 42,
      sales_description: "16-core developer & operations workstation, 64GB RAM, 2TB NVMe.",
    },
    {
      name: "EdgeRack Gateway Server 2U",
      product_type: "storable",
      category: "hardware",
      list_price: "4800.00",
      standard_cost: "3400.00",
      default_tax_pct: "14.00",
      uom: "Units",
      qty_on_hand: 18,
      sales_description: "On-premise redundant Postgres & container host appliance.",
    },
    {
      name: "Implementation & Onboarding Pack",
      product_type: "service",
      category: "services",
      list_price: "3500.00",
      standard_cost: "1400.00",
      default_tax_pct: "14.00",
      uom: "Hours",
      qty_on_hand: 100,
      sales_description: "Dedicated solution architect onboarding, data migration, and training.",
    },
    {
      name: "24/7 Priority SLA Support",
      product_type: "service",
      category: "services",
      list_price: "1800.00",
      standard_cost: "540.00",
      default_tax_pct: "14.00",
      uom: "Licenses",
      qty_on_hand: 100,
      sales_description: "1-hour response SLA with dedicated Slack & phone escalation.",
    },
    {
      name: "SmartPOS Terminal Bundle",
      product_type: "storable",
      category: "hardware",
      list_price: "890.00",
      standard_cost: "610.00",
      default_tax_pct: "14.00",
      uom: "Units",
      qty_on_hand: 65,
      sales_description: "Touchscreen POS register, thermal receipt printer, and barcode scanner.",
    },
    {
      name: "Analytics BI Connector Module",
      product_type: "service",
      category: "software",
      list_price: "950.00",
      standard_cost: "190.00",
      default_tax_pct: "14.00",
      uom: "Licenses",
      qty_on_hand: 100,
      sales_description: "Real-time warehouse & executive dashboard connector.",
    },
    {
      name: "USB-C Thunderbolt Dock Pro",
      product_type: "storable",
      category: "accessories",
      list_price: "240.00",
      standard_cost: "145.00",
      default_tax_pct: "14.00",
      uom: "Units",
      qty_on_hand: 85,
      sales_description: "Dual 4K display dock with 100W power delivery.",
    },
    {
      name: "Thermal Receipt Paper Pack (20 Rolls)",
      product_type: "consumable",
      category: "accessories",
      list_price: "45.00",
      standard_cost: "22.00",
      default_tax_pct: "14.00",
      uom: "Boxes",
      qty_on_hand: 95,
      sales_description: "80mm BPA-free thermal paper rolls for SmartPOS printers.",
    },
    {
      name: "Custom Scripting & API Workshop",
      product_type: "service",
      category: "services",
      list_price: "150.00",
      standard_cost: "65.00",
      default_tax_pct: "14.00",
      uom: "Hours",
      qty_on_hand: 100,
      sales_description: "Hourly engineering advisory for Scripting v2 and external webhooks.",
    },
  ];

  const productByName: Record<
    string,
    { id: string; price: string; tax: string; uom: string; desc: string }
  > = {};
  for (const p of productSpecs) {
    const res = await createIfMissing("odoo_sales", "product", companyId, "name", p.name, {
      ...p,
      is_active: true,
    });
    productByName[p.name] = {
      id: res.id,
      price: p.list_price,
      tax: p.default_tax_pct,
      uom: p.uom,
      desc: p.sales_description,
    };
  }

  // ── 5. 8 Realistic Multi-Line Sales Orders ─────────────────────────────────
  const orderSpecs: Array<{
    clientOrderRef: string;
    customerName: string;
    paymentTerm: string;
    salesperson: string;
    globalDiscountPct: string;
    targetState: "draft" | "sent" | "sale" | "done" | "cancel";
    paidFraction: "none" | "partial" | "full";
    notes: string;
    lines: Array<{ productName: string; qty: number; discountPct: string }>;
  }> = [
    {
      clientOrderRef: "PO-HCS-2026-01",
      customerName: "Helios Cloud Systems",
      paymentTerm: "30 Days",
      salesperson: "Omar Nabil",
      globalDiscountPct: "5.00",
      targetState: "done",
      paidFraction: "full",
      notes: "Annual enterprise cloud rollout — paid in full via wire transfer.",
      lines: [
        { productName: "Aurora Cloud ERP Enterprise Seat", qty: 10, discountPct: "0.00" },
        { productName: "Implementation & Onboarding Pack", qty: 1, discountPct: "0.00" },
        { productName: "24/7 Priority SLA Support", qty: 2, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "PO-MLG-2026-08",
      customerName: "Meridian Logistics Group",
      paymentTerm: "30 Days",
      salesperson: "Karim El-Sayed",
      globalDiscountPct: "10.00",
      targetState: "sale",
      paidFraction: "partial",
      notes: "Jebel Ali hub server & workstation deployment. 50% deposit received.",
      lines: [
        { productName: "EdgeRack Gateway Server 2U", qty: 2, discountPct: "0.00" },
        { productName: "Aurora Pro Workstation X1", qty: 4, discountPct: "5.00" },
        { productName: "USB-C Thunderbolt Dock Pro", qty: 4, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "PO-CFC-2026-14",
      customerName: "Cedar Financial Corp",
      paymentTerm: "45 Days",
      salesperson: "Karim El-Sayed",
      globalDiscountPct: "0.00",
      targetState: "sale",
      paidFraction: "none",
      notes: "Approved by CFO; awaiting invoice settlement.",
      lines: [
        { productName: "Aurora Cloud ERP Enterprise Seat", qty: 12, discountPct: "5.00" },
        { productName: "Analytics BI Connector Module", qty: 2, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "RFQ-ORH-2026-03",
      customerName: "Oasis Retail Holdings",
      paymentTerm: "15 Days",
      salesperson: "Omar Nabil",
      globalDiscountPct: "5.00",
      targetState: "sent",
      paidFraction: "none",
      notes: "Sent quotation for 6 Cairo & Alexandria POS lanes.",
      lines: [
        { productName: "SmartPOS Terminal Bundle", qty: 6, discountPct: "0.00" },
        { productName: "Thermal Receipt Paper Pack (20 Rolls)", qty: 10, discountPct: "0.00" },
        { productName: "Implementation & Onboarding Pack", qty: 1, discountPct: "10.00" },
      ],
    },
    {
      clientOrderRef: "RFQ-VML-2026-02",
      customerName: "Vanguard Media Labs",
      paymentTerm: "Immediate Payment",
      salesperson: "Omar Nabil",
      globalDiscountPct: "0.00",
      targetState: "sent",
      paidFraction: "none",
      notes: "Proposal valid for 30 days.",
      lines: [
        { productName: "Aurora Cloud ERP Enterprise Seat", qty: 5, discountPct: "0.00" },
        { productName: "Custom Scripting & API Workshop", qty: 12, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "DRAFT-DMC-2026-01",
      customerName: "Delta Manufacturing Co.",
      paymentTerm: "30 Days",
      salesperson: "Omar Nabil",
      globalDiscountPct: "0.00",
      targetState: "draft",
      paidFraction: "none",
      notes: "Initial draft quotation for plant engineering team.",
      lines: [
        { productName: "Aurora Pro Workstation X1", qty: 3, discountPct: "0.00" },
        { productName: "USB-C Thunderbolt Dock Pro", qty: 3, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "DRAFT-HCS-2026-09",
      customerName: "Helios Cloud Systems",
      paymentTerm: "60 Days",
      salesperson: "Omar Nabil",
      globalDiscountPct: "8.00",
      targetState: "draft",
      paidFraction: "none",
      notes: "Q4 expansion seats draft.",
      lines: [
        { productName: "Aurora Cloud ERP Enterprise Seat", qty: 6, discountPct: "0.00" },
        { productName: "Analytics BI Connector Module", qty: 1, discountPct: "0.00" },
      ],
    },
    {
      clientOrderRef: "CANC-DMC-2026-00",
      customerName: "Delta Manufacturing Co.",
      paymentTerm: "15 Days",
      salesperson: "Omar Nabil",
      globalDiscountPct: "0.00",
      targetState: "cancel",
      paidFraction: "none",
      notes: "Superseded by revised workstation bundle.",
      lines: [
        { productName: "EdgeRack Gateway Server 2U", qty: 1, discountPct: "0.00" },
        { productName: "24/7 Priority SLA Support", qty: 1, discountPct: "0.00" },
      ],
    },
  ];

  for (const spec of orderSpecs) {
    const custId = companyContactIds[spec.customerName];
    if (!custId) continue;

    const existing = await queries.listRecords(
      "odoo_sales",
      "sales_order",
      {
        limit: 1,
        offset: 0,
        filter: JSON.stringify({ op: "eq", field: "client_order_ref", value: spec.clientOrderRef }),
      },
      undefined,
      undefined,
      companyId,
    );
    if (existing.data.length > 0) {
      continue;
    }

    const today = new Date().toISOString().slice(0, 10);
    const createdOrder = await dispatcher.createRecordWithHooks({
      appApiName: "odoo_sales",
      modelApiName: "sales_order",
      body: {
        customer_id: custId,
        invoice_address: `${spec.customerName} HQ`,
        delivery_address: `${spec.customerName} Warehouse / Office`,
        order_date: today,
        payment_term_id: termIds[spec.paymentTerm] ?? null,
        client_order_ref: spec.clientOrderRef,
        salesperson_name: spec.salesperson,
        global_discount_pct: spec.globalDiscountPct,
        amount_paid: "0.00",
        terms_and_notes: spec.notes,
      },
      actor: adminActor,
      companyId,
      correlationId: null,
    });
    recordsSeeded += 1;
    const orderId = String(createdOrder.id);

    for (const line of spec.lines) {
      const prod = productByName[line.productName];
      if (!prod) continue;
      const qty = line.qty;
      const unit = Number(prod.price);
      const disc = Number(line.discountPct);
      const subtotal = (qty * unit * (1 - disc / 100)).toFixed(2);
      await dispatcher.createRecordWithHooks({
        appApiName: "odoo_sales",
        modelApiName: "sales_order_line",
        body: {
          order_id: orderId,
          product_id: prod.id,
          description: prod.desc,
          product_uom_qty: qty,
          uom: prod.uom,
          price_unit: prod.price,
          discount_pct: line.discountPct,
          tax_pct: prod.tax,
          price_subtotal: subtotal,
        },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
      recordsSeeded += 1;
    }

    // Trigger before_update on sales_order so totals are computed from lines via lib:odoo_pricing
    const updatedOrder = await dispatcher.updateRecordWithHooks({
      appApiName: "odoo_sales",
      modelApiName: "sales_order",
      id: orderId,
      ifMatch: null,
      body: { global_discount_pct: spec.globalDiscountPct },
      actor: adminActor,
      companyId,
      correlationId: null,
    });

    const totalNum = Number(updatedOrder.amount_total ?? 0);
    if (spec.paidFraction === "full") {
      await dispatcher.updateRecordWithHooks({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        id: orderId,
        ifMatch: null,
        body: { amount_paid: totalNum.toFixed(2), invoice_status: "invoiced" },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
    } else if (spec.paidFraction === "partial") {
      await dispatcher.updateRecordWithHooks({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        id: orderId,
        ifMatch: null,
        body: { amount_paid: (totalNum * 0.5).toFixed(2) },
        actor: adminActor,
        companyId,
        correlationId: null,
      });
    }

    // Apply workflow transitions
    if (spec.targetState === "sent") {
      await workflowExecutor.executeTransition({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        recordId: orderId,
        transitionName: "send_quotation",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
    } else if (spec.targetState === "sale") {
      await workflowExecutor.executeTransition({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        recordId: orderId,
        transitionName: "confirm_order",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
    } else if (spec.targetState === "done") {
      await workflowExecutor.executeTransition({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        recordId: orderId,
        transitionName: "confirm_order",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
      await workflowExecutor.executeTransition({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        recordId: orderId,
        transitionName: "lock_order",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
    } else if (spec.targetState === "cancel") {
      await workflowExecutor.executeTransition({
        appApiName: "odoo_sales",
        modelApiName: "sales_order",
        recordId: orderId,
        transitionName: "cancel_order",
        actor: adminActor,
        companyId,
        ifMatch: null,
        input: { confirmed: true },
        correlationId: null,
      });
    }
  }

  // ── 6. Saved Views ─────────────────────────────────────────────────────────
  const viewSpecs: Array<{ app: string; model: string; input: CreateSavedViewInput }> = [
    {
      app: "odoo_contacts",
      model: "contact",
      input: {
        name: "VIP Customers",
        scope: "company",
        config: {
          filter: { op: "eq", field: "customer_rank", value: "vip" },
          sort: [{ field: "name", direction: "asc" }],
        },
      },
    },
    {
      app: "odoo_contacts",
      model: "contact",
      input: {
        name: "Company Accounts",
        scope: "company",
        config: {
          filter: { op: "eq", field: "contact_type", value: "company" },
          sort: [{ field: "name", direction: "asc" }],
        },
      },
    },
    {
      app: "odoo_sales",
      model: "product",
      input: {
        name: "Software & Services",
        scope: "company",
        config: {
          filter: { op: "eq", field: "product_type", value: "service" },
          sort: [{ field: "list_price", direction: "desc" }],
        },
      },
    },
    {
      app: "odoo_sales",
      model: "sales_order",
      input: {
        name: "Open Quotations",
        scope: "company",
        config: {
          filter: {
            op: "or",
            children: [
              { op: "eq", field: "state", value: "draft" },
              { op: "eq", field: "state", value: "sent" },
            ],
          },
          sort: [{ field: "order_date", direction: "desc" }],
        },
      },
    },
    {
      app: "odoo_sales",
      model: "sales_order",
      input: {
        name: "Confirmed Sales Orders",
        scope: "company",
        config: {
          filter: { op: "eq", field: "state", value: "sale" },
          sort: [{ field: "amount_total", direction: "desc" }],
        },
      },
    },
  ];

  for (const v of viewSpecs) {
    const created = await ensureSavedView(savedViews, db, cache, {
      appApiName: v.app,
      modelApiName: v.model,
      actor: adminActor,
      companyId,
      input: v.input,
    });
    if (created) savedViewsSeeded += 1;
  }

  return {
    companyId,
    users,
    appsInstalled,
    recordsSeeded,
    savedViewsSeeded,
  };
}

function loadEnvFromRepoRoot(): void {
  const envPath = resolve(REPO_ROOT, ".env");
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const rawVal = line.slice(eqIdx + 1).trim();
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    if (process.env[key] === undefined) {
      process.env[key] = unquoted;
    }
  }
}

async function main(): Promise<void> {
  loadEnvFromRepoRoot();
  const config = loadConfig();
  const reset = process.argv.includes("--reset");
  const db = createDb(config.DATABASE_URL);
  try {
    const summary = await seedOdooSalesShowcase({ db, reset });
    console.log(JSON.stringify({ ok: true, reset, ...summary }, null, 2));
  } finally {
    await db.destroy();
  }
}

const isEntrypoint =
  process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isEntrypoint) {
  main().catch((err: unknown) => {
    console.error("Odoo Sales showcase seed failed:", err);
    process.exit(1);
  });
}
