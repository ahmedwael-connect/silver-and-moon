import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  fkCompanyConstraintName,
  ixCompanyIndexName,
  physicalColumnName,
  uqConstraintName,
} from "../src/metadata/ids.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";

describe("Company Metadata & DDL (C01–C04, C13)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;
  let companies: CompanyService;
  let appId: string;
  let companyAId: string;
  let companyBId: string;

  const ADMIN_HEADERS = { authorization: "Bearer dev-admin-token" };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    meta = new MetadataService(db);
    companies = new CompanyService(db);
    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "dev-admin-token",
      scryptN: 1024,
      logLevel: "silent",
    });

    const createdApp = await meta.createApp({ apiName: "erp_co", label: "ERP Co" });
    appId = createdApp.id;

    const coA = await companies.createCompany({ name: "Company A", code: "COA" });
    const coB = await companies.createCompany({ name: "Company B", code: "COB" });
    companyAId = coA.id;
    companyBId = coB.id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("C01: createModel requires scope (missing or invalid is 400) and DTO includes scope", async () => {
    const missing = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: { apiName: "no_scope", label: "No Scope", fields: [] },
    });
    expect(missing.statusCode).toBe(400);

    const invalid = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: { apiName: "bad_scope", label: "Bad Scope", scope: "tenant", fields: [] },
    });
    expect(invalid.statusCode).toBe(400);

    const created = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: { apiName: "with_scope", label: "With Scope", scope: "company", fields: [] },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().scope).toBe("company");
  });

  it("C02: company model has company_id NOT NULL, FK, and index; shared model has none; verifier clean for both", async () => {
    const sharedRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: "currency",
        label: "Currency",
        scope: "shared",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true, unique: true }],
      },
    });
    expect(sharedRes.statusCode).toBe(201);
    const sharedModel = sharedRes.json() as {
      id: string;
      physicalSchema: string;
      physicalTable: string;
    };

    const companyRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true, unique: true },
        ],
      },
    });
    expect(companyRes.statusCode).toBe(201);
    const companyModel = companyRes.json() as {
      id: string;
      physicalSchema: string;
      physicalTable: string;
    };

    const sharedCols = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = ${sharedModel.physicalSchema} AND table_name = ${sharedModel.physicalTable}
    `.execute(db);
    expect(sharedCols.rows.map((r) => r.column_name)).not.toContain("company_id");

    const coCols = await sql<{ column_name: string; is_nullable: string }>`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = ${companyModel.physicalSchema} AND table_name = ${companyModel.physicalTable}
    `.execute(db);
    const coIdCol = coCols.rows.find((r) => r.column_name === "company_id");
    expect(coIdCol).toEqual({ column_name: "company_id", is_nullable: "NO" });

    const coCons = await sql<{ conname: string; contype: string }>`
      SELECT c.conname, c.contype::text
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = ${companyModel.physicalSchema} AND t.relname = ${companyModel.physicalTable}
    `.execute(db);
    expect(coCons.rows).toContainEqual({
      conname: fkCompanyConstraintName(companyModel.id),
      contype: "f",
    });

    const coIdxs = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = ${companyModel.physicalSchema} AND tablename = ${companyModel.physicalTable}
    `.execute(db);
    expect(coIdxs.rows.map((r) => r.indexname)).toContain(ixCompanyIndexName(companyModel.id));

    expect((await verifyModel(db, sharedModel.id)).clean).toBe(true);
    expect((await verifyModel(db, companyModel.id)).clean).toBe(true);
  });

  it("C03: composite UNIQUE (company_id, col) allows same value across companies and rejects within one", async () => {
    const sharedModel = await meta.createModel(appId, {
      apiName: "global_tag",
      label: "Global Tag",
      scope: "shared",
      fields: [{ apiName: "slug", label: "Slug", type: "text", required: true, unique: true }],
    });
    const sharedCol = sharedModel.fields[0]?.physicalColumn as string;

    await sql
      .raw(
        `INSERT INTO "${sharedModel.physicalSchema}"."${sharedModel.physicalTable}" ("${sharedCol}") VALUES ('vip')`,
      )
      .execute(db);
    await expect(
      sql
        .raw(
          `INSERT INTO "${sharedModel.physicalSchema}"."${sharedModel.physicalTable}" ("${sharedCol}") VALUES ('vip')`,
        )
        .execute(db),
    ).rejects.toThrow();

    const coModel = await meta.createModel(appId, {
      apiName: "voucher",
      label: "Voucher",
      scope: "company",
      fields: [{ apiName: "ref", label: "Ref", type: "text", required: true, unique: true }],
    });
    const coCol = coModel.fields[0]?.physicalColumn as string;

    await db.executeQuery(
      sql`INSERT INTO ${sql.id(coModel.physicalSchema)}.${sql.id(coModel.physicalTable)} (company_id, ${sql.id(coCol)}) VALUES (${companyAId}::uuid, 'V-001')`.compile(
        db,
      ),
    );
    // Raw SQL helper using parameterized query:
    await db.executeQuery(
      sql`INSERT INTO ${sql.id(coModel.physicalSchema)}.${sql.id(coModel.physicalTable)} (company_id, ${sql.id(coCol)}) VALUES (${companyBId}::uuid, 'V-001')`.compile(
        db,
      ),
    );
    await expect(
      db.executeQuery(
        sql`INSERT INTO ${sql.id(coModel.physicalSchema)}.${sql.id(coModel.physicalTable)} (company_id, ${sql.id(coCol)}) VALUES (${companyAId}::uuid, 'V-001')`.compile(
          db,
        ),
      ),
    ).rejects.toThrow();
  });

  it("C04: shared model cannot reference company model; company->shared and company->company succeed", async () => {
    const sharedTarget = await meta.createModel(appId, {
      apiName: "uom",
      label: "UoM",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    const companyTarget = await meta.createModel(appId, {
      apiName: "partner",
      label: "Partner",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    const badRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: "shared_ref_co",
        label: "Shared Ref Co",
        scope: "shared",
        fields: [
          {
            apiName: "partner_id",
            label: "Partner",
            type: "many_to_one",
            config: { targetModelId: companyTarget.id, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().error.code).toBe("SHARED_REFERENCES_COMPANY_MODEL");

    const coToShared = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: "co_ref_shared",
        label: "Co Ref Shared",
        scope: "company",
        fields: [
          {
            apiName: "uom_id",
            label: "UoM",
            type: "many_to_one",
            config: { targetModelId: sharedTarget.id, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(coToShared.statusCode).toBe(201);

    const coToCo = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: "co_ref_co",
        label: "Co Ref Co",
        scope: "company",
        fields: [
          {
            apiName: "partner_id",
            label: "Partner",
            type: "many_to_one",
            config: { targetModelId: companyTarget.id, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(coToCo.statusCode).toBe(201);
  });

  it("C13: verifier detects missing company_id, FK, index, or tampered single-column unique on company model", async () => {
    const m = await meta.createModel(appId, {
      apiName: "tamper_co",
      label: "Tamper Co",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", unique: true }],
    });
    const fieldId = m.fields[0]?.id as string;
    const colName = physicalColumnName(fieldId);
    const uqName = uqConstraintName(fieldId);
    const tbl = sql`${sql.id(m.physicalSchema)}.${sql.id(m.physicalTable)}`;

    // 1. Replace composite unique with global single-column unique
    await sql`ALTER TABLE ${tbl} DROP CONSTRAINT ${sql.id(uqName)}`.execute(db);
    await sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${sql.id(uqName)} UNIQUE (${sql.id(colName)})`.execute(
      db,
    );
    const r1 = await verifyModel(db, m.id);
    expect(r1.clean).toBe(false);
    expect(r1.discrepancies.some((d) => d.kind === "unique_scope_mismatch")).toBe(true);

    // 2. Drop company index and FK and column
    await sql`DROP INDEX ${sql.id(m.physicalSchema)}.${sql.id(ixCompanyIndexName(m.id))}`.execute(
      db,
    );
    await sql`ALTER TABLE ${tbl} DROP CONSTRAINT ${sql.id(fkCompanyConstraintName(m.id))}`.execute(
      db,
    );
    await sql`ALTER TABLE ${tbl} DROP COLUMN company_id`.execute(db);
    const r2 = await verifyModel(db, m.id);
    expect(r2.clean).toBe(false);
    expect(
      r2.discrepancies.some((d) => d.target === "company_id" && d.kind === "missing_column"),
    ).toBe(true);
    expect(r2.discrepancies.some((d) => d.kind === "missing_fk_constraint")).toBe(true);
    expect(r2.discrepancies.some((d) => d.kind === "missing_fk_index")).toBe(true);
  });
});
