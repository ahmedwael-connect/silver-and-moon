import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CompiledQuery, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CompanyService } from "../src/auth/companies.js";
import { loadConfig } from "../src/config.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDataDb, createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { withCompanyDbContext } from "../src/db/rls.js";
import {
  fkConstraintName,
  physicalColumnName,
  physicalSchemaName,
  physicalTableName,
  uqCidConstraintName,
} from "../src/metadata/ids.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

function pgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

describe("M11 Defense-in-Depth Multi-Company Security — 5-Layer Vault", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let companies: CompanyService;
  let meta: MetadataService;
  let cache: ModelRuntimeCache;
  let records: RecordService;

  let companyAId: string;
  let companyBId: string;
  let appId: string;
  let sharedCategoryId: string;
  let customerModelId: string;
  let invoiceModelId: string;
  let invoiceNumberFieldId: string;
  let invoiceCustomerFieldId: string;
  let sharedCatRowId: string;
  let customerAId: string;
  let customerBId: string;
  let invoiceAId: string;
  let invoiceBId: string;

  const schemaName = (): string => physicalSchemaName(appId);

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    companies = new CompanyService(db);
    meta = new MetadataService(db);
    cache = new ModelRuntimeCache();
    records = new RecordService(db, cache);

    const coA = await companies.createCompany({ name: "Vault Co A", code: "VCA" });
    const coB = await companies.createCompany({ name: "Vault Co B", code: "VCB" });
    companyAId = coA.id;
    companyBId = coB.id;

    const createdApp = await meta.createApp({ apiName: "vault_app", label: "Vault App" });
    appId = createdApp.id;

    const sharedCat = await meta.createModel(appId, {
      apiName: "category",
      label: "Category",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
    });
    sharedCategoryId = sharedCat.id;

    const customer = await meta.createModel(appId, {
      apiName: "customer",
      label: "Customer",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text", required: true, unique: false },
        {
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: sharedCategoryId, onDelete: "set_null" },
        },
      ],
    });
    customerModelId = customer.id;

    const invoice = await meta.createModel(appId, {
      apiName: "invoice",
      label: "Invoice",
      scope: "company",
      fields: [
        { apiName: "number", label: "Number", type: "text", required: true, unique: false },
        {
          apiName: "customer",
          label: "Customer",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: customerModelId, onDelete: "set_null" },
        },
      ],
    });
    invoiceModelId = invoice.id;
    const numField = invoice.fields.find((f) => f.apiName === "number");
    const custField = invoice.fields.find((f) => f.apiName === "customer");
    if (!numField || !custField) {
      throw new Error("Expected number and customer fields on invoice");
    }
    invoiceNumberFieldId = numField.id;
    invoiceCustomerFieldId = custField.id;

    const catRow = await records.createRecord(
      "vault_app",
      "category",
      { name: "Hardware" },
      "test-user",
    );
    sharedCatRowId = catRow.id;

    const custA = await records.createRecord(
      "vault_app",
      "customer",
      { name: "Alice A", category: sharedCatRowId },
      "test-user",
      undefined,
      companyAId,
    );
    customerAId = custA.id;

    const custB = await records.createRecord(
      "vault_app",
      "customer",
      { name: "Bob B", category: sharedCatRowId },
      "test-user",
      undefined,
      companyBId,
    );
    customerBId = custB.id;

    const invA = await records.createRecord(
      "vault_app",
      "invoice",
      { number: "INV-A-001", customer: customerAId },
      "test-user",
      undefined,
      companyAId,
    );
    invoiceAId = invA.id;

    const invB = await records.createRecord(
      "vault_app",
      "invoice",
      { number: "INV-B-001", customer: customerBId },
      "test-user",
      undefined,
      companyBId,
    );
    invoiceBId = invB.id;
  });

  afterAll(async () => {
    await db.destroy();
    await container.stop();
  });

  it("C41: direct role-switched query without app.current_company_id returns 0 rows (fail-closed)", async () => {
    const custTable = `${schemaName()}.${physicalTableName(customerModelId)}`;
    const rows = await withCompanyDbContext({ db, companyId: null }, async (trx) => {
      const res = await trx.executeQuery<{ id: string }>(
        CompiledQuery.raw(
          `SELECT "id" FROM "${schemaName()}"."${physicalTableName(customerModelId)}"`,
        ),
      );
      return res.rows;
    });
    expect(custTable).toContain("a_");
    expect(rows).toEqual([]);
  });

  it("C42: direct query with Company B context returns only Company B rows and cannot UPDATE/DELETE Company A rows", async () => {
    const tbl = `"${schemaName()}"."${physicalTableName(customerModelId)}"`;

    const result = await withCompanyDbContext({ db, companyId: companyBId }, async (trx) => {
      const selectRes = await trx.executeQuery<{ id: string; company_id: string }>(
        CompiledQuery.raw(`SELECT "id", "company_id" FROM ${tbl}`),
      );
      const updateRes = await trx.executeQuery<{ id: string }>(
        CompiledQuery.raw(
          `UPDATE ${tbl} SET "created_by" = 'hacked' WHERE "id" = $1 RETURNING "id"`,
          [customerAId],
        ),
      );
      const deleteRes = await trx.executeQuery<{ id: string }>(
        CompiledQuery.raw(`DELETE FROM ${tbl} WHERE "id" = $1 RETURNING "id"`, [customerAId]),
      );
      return {
        rows: selectRes.rows,
        updated: updateRes.rows,
        deleted: deleteRes.rows,
      };
    });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.id).toBe(customerBId);
    expect(result.rows[0]?.company_id).toBe(companyBId);
    expect(result.updated).toEqual([]);
    expect(result.deleted).toEqual([]);

    // Confirm Company A row is untouched
    const verifyA = await records.getRecord(
      "vault_app",
      "customer",
      customerAId,
      undefined,
      companyAId,
    );
    expect(verifyA.id).toBe(customerAId);
  });

  it("C43: direct INSERT with mismatched company_id vs app.current_company_id is rejected by RLS WITH CHECK", async () => {
    const tbl = `"${schemaName()}"."${physicalTableName(invoiceModelId)}"`;
    const custCol = `"${physicalColumnName(invoiceCustomerFieldId)}"`;

    let caught: unknown;
    try {
      await withCompanyDbContext({ db, companyId: companyBId }, async (trx) => {
        await trx.executeQuery(
          CompiledQuery.raw(`INSERT INTO ${tbl} ("company_id", ${custCol}) VALUES ($1, $2)`, [
            companyAId,
            customerAId,
          ]),
        );
      });
    } catch (err) {
      caught = err;
    }

    expect(pgCode(caught)).toBe("42501");
  });

  it("C44: sm_app_user has rolsuper=false, rolbypassrls=false, cannot DISABLE RLS/DROP TABLE, and cannot read _sys_sessions/_sys_users.password_hash/_sys_api_keys", async () => {
    const roleRes = await sql<{ rolsuper: boolean; rolbypassrls: boolean }>`
      SELECT rolsuper, rolbypassrls
      FROM pg_roles
      WHERE rolname = 'sm_app_user'
    `.execute(db);
    expect(roleRes.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });

    const tbl = `"${schemaName()}"."${physicalTableName(customerModelId)}"`;

    const forbiddenStatements = [
      `ALTER TABLE ${tbl} DISABLE ROW LEVEL SECURITY`,
      `DROP TABLE ${tbl}`,
      `SELECT * FROM "public"."_sys_sessions"`,
      `SELECT "password_hash" FROM "public"."_sys_users"`,
      `SELECT * FROM "public"."_sys_api_keys"`,
      `SELECT "signing_secret" FROM "public"."_sys_webhooks"`,
    ];

    for (const stmt of forbiddenStatements) {
      let caught: unknown;
      try {
        await withCompanyDbContext({ db, companyId: companyAId }, async (trx) => {
          await trx.executeQuery(CompiledQuery.raw(stmt));
        });
      } catch (err) {
        caught = err;
      }
      expect(pgCode(caught)).toBe("42501");
    }
  });

  it("C45: raw SQL INSERT of company-scoped child referencing parent from another company fails with FK violation (23503)", async () => {
    const invTbl = `"${schemaName()}"."${physicalTableName(invoiceModelId)}"`;
    const numCol = `"${physicalColumnName(invoiceNumberFieldId)}"`;
    const custCol = `"${physicalColumnName(invoiceCustomerFieldId)}"`;

    // Even as table owner bypassing RLS, the composite FK (company_id, f_<hex>) rejects cross-company reference!
    let caught: unknown;
    try {
      await db.executeQuery(
        CompiledQuery.raw(
          `INSERT INTO ${invTbl} ("company_id", ${numCol}, ${custCol}) VALUES ($1, $2, $3)`,
          [companyAId, "INV-CROSS-001", customerBId],
        ),
      );
    } catch (err) {
      caught = err;
    }

    expect(pgCode(caught)).toBe("23503");
  });

  it("C46: deleting company-scoped parent referenced by set_null composite FK sets only f_<hex> to NULL while preserving company_id", async () => {
    const tempCust = await records.createRecord(
      "vault_app",
      "customer",
      { name: "Temp Delete Customer" },
      "test-user",
      undefined,
      companyAId,
    );
    const tempInv = await records.createRecord(
      "vault_app",
      "invoice",
      { number: "INV-DEL-001", customer: tempCust.id },
      "test-user",
      undefined,
      companyAId,
    );

    await records.deleteRecord(
      "vault_app",
      "customer",
      tempCust.id,
      undefined,
      companyAId,
      null,
      "test-user",
    );

    const reloadedInv = await records.getRecord(
      "vault_app",
      "invoice",
      tempInv.id,
      undefined,
      companyAId,
    );
    expect(reloadedInv.companyId).toBe(companyAId);
    expect(reloadedInv.customer).toBeNull();

    // Clean up temp invoice
    await records.deleteRecord(
      "vault_app",
      "invoice",
      tempInv.id,
      undefined,
      companyAId,
      null,
      "test-user",
    );
  });

  it("C47: shared-scoped models remain readable/writable under sm_app_user while company-scoped models referencing shared models work end-to-end", async () => {
    const catCreated = await records.createRecord(
      "vault_app",
      "category",
      { name: "Software" },
      "test-user",
    );
    expect(catCreated.id).toBeTruthy();

    const custWithShared = await records.createRecord(
      "vault_app",
      "customer",
      { name: "Shared Ref Cust", category: catCreated.id },
      "test-user",
      undefined,
      companyBId,
    );
    expect(custWithShared.category).toBe(catCreated.id);

    const readShared = await records.getRecord("vault_app", "category", catCreated.id);
    expect(readShared.name).toBe("Software");
  });

  it("C48: M2 rebuild (addField many_to_one to company-scoped model) preserves FORCE RLS, uq_cid_*, sm_app_user grants, and composite FKs", async () => {
    const currentInvoice = await meta.getModel(invoiceModelId);
    const desiredSpec = {
      apiName: currentInvoice.apiName,
      label: currentInvoice.label,
      fields: [
        ...currentInvoice.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "sec_cust",
          apiName: "secondary_customer",
          label: "Secondary Customer",
          type: "many_to_one" as const,
          required: false,
          unique: false,
          config: { targetModelId: customerModelId, onDelete: "restrict" as const },
        },
      ],
    };

    const plan = await planModelChange(db, invoiceModelId, desiredSpec);
    const applied = await applyModelChange(db, invoiceModelId, desiredSpec, plan.planHash, "safe");
    const addedField = applied.model.fields.find((f) => f.apiName === "secondary_customer");
    expect(addedField).toBeDefined();
    if (!addedField) {
      throw new Error("Expected secondary_customer field");
    }

    // Verify model has zero drift (includes RLS, FORCE RLS, uq_cid_*, and composite FK checks)
    const report = await verifyModel(db, invoiceModelId);
    expect(report.clean).toBe(true);
    expect(report.discrepancies).toEqual([]);

    // Confirm new composite FK rejects cross-company reference
    const invTbl = `"${schemaName()}"."${physicalTableName(invoiceModelId)}"`;
    const numCol = `"${physicalColumnName(invoiceNumberFieldId)}"`;
    const secCol = `"${physicalColumnName(addedField.id)}"`;
    let caught: unknown;
    try {
      await db.executeQuery(
        CompiledQuery.raw(
          `INSERT INTO ${invTbl} ("company_id", ${numCol}, ${secCol}) VALUES ($1, $2, $3)`,
          [companyAId, "INV-CROSS-002", customerBId],
        ),
      );
    } catch (err) {
      caught = err;
    }
    expect(pgCode(caught)).toBe("23503");

    // Confirm invoiceBId is still readable via sm_app_user
    const reloadedB = await records.getRecord(
      "vault_app",
      "invoice",
      invoiceBId,
      undefined,
      companyBId,
    );
    expect(reloadedB.id).toBe(invoiceBId);
    expect(invoiceAId).toBeTruthy();
  });

  it("S35: verifyModel detects missing ROW LEVEL SECURITY and missing FORCE ROW LEVEL SECURITY", async () => {
    const tempModel = await meta.createModel(appId, {
      apiName: "rls_drift_probe",
      label: "RLS Drift Probe",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text", required: false, unique: false }],
    });
    const tbl = sql`${sql.id(schemaName())}.${sql.id(physicalTableName(tempModel.id))}`;

    // Disable FORCE RLS first -> detects missing_force_rls
    await sql`ALTER TABLE ${tbl} NO FORCE ROW LEVEL SECURITY`.execute(db);
    const reportNoForce = await verifyModel(db, tempModel.id);
    expect(reportNoForce.clean).toBe(false);
    expect(reportNoForce.discrepancies.some((d) => d.kind === "missing_force_rls")).toBe(true);

    // Disable RLS completely -> detects missing_rls
    await sql`ALTER TABLE ${tbl} DISABLE ROW LEVEL SECURITY`.execute(db);
    const reportNoRls = await verifyModel(db, tempModel.id);
    expect(reportNoRls.clean).toBe(false);
    expect(reportNoRls.discrepancies.some((d) => d.kind === "missing_rls")).toBe(true);

    // Restore RLS + FORCE RLS -> clean again
    await sql`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`.execute(db);
    await sql`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`.execute(db);
    const reportClean = await verifyModel(db, tempModel.id);
    expect(reportClean.clean).toBe(true);
  });

  it("S36: verifyModel detects company->company FK missing composite (company_id, f_<hex>) enforcement", async () => {
    const child = await meta.createModel(appId, {
      apiName: "fk_drift_probe",
      label: "FK Drift Probe",
      scope: "company",
      fields: [
        {
          apiName: "customer",
          label: "Customer",
          type: "many_to_one",
          required: false,
          unique: false,
          config: { targetModelId: customerModelId, onDelete: "restrict" },
        },
      ],
    });
    const relField = child.fields[0];
    if (!relField) {
      throw new Error("Expected relation field on fk_drift_probe");
    }

    const childTbl = sql`${sql.id(schemaName())}.${sql.id(physicalTableName(child.id))}`;
    const targetTbl = sql`${sql.id(schemaName())}.${sql.id(physicalTableName(customerModelId))}`;
    const fkIdent = sql.id(fkConstraintName(relField.id));
    const colIdent = sql.id(physicalColumnName(relField.id));

    // Replace composite FK with a legacy single-column FK
    await sql`ALTER TABLE ${childTbl} DROP CONSTRAINT ${fkIdent}`.execute(db);
    await sql`ALTER TABLE ${childTbl} ADD CONSTRAINT ${fkIdent} FOREIGN KEY (${colIdent}) REFERENCES ${targetTbl} ("id") ON DELETE RESTRICT`.execute(
      db,
    );

    const report = await verifyModel(db, child.id);
    expect(report.clean).toBe(false);
    expect(report.discrepancies.some((d) => d.kind === "fk_company_scope_mismatch")).toBe(true);

    // Confirm uq_cid_* exists on customer table
    const uqName = uqCidConstraintName(customerModelId);
    const uqCheck = await sql<{ conname: string }>`
      SELECT conname FROM pg_constraint WHERE conname = ${uqName}
    `.execute(db);
    expect(uqCheck.rows).toHaveLength(1);
  });

  it("O13: config accepts optional DATABASE_APP_URL and deployment artifacts document split-role hardening", () => {
    const baseEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://erp:erp@localhost:5432/erp_dev",
    };
    const withoutAppUrl = loadConfig({ ...baseEnv, DATABASE_APP_URL: "" });
    expect(withoutAppUrl.DATABASE_APP_URL).toBeUndefined();
    expect(createDataDb(withoutAppUrl.DATABASE_APP_URL)).toBeUndefined();

    const withAppUrl = loadConfig({
      ...baseEnv,
      DATABASE_APP_URL: "postgresql://sm_app_user:secret@localhost:5432/erp_dev",
    });
    expect(withAppUrl.DATABASE_APP_URL).toBe(
      "postgresql://sm_app_user:secret@localhost:5432/erp_dev",
    );

    expect(() =>
      loadConfig({
        ...baseEnv,
        DATABASE_APP_URL: "mysql://invalid/db",
      }),
    ).toThrow(/DATABASE_APP_URL/);

    const repoRoot = resolve(process.cwd(), "../..");
    const composeProd = readFileSync(resolve(repoRoot, "docker-compose.prod.yml"), "utf8");
    const initProdEnv = readFileSync(resolve(repoRoot, "scripts/init-prod-env.mjs"), "utf8");
    const deployMd = readFileSync(resolve(repoRoot, "docs/DEPLOY.md"), "utf8");

    expect(composeProd).toContain("DATABASE_APP_URL");
    expect(initProdEnv).toContain("DATABASE_APP_URL");
    expect(deployMd).toContain("DATABASE_APP_URL");
    expect(deployMd).toContain("sm_app_user");
  });

  it("O14: withCompanyDbContext runs as sm_app_user and resets role & app.current_company_id after transaction ends", async () => {
    const inside = await withCompanyDbContext({ db, companyId: companyAId }, async (trx) => {
      const res = await sql<{ current_user: string; company_setting: string | null }>`
        SELECT
          current_user::text AS current_user,
          NULLIF(current_setting('app.current_company_id', true), '') AS company_setting
      `.execute(trx);
      return res.rows[0];
    });

    expect(inside?.current_user).toBe("sm_app_user");
    expect(inside?.company_setting).toBe(companyAId);

    // After transaction completes, pooled connection must be back to owner role with empty setting
    const outside = await sql<{ current_user: string; company_setting: string | null }>`
      SELECT
        current_user::text AS current_user,
        NULLIF(current_setting('app.current_company_id', true), '') AS company_setting
    `.execute(db);

    expect(outside.rows[0]?.current_user).not.toBe("sm_app_user");
    expect(outside.rows[0]?.company_setting).toBeNull();
  });
});
