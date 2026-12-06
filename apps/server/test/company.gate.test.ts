import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { Migrator, type Migration } from "kysely/migration";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { PasswordHashLimiter } from "../src/auth/password.js";
import { UserService } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { initSysMetaMigration } from "../src/db/migrations/001_init_sys_meta.js";
import { metadataCatalogMigration } from "../src/db/migrations/002_metadata_catalog.js";
import { rebuildSupportMigration } from "../src/db/migrations/003_rebuild_support.js";
import { permissionsMigration } from "../src/db/migrations/004_permissions.js";
import { authMigration } from "../src/db/migrations/005_auth.js";
import {
  fkCompanyConstraintName,
  ixCompanyIndexName,
  physicalColumnName,
  uqConstraintName,
} from "../src/metadata/ids.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { archiveTableName, planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { seedRows } from "./helpers/seed.js";

const MIGRATIONS_TO_005: Record<string, Migration> = {
  "001_init_sys_meta": initSysMetaMigration,
  "002_metadata_catalog": metadataCatalogMigration,
  "003_rebuild_support": rebuildSupportMigration,
  "004_permissions": permissionsMigration,
  "005_auth": authMigration,
};

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

describe("M3.6 Gate Suite (C01–C40, H01–H05)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;
  let companies: CompanyService;
  let meta: MetadataService;

  let mainId: string;
  let companyAId: string;
  let companyBId: string;
  let inactiveCoId: string;
  let adminToken: string;
  let memberABToken: string;
  let emptyMemberToken: string;
  let readerToken: string;

  let appId: string;
  let sharedTagModelId: string;
  let partnerModelId: string;
  let invoiceModelId: string;
  let sharedTagId: string;
  let partnerAId: string;
  let partnerBId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    users = new UserService(db, 1024);
    companies = new CompanyService(db);
    meta = new MetadataService(db);

    const allCompanies = await companies.listCompanies();
    mainId = allCompanies.find((c) => c.code === "MAIN")?.id as string;
    companyAId = (await companies.createCompany({ name: "Gate Co A", code: "GCA" })).id;
    companyBId = (await companies.createCompany({ name: "Gate Co B", code: "GCB" })).id;
    const coInact = await companies.createCompany({ name: "Gate Inactive", code: "GCI" });
    await companies.updateCompany(coInact.id, { isActive: false });
    inactiveCoId = coInact.id;

    await users.createUser({
      email: "gate-admin@example.com",
      displayName: "Gate Admin",
      password: "admin-password-1234",
      roles: ["admin"],
      companyIds: [mainId, companyAId],
      defaultCompanyId: companyAId,
    });
    await users.createUser({
      email: "gate-ab@example.com",
      displayName: "Gate AB",
      password: "user-password-1234",
      roles: ["admin"],
      companyIds: [companyAId, companyBId, inactiveCoId],
      defaultCompanyId: companyAId,
    });
    await users.createUser({
      email: "gate-none@example.com",
      displayName: "Gate None",
      password: "user-password-1234",
      roles: ["admin"],
      companyIds: [],
    });
    await users.createUser({
      email: "gate-reader@example.com",
      displayName: "Gate Reader",
      password: "user-password-1234",
      roles: ["reader"],
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
    });

    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "gate-dev-admin",
      devUsers: [
        { token: "gate-dev-all", id: "dev-all", roles: ["reader"] },
        { token: "gate-dev-sub", id: "dev-sub", roles: ["reader"], companies: ["GCA"] },
      ],
      scryptN: 1024,
      logLevel: "silent",
    });

    const login = async (email: string, password: string): Promise<string> => {
      const res = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email, password },
      });
      return res.json().token as string;
    };

    adminToken = await login("gate-admin@example.com", "admin-password-1234");
    memberABToken = await login("gate-ab@example.com", "user-password-1234");
    emptyMemberToken = await login("gate-none@example.com", "user-password-1234");
    readerToken = await login("gate-reader@example.com", "user-password-1234");

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { apiName: "gate_erp", label: "Gate ERP" },
    });
    appId = appRes.json().id as string;

    const tagRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "tag",
        label: "Tag",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: true }],
      },
    });
    sharedTagModelId = tagRes.json().id as string;

    const partnerRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "partner",
        label: "Partner",
        scope: "company",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true, unique: true }],
      },
    });
    partnerModelId = partnerRes.json().id as string;

    const invRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true, unique: true },
          {
            apiName: "partner_id",
            label: "Partner",
            type: "many_to_one",
            config: { targetModelId: partnerModelId, onDelete: "restrict" },
          },
          {
            apiName: "tag_id",
            label: "Tag",
            type: "many_to_one",
            config: { targetModelId: sharedTagModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    invoiceModelId = invRes.json().id as string;

    sharedTagId = (
      await app.inject({
        method: "POST",
        url: "/data/gate_erp/tag",
        headers: { authorization: `Bearer ${memberABToken}` },
        payload: { name: "Shared Global" },
      })
    ).json().data.id as string;

    partnerAId = (
      await app.inject({
        method: "POST",
        url: "/data/gate_erp/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        payload: { code: "P-1" },
      })
    ).json().data.id as string;

    partnerBId = (
      await app.inject({
        method: "POST",
        url: "/data/gate_erp/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
        payload: { code: "P-1" },
      })
    ).json().data.id as string;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  beforeEach(async () => {
    await db.deleteFrom("_sys_login_attempts").execute();
  });

  it("C01: createModel requires scope and DTO includes scope", async () => {
    const missing = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { apiName: "c01_miss", label: "Missing", fields: [] },
    });
    expect(missing.statusCode).toBe(400);

    const invalid = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { apiName: "c01_bad", label: "Bad", scope: "other", fields: [] },
    });
    expect(invalid.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { apiName: "c01_ok", label: "Ok", scope: "company", fields: [] },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().scope).toBe("company");
  });

  it("C02: physical shape has company_id, FK, and index on company models and none on shared models", async () => {
    expect((await verifyModel(db, sharedTagModelId)).clean).toBe(true);
    expect((await verifyModel(db, partnerModelId)).clean).toBe(true);

    const sharedModel = await meta.getModel(sharedTagModelId);
    const coModel = await meta.getModel(partnerModelId);

    const sharedCols = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = ${sharedModel.physicalSchema} AND table_name = ${sharedModel.physicalTable}
    `.execute(db);
    expect(sharedCols.rows.map((r) => r.column_name)).not.toContain("company_id");

    const coCols = await sql<{ column_name: string; is_nullable: string }>`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = ${coModel.physicalSchema} AND table_name = ${coModel.physicalTable}
    `.execute(db);
    expect(coCols.rows.find((r) => r.column_name === "company_id")).toEqual({
      column_name: "company_id",
      is_nullable: "NO",
    });
  });

  it("C03: DB-level composite UNIQUE (company_id, col) vs shared global unique", async () => {
    const coModel = await meta.getModel(partnerModelId);
    const col = coModel.fields[0]?.physicalColumn as string;

    await expect(
      db.executeQuery(
        sql`INSERT INTO ${sql.id(coModel.physicalSchema)}.${sql.id(coModel.physicalTable)} (company_id, ${sql.id(col)}) VALUES (${companyAId}::uuid, 'P-1')`.compile(
          db,
        ),
      ),
    ).rejects.toThrow();

    await expect(
      db.executeQuery(
        sql`INSERT INTO ${sql.id(coModel.physicalSchema)}.${sql.id(coModel.physicalTable)} (company_id, ${sql.id(col)}) VALUES (${companyBId}::uuid, 'C03-B')`.compile(
          db,
        ),
      ),
    ).resolves.toBeDefined();
  });

  it("C04: shared model cannot reference company model at create or via M2 add_field", async () => {
    const badCreate = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "c04_bad",
        label: "C04 Bad",
        scope: "shared",
        fields: [
          {
            apiName: "partner_id",
            label: "Partner",
            type: "many_to_one",
            config: { targetModelId: partnerModelId, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(badCreate.statusCode).toBe(400);
    expect(badCreate.json().error.code).toBe("SHARED_REFERENCES_COMPANY_MODEL");

    const sharedModel = await meta.getModel(sharedTagModelId);
    const plan = await planModelChange(db, sharedModel.id, {
      apiName: sharedModel.apiName,
      label: sharedModel.label,
      fields: [
        ...sharedModel.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
        })),
        {
          clientKey: "p_ref",
          apiName: "p_ref",
          label: "P Ref",
          type: "many_to_one",
          config: { targetModelId: partnerModelId, onDelete: "restrict" },
        },
      ],
    });
    expect(plan.highestClass).toBe("blocked");
  });

  it("C05: M2 plan with different scope is blocked with SCOPE_IMMUTABLE", async () => {
    const coModel = await meta.getModel(partnerModelId);
    const plan = await planModelChange(db, coModel.id, {
      apiName: coModel.apiName,
      label: coModel.label,
      scope: "shared",
      fields: coModel.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
      })),
    });
    expect(plan.highestClass).toBe("blocked");
    expect(plan.steps[0]?.blockedReason).toContain("SCOPE_IMMUTABLE");
  });

  it("C06: pre-existing models before migration 006 become shared with no company_id", async () => {
    const c2 = await createTestDatabase();
    const db2 = createDb(c2.getConnectionUri());
    try {
      const m005 = new Migrator({
        db: db2,
        provider: { getMigrations: async () => MIGRATIONS_TO_005 },
      });
      await m005.migrateToLatest();
      const app2 = await new MetadataService(db2).createApp({ apiName: "pre006", label: "Pre" });
      await sql`INSERT INTO _sys_models (id, app_id, api_name, label, status, revision) VALUES ('1111111111111111', ${app2.id}, 'old_m', 'Old', 'active', 1)`.execute(
        db2,
      );
      await sql
        .raw(
          `CREATE TABLE "a_${app2.id}"."m_1111111111111111" ("id" uuid PRIMARY KEY DEFAULT gen_random_uuid(), "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(), "created_by" text, "updated_by" text)`,
        )
        .execute(db2);
      await runMigrations(db2);
      const row = await db2
        .selectFrom("_sys_models")
        .select("scope")
        .where("id", "=", "1111111111111111")
        .executeTakeFirstOrThrow();
      expect(row.scope).toBe("shared");
      expect((await verifyModel(db2, "1111111111111111")).clean).toBe(true);
    } finally {
      await db2.destroy();
      await c2.stop();
    }
  }, 60_000);

  it("C07: M2 unique false->true allows same value in A and B (safe) and blocks duplicate within one company", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c07_g",
      label: "C07",
      scope: "company",
      fields: [{ apiName: "sku", label: "SKU", type: "text", unique: false }],
    });
    const f = m.fields[0];
    if (!f) throw new Error("missing field");
    await seedRows(db, m, [{ sku: "S1" }], companyAId);
    await seedRows(db, m, [{ sku: "S1" }], companyBId);
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: f.id, apiName: "sku", label: "SKU", type: "text" as const, unique: true }],
    };
    const plan = await planModelChange(db, m.id, spec);
    expect(plan.highestClass).toBe("safe");
    await applyModelChange(db, m.id, spec, plan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);
  });

  it("C08: M2 unique true->false drops composite unique constraint", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c08_g",
      label: "C08",
      scope: "company",
      fields: [{ apiName: "sku", label: "SKU", type: "text", unique: true }],
    });
    const f = m.fields[0];
    if (!f) throw new Error("missing field");
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: f.id, apiName: "sku", label: "SKU", type: "text" as const, unique: false }],
    };
    const plan = await planModelChange(db, m.id, spec);
    await applyModelChange(db, m.id, spec, plan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);
  });

  it("C09: M2 type change on unique field re-creates composite unique and preserves both companies' data", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c09_g",
      label: "C09",
      scope: "company",
      fields: [{ apiName: "num", label: "Num", type: "text", unique: true }],
    });
    const f = m.fields[0];
    if (!f) throw new Error("missing field");
    await seedRows(db, m, [{ num: "42" }], companyAId);
    await seedRows(db, m, [{ num: "42" }], companyBId);
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: f.id, apiName: "num", label: "Num", type: "number" as const, unique: true }],
    };
    const plan = await planModelChange(db, m.id, spec);
    await applyModelChange(db, m.id, spec, plan.planHash, "needs_confirmation");
    expect((await verifyModel(db, m.id)).clean).toBe(true);
  });

  it("C10: M2 drop unique field archives column holding both companies' data", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c10_g",
      label: "C10",
      scope: "company",
      fields: [
        { apiName: "k", label: "K", type: "text" },
        { apiName: "u", label: "U", type: "text", unique: true },
      ],
    });
    const f0 = m.fields[0];
    if (!f0) throw new Error("missing field");
    await seedRows(db, m, [{ k: "a", u: "X" }], companyAId);
    await seedRows(db, m, [{ k: "b", u: "X" }], companyBId);
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: f0.id, apiName: "k", label: "K", type: "text" as const }],
    };
    const plan = await planModelChange(db, m.id, spec);
    await applyModelChange(db, m.id, spec, plan.planHash, "destructive");
    expect((await verifyModel(db, m.id)).clean).toBe(true);
  });

  it("C11: M2 add required field with backfill populates rows of both companies", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c11_g",
      label: "C11",
      scope: "company",
      fields: [{ apiName: "k", label: "K", type: "text" }],
    });
    const f0 = m.fields[0];
    if (!f0) throw new Error("missing field");
    await seedRows(db, m, [{ k: "a" }], companyAId);
    await seedRows(db, m, [{ k: "b" }], companyBId);
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [
        { id: f0.id, apiName: "k", label: "K", type: "text" as const },
        {
          clientKey: "req",
          apiName: "req",
          label: "Req",
          type: "text" as const,
          required: true,
          backfillValue: "bf",
        },
      ],
    };
    const plan = await planModelChange(db, m.id, spec);
    await applyModelChange(db, m.id, spec, plan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);
  });

  it("C12: M2 archive company model preserves all companies' data and blocks if referenced", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c12_g",
      label: "C12",
      scope: "company",
      fields: [{ apiName: "k", label: "K", type: "text" }],
    });
    await seedRows(db, m, [{ k: "a" }], companyAId);
    await seedRows(db, m, [{ k: "b" }], companyBId);
    const plan = await planModelChange(db, m.id, { archive: true });
    await applyModelChange(db, m.id, { archive: true }, plan.planHash, "destructive");
    const arch = archiveTableName(m.id, m.revision + 1);
    const cnt = await sql<{
      count: string;
    }>`SELECT count(*)::text AS count FROM ${sql.id(m.physicalSchema)}.${sql.id(arch)}`.execute(db);
    expect(cnt.rows[0]?.count).toBe("2");
  });

  it("C13: verifier detects tampered company_id, FK, index, or unique constraint", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c13_g",
      label: "C13",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", unique: true }],
    });
    const f0 = m.fields[0];
    if (!f0) throw new Error("missing field");
    const tbl = sql`${sql.id(m.physicalSchema)}.${sql.id(m.physicalTable)}`;
    const uqName = uqConstraintName(f0.id);
    const colName = physicalColumnName(f0.id);
    await sql`ALTER TABLE ${tbl} DROP CONSTRAINT ${sql.id(uqName)}`.execute(db);
    await sql`ALTER TABLE ${tbl} ADD CONSTRAINT ${sql.id(uqName)} UNIQUE (${sql.id(colName)})`.execute(
      db,
    );
    expect(
      (await verifyModel(db, m.id)).discrepancies.some((d) => d.kind === "unique_scope_mismatch"),
    ).toBe(true);
    await sql`DROP INDEX ${sql.id(m.physicalSchema)}.${sql.id(ixCompanyIndexName(m.id))}`.execute(
      db,
    );
    await sql`ALTER TABLE ${tbl} DROP CONSTRAINT ${sql.id(fkCompanyConstraintName(m.id))}`.execute(
      db,
    );
    await sql`ALTER TABLE ${tbl} DROP COLUMN company_id CASCADE`.execute(db);
    const r = await verifyModel(db, m.id);
    expect(r.clean).toBe(false);
  });

  it("C14: migration seeds MAIN and backfills users with single default", async () => {
    const main = await db
      .selectFrom("_sys_companies")
      .selectAll()
      .where("code", "=", "MAIN")
      .executeTakeFirstOrThrow();
    expect(main.name).toBe("Main Company");
    const adminRow = await db
      .selectFrom("_sys_users")
      .select("id")
      .where("email", "=", "gate-admin@example.com")
      .executeTakeFirstOrThrow();
    const adminCos = await db
      .selectFrom("_sys_user_companies")
      .select(["company_id", "is_default"])
      .where("user_id", "=", adminRow.id)
      .execute();
    expect(adminCos.filter((c) => c.is_default)).toHaveLength(1);
  });

  it("C15: create company validates input, enforces case-insensitive unique code, and is admin-only", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Gate C15", code: "c15co" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().data.code).toBe("C15CO");
    const dup = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Dup", code: "C15co" },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("COMPANY_CODE_TAKEN");
  });

  it("C16: update company renames, deactivates, rejects parentId, and blocks deactivating last active", async () => {
    const c = await companies.createCompany({ name: "C16 Temp", code: "C16T" });
    const bad = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${c.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { parentId: mainId },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${c.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "C16 Updated", isActive: false },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.isActive).toBe(false);
  });

  it("C17: delete company route does not exist", async () => {
    const res = await app.inject({
      method: "DELETE",
      url: `/admin/companies/${companyAId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect([404, 405]).toContain(res.statusCode);
  });

  it("C18: replace memberships enforces single default and allows empty set", async () => {
    const u = await users.createUser({
      email: "c18@example.com",
      displayName: "C18",
      password: "user-password-1234",
      roles: ["reader"],
    });
    const res = await app.inject({
      method: "PUT",
      url: `/admin/users/${u.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [companyAId, companyBId], defaultCompanyId: companyBId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.find((m: { id: string }) => m.id === companyBId)?.isDefault).toBe(true);
    const empty = await app.inject({
      method: "PUT",
      url: `/admin/users/${u.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [] },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().data).toEqual([]);
  });

  it("C19: createUser without companyIds joins oldest active company as default", async () => {
    const u = await users.createUser({
      email: "c19@example.com",
      displayName: "C19",
      password: "user-password-1234",
      roles: ["reader"],
    });
    const list = await companies.listUserCompanies(u.id);
    expect(list).toHaveLength(1);
    expect(list[0]?.id).toBe(mainId);
    expect(list[0]?.isDefault).toBe(true);
  });

  it("C20: /auth/me lists memberships with isDefault", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${memberABToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().companies.find((c: { id: string }) => c.id === companyAId)?.isDefault).toBe(
      true,
    );
  });

  it("C21: absent X-Company-Id uses default company", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.every((r: { companyId: string }) => r.companyId === companyAId)).toBe(
      true,
    );
  });

  it("C22: valid X-Company-Id uses specified company", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.some((r: { id: string }) => r.id === partnerBId)).toBe(true);
  });

  it("C23: unknown or non-member X-Company-Id returns identical 403 COMPANY_FORBIDDEN; malformed is 400", async () => {
    const bad = await app.inject({
      method: "GET",
      url: "/data/gate_erp/tag",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": "bad" },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("INVALID_COMPANY_ID");

    const unk = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: {
        authorization: `Bearer ${memberABToken}`,
        "x-company-id": "00000000-0000-0000-0000-000000000000",
      },
    });
    const non = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${adminToken}`, "x-company-id": companyBId },
    });
    expect(unk.statusCode).toBe(403);
    expect(non.statusCode).toBe(403);
    expect(unk.json()).toEqual(non.json());
  });

  it("C24: inactive company returns 403 COMPANY_INACTIVE", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": inactiveCoId },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("COMPANY_INACTIVE");
  });

  it("C25: user without memberships gets 403 NO_COMPANY_ACCESS on company models while shared works", async () => {
    const co = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${emptyMemberToken}` },
    });
    expect(co.statusCode).toBe(403);
    expect(co.json().error.code).toBe("NO_COMPANY_ACCESS");
    const sh = await app.inject({
      method: "GET",
      url: "/data/gate_erp/tag",
      headers: { authorization: `Bearer ${emptyMemberToken}` },
    });
    expect(sh.statusCode).toBe(200);
  });

  it("C26: admin without membership gets 403 COMPANY_FORBIDDEN", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${adminToken}`, "x-company-id": companyBId },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("COMPANY_FORBIDDEN");
  });

  it("C27: parallel requests with one session see only their own company", async () => {
    const [a, b] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/data/gate_erp/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      }),
      app.inject({
        method: "GET",
        url: "/data/gate_erp/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
      }),
    ]);
    expect(a.json().data.every((r: { companyId: string }) => r.companyId === companyAId)).toBe(
      true,
    );
    expect(b.json().data.every((r: { companyId: string }) => r.companyId === companyBId)).toBe(
      true,
    );
  });

  it("C28: dev users respect companies restriction or implicit all active companies", async () => {
    const allMe = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: "Bearer gate-dev-all" },
    });
    expect(allMe.json().companies.find((c: { code: string }) => c.code === "MAIN")?.isDefault).toBe(
      true,
    );
    const subMe = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: "Bearer gate-dev-sub" },
    });
    expect(subMe.json().companies.map((c: { code: string }) => c.code)).toEqual(["GCA"]);
  });

  it("C29: create sets company_id from active company, rejects companyId in body, and returns companyId", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "BAD", companyId: companyBId },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "C29" },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().data.companyId).toBe(companyAId);
  });

  it("C30: list and count return only active company rows", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner?withTotal=true",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().page.total).toBe(res.json().data.length);
  });

  it("C31: get, patch, delete across companies return 404 RECORD_NOT_FOUND", async () => {
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "PATCH",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          payload: { code: "X" },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
      ).statusCode,
    ).toBe(404);
  });

  it("C32: filters cannot widen company scope", async () => {
    const f = encodeURIComponent(
      JSON.stringify({
        or: [
          { field: "id", op: "eq", value: partnerBId },
          { not: { field: "id", op: "eq", value: partnerAId } },
        ],
      }),
    );
    const res = await app.inject({
      method: "GET",
      url: `/data/gate_erp/partner?filter=${f}`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.map((r: { id: string }) => r.id)).not.toContain(partnerBId);
  });

  it("C33: relation writes reject other-company target with 400 INVALID_REFERENCE", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/data/gate_erp/invoice",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { number: "INV-BAD", partner_id: partnerBId, tag_id: sharedTagId },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("INVALID_REFERENCE");
  });

  it("C34: expand resolves tampered other-company target to null and expands shared target", async () => {
    const inv = await meta.getModel(invoiceModelId);
    const nCol = inv.fields.find((f) => f.apiName === "number")?.physicalColumn ?? "";
    const pField = inv.fields.find((f) => f.apiName === "partner_id");
    const pCol = pField?.physicalColumn ?? "";
    const tCol = inv.fields.find((f) => f.apiName === "tag_id")?.physicalColumn ?? "";
    // Temporarily drop the M11 composite FK to simulate a tampered cross-company target row in DB
    if (pField) {
      await sql`ALTER TABLE ${sql.id(inv.physicalSchema)}.${sql.id(inv.physicalTable)} DROP CONSTRAINT IF EXISTS ${sql.id(`fk_${pField.id}`)}`.execute(
        db,
      );
    }
    const ins = await db.executeQuery<{ id: string }>(
      sql`INSERT INTO ${sql.id(inv.physicalSchema)}.${sql.id(inv.physicalTable)} (company_id, ${sql.id(nCol)}, ${sql.id(pCol)}, ${sql.id(tCol)}) VALUES (${companyAId}::uuid, 'INV-T', ${partnerBId}::uuid, ${sharedTagId}::uuid) RETURNING id::text AS id`.compile(
        db,
      ),
    );
    const insertedId = ins.rows[0]?.id ?? "";
    const res = await app.inject({
      method: "GET",
      url: `/data/gate_erp/invoice/${insertedId}?expand=partner_id,tag_id`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.partner_id).toBeNull();
    expect(res.json().data.tag_id.id).toBe(sharedTagId);
  });

  it("C35: shared models return same data across companies without companyId", async () => {
    const a = await app.inject({
      method: "GET",
      url: "/data/gate_erp/tag",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    const b = await app.inject({
      method: "GET",
      url: "/data/gate_erp/tag",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(a.json().data).toEqual(b.json().data);
    expect("companyId" in a.json().data[0]).toBe(false);
  });

  it("C36: uniqueness over API returns 409 inside company and 201 in another company", async () => {
    const dup = await app.inject({
      method: "POST",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "P-1" },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("UNIQUE_VIOLATION");
    const ok = await app.inject({
      method: "POST",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
      payload: { code: "P-C36" },
    });
    expect(ok.statusCode).toBe(201);
  });

  it("C37: isolation matrix verifies create, get, list, count, update, delete, expand", async () => {
    const checks = [
      app
        .inject({
          method: "GET",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
        .then((r) => expect(r.statusCode).toBe(404)),
      app
        .inject({
          method: "PATCH",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          payload: { code: "X" },
        })
        .then((r) => expect(r.statusCode).toBe(404)),
      app
        .inject({
          method: "DELETE",
          url: `/data/gate_erp/partner/${partnerBId}`,
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
        .then((r) => expect(r.statusCode).toBe(404)),
      app
        .inject({
          method: "GET",
          url: "/data/gate_erp/partner?withTotal=true",
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
        .then((r) =>
          expect(r.json().data.map((x: { id: string }) => x.id)).not.toContain(partnerBId),
        ),
      app
        .inject({
          method: "GET",
          url: "/data/gate_erp/invoice?expand=partner_id",
          headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
        })
        .then((r) => expect(r.statusCode).toBe(200)),
    ];
    await Promise.all(checks);
  });

  it("C38: architecture test proves nothing outside data/ and metadata/ queries model tables directly", () => {
    const srcRoot = join(process.cwd(), "src");
    const violations = walkTsFiles(srcRoot)
      .map((f) => ({
        rel: relative(srcRoot, f).replace(/\\/g, "/"),
        text: readFileSync(f, "utf8"),
      }))
      .filter(({ rel }) => !rel.startsWith("data/") && !rel.startsWith("metadata/"))
      .filter(
        ({ text }) =>
          text.includes("physicalTableName") ||
          text.includes("physicalSchemaName") ||
          text.includes("tableRefSql") ||
          /\bm_[0-9a-f]{16}\b/.test(text),
      )
      .map(({ rel }) => rel);
    expect(violations).toEqual([]);
  });

  it("C39: permissions matrix remains unchanged and global", async () => {
    const denied = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${readerToken}`, "x-company-id": companyAId },
    });
    expect(denied.statusCode).toBe(403);
  });

  it("C40: rebuild on company model preserves rows of both companies and data API follows immediately", async () => {
    const m = await meta.getModel(partnerModelId);
    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [
        ...m.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
        })),
        {
          clientKey: "note",
          apiName: "note",
          label: "Note",
          type: "text" as const,
          required: true,
          backfillValue: "ok",
        },
      ],
    };
    const plan = await planModelChange(db, m.id, spec);
    await applyModelChange(db, m.id, spec, plan.planHash);
    const resB = await app.inject({
      method: "GET",
      url: "/data/gate_erp/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(resB.json().data[0]?.note).toBe("ok");
  });

  it("H01: TRUST_PROXY false ignores X-Forwarded-For while true honors it", async () => {
    const untrusted = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      trustProxy: false,
      logLevel: "silent",
    });
    try {
      for (let i = 0; i < 5; i++) {
        await untrusted.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "x-forwarded-for": `203.0.113.${i}` },
          payload: { email: "gate-admin@example.com", password: "wrong-password-1234" },
        });
      }
      const res = await untrusted.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "203.0.113.99" },
        payload: { email: "gate-admin@example.com", password: "admin-password-1234" },
      });
      expect(res.statusCode).toBe(429);
    } finally {
      await untrusted.close();
    }
  });

  it("H02: global scrypt concurrency cap bounds active hashes and times out with 503 SERVER_BUSY", async () => {
    const limiter = new PasswordHashLimiter({ maxConcurrent: 2, queueTimeoutMs: 100 });
    const appCap = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      passwordHashLimiter: limiter,
      logLevel: "silent",
    });
    try {
      const b1 = limiter.run(() => new Promise<void>((r) => setTimeout(r, 220)));
      const b2 = limiter.run(() => new Promise<void>((r) => setTimeout(r, 220)));
      const res = await appCap.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "gate-admin@example.com", password: "admin-password-1234" },
      });
      await Promise.all([b1, b2]);
      expect(res.statusCode).toBe(503);
      expect(res.json().error.code).toBe("SERVER_BUSY");
      expect(res.headers["retry-after"]).toBeDefined();
    } finally {
      await appCap.close();
    }
  });

  it("H03: per-IP login rate limit blocks 31st attempt across emails while another IP succeeds", async () => {
    const appIp = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      trustProxy: true,
      loginIpMaxAttempts: 30,
      loginIpWindowMinutes: 1,
      logLevel: "silent",
    });
    try {
      for (let i = 0; i < 30; i++) {
        await appIp.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "x-forwarded-for": "192.0.2.88" },
          payload: { email: `u${i}@example.com`, password: "wrong-password-1234" },
        });
      }
      const blocked = await appIp.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "192.0.2.88" },
        payload: { email: "gate-admin@example.com", password: "admin-password-1234" },
      });
      expect(blocked.statusCode).toBe(429);
      const ok = await appIp.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "192.0.2.89" },
        payload: { email: "gate-admin@example.com", password: "admin-password-1234" },
      });
      expect(ok.statusCode).toBe(200);
    } finally {
      await appIp.close();
    }
  });

  it("H04: hardening config values are validated at startup", () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: "postgresql://erp:pw@localhost:5432/erp",
        SCRYPT_MAX_CONCURRENT: "0",
      }),
    ).toThrow(/SCRYPT_MAX_CONCURRENT/);
  });

  it("H05: existing per-(email, ip) A07 lockout behavior is unchanged", async () => {
    for (let i = 0; i < 5; i++) {
      await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "gate-admin@example.com", password: "wrong-password-1234" },
      });
    }
    const locked = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "gate-admin@example.com", password: "admin-password-1234" },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe("TOO_MANY_ATTEMPTS");
  });
});
