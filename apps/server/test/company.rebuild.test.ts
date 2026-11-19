import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { archiveTableName, planModelChange } from "../src/metadata/rebuild/planner.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { seedRows } from "./helpers/seed.js";

describe("Company M2 Rebuild Parity (C05, C07–C12)", () => {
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

    const createdApp = await meta.createApp({ apiName: "rebuild_co", label: "Rebuild Co" });
    appId = createdApp.id;

    companyAId = (await companies.createCompany({ name: "Company A", code: "RBA" })).id;
    companyBId = (await companies.createCompany({ name: "Company B", code: "RBB" })).id;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("C04 (M2 add_field): shared model cannot add a relation to a company model", async () => {
    const sharedModel = await meta.createModel(appId, {
      apiName: "shared_parent",
      label: "Shared Parent",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const companyModel = await meta.createModel(appId, {
      apiName: "company_target",
      label: "Company Target",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${sharedModel.id}/plan`,
      headers: ADMIN_HEADERS,
      payload: {
        apiName: sharedModel.apiName,
        label: sharedModel.label,
        fields: [
          {
            id: sharedModel.fields[0]?.id,
            apiName: "name",
            label: "Name",
            type: "text",
          },
          {
            clientKey: "co_ref",
            apiName: "co_ref",
            label: "Co Ref",
            type: "many_to_one",
            config: { targetModelId: companyModel.id, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(planRes.statusCode).toBe(200);
    expect(planRes.json().highestClass).toBe("blocked");

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${sharedModel.id}/apply`,
      headers: ADMIN_HEADERS,
      payload: {
        planHash: planRes.json().planHash,
        desiredSpec: {
          apiName: sharedModel.apiName,
          label: sharedModel.label,
          fields: [
            {
              id: sharedModel.fields[0]?.id,
              apiName: "name",
              label: "Name",
              type: "text",
            },
            {
              clientKey: "co_ref",
              apiName: "co_ref",
              label: "Co Ref",
              type: "many_to_one",
              config: { targetModelId: companyModel.id, onDelete: "restrict" },
            },
          ],
        },
      },
    });
    expect(applyRes.statusCode).toBe(400);
    expect(applyRes.json().error.code).toBe("SHARED_REFERENCES_COMPANY_MODEL");
  });

  it("C05: M2 plan with a different scope is blocked with SCOPE_IMMUTABLE", async () => {
    const m = await meta.createModel(appId, {
      apiName: "scope_locked",
      label: "Scope Locked",
      scope: "company",
      fields: [{ apiName: "title", label: "Title", type: "text" }],
    });

    const spec = {
      apiName: m.apiName,
      label: m.label,
      scope: "shared" as const,
      fields: [{ id: m.fields[0]?.id, apiName: "title", label: "Title", type: "text" as const }],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/plan`,
      headers: ADMIN_HEADERS,
      payload: spec,
    });
    expect(planRes.statusCode).toBe(200);
    expect(planRes.json().highestClass).toBe("blocked");
    expect(planRes.json().steps[0]?.blockedReason).toContain("SCOPE_IMMUTABLE");

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${m.id}/apply`,
      headers: ADMIN_HEADERS,
      payload: { planHash: planRes.json().planHash, desiredSpec: spec },
    });
    expect(applyRes.statusCode).toBe(400);
    expect(applyRes.json().error.code).toBe("SCOPE_IMMUTABLE");
  });

  it("C07: unique false->true allows same value in A and B (safe) and blocks duplicate inside one company", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c07_item",
      label: "C07 Item",
      scope: "company",
      fields: [{ apiName: "sku", label: "SKU", type: "text", unique: false }],
    });
    const skuField = m.fields[0];
    expect(skuField).toBeDefined();
    if (!skuField) return;

    await seedRows(db, m, [{ sku: "SAME-1" }], companyAId);
    await seedRows(db, m, [{ sku: "SAME-1" }], companyBId);

    const makeUniqueSpec = {
      apiName: m.apiName,
      label: m.label,
      fields: [
        { id: skuField.id, apiName: "sku", label: "SKU", type: "text" as const, unique: true },
      ],
    };

    const safePlan = await planModelChange(db, m.id, makeUniqueSpec);
    expect(safePlan.highestClass).toBe("safe");
    await applyModelChange(db, m.id, makeUniqueSpec, safePlan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);

    // Now test duplicate inside one company on another model
    const mDup = await meta.createModel(appId, {
      apiName: "c07_dup",
      label: "C07 Dup",
      scope: "company",
      fields: [{ apiName: "sku", label: "SKU", type: "text", unique: false }],
    });
    const fDup = mDup.fields[0];
    if (!fDup) return;
    await seedRows(db, mDup, [{ sku: "DUP-1" }, { sku: "DUP-1" }], companyAId);

    const blockedPlan = await planModelChange(db, mDup.id, {
      apiName: mDup.apiName,
      label: mDup.label,
      fields: [{ id: fDup.id, apiName: "sku", label: "SKU", type: "text", unique: true }],
    });
    expect(blockedPlan.highestClass).toBe("blocked");
  });

  it("C08: unique true->false removes composite constraint and verifier is clean", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c08_item",
      label: "C08 Item",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", unique: true }],
    });
    const codeField = m.fields[0];
    if (!codeField) return;

    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [
        { id: codeField.id, apiName: "code", label: "Code", type: "text" as const, unique: false },
      ],
    };
    const plan = await planModelChange(db, m.id, spec);
    expect(plan.highestClass).toBe("safe");
    await applyModelChange(db, m.id, spec, plan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);

    // Same code twice in company A is now allowed
    await seedRows(db, m, [{ code: "X1" }, { code: "X1" }], companyAId);
  });

  it("C09: type change on unique field re-creates composite unique, preserves both companies' data, verifier clean", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c09_item",
      label: "C09 Item",
      scope: "company",
      fields: [{ apiName: "num", label: "Num", type: "text", unique: true }],
    });
    const f = m.fields[0];
    if (!f) return;

    await seedRows(db, m, [{ num: "100" }], companyAId);
    await seedRows(db, m, [{ num: "100" }], companyBId);

    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: f.id, apiName: "num", label: "Num", type: "number" as const, unique: true }],
    };
    const plan = await planModelChange(db, m.id, spec);
    expect(plan.highestClass).toBe("needs_confirmation");
    await applyModelChange(db, m.id, spec, plan.planHash, "needs_confirmation");

    expect((await verifyModel(db, m.id)).clean).toBe(true);

    const rows = await sql<{ company_id: string; val: string }>`
      SELECT company_id::text, ${sql.id(f.physicalColumn)}::text AS val
      FROM ${sql.id(m.physicalSchema)}.${sql.id(m.physicalTable)}
    `.execute(db);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.map((r) => r.val)).toEqual(["100", "100"]);
  });

  it("C10: drop (archive) unique field removes constraint and preserves both companies' data in archived column", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c10_item",
      label: "C10 Item",
      scope: "company",
      fields: [
        { apiName: "name", label: "Name", type: "text" },
        { apiName: "badge", label: "Badge", type: "text", unique: true },
      ],
    });
    const nameField = m.fields[0];
    if (!nameField) return;

    await seedRows(db, m, [{ name: "A1", badge: "B-1" }], companyAId);
    await seedRows(db, m, [{ name: "B1", badge: "B-1" }], companyBId);

    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [{ id: nameField.id, apiName: "name", label: "Name", type: "text" as const }],
    };
    const plan = await planModelChange(db, m.id, spec);
    expect(plan.highestClass).toBe("destructive");
    await applyModelChange(db, m.id, spec, plan.planHash, "destructive");

    expect((await verifyModel(db, m.id)).clean).toBe(true);

    const archCol = `z_${m.fields[1]?.id}_2`;
    const archived = await sql<{ val: string }>`
      SELECT ${sql.id(archCol)} AS val
      FROM ${sql.id(m.physicalSchema)}.${sql.id(m.physicalTable)}
      ORDER BY company_id ASC
    `.execute(db);
    expect(archived.rows.map((r) => r.val)).toEqual(["B-1", "B-1"]);
  });

  it("C11: add required field with backfill backfills rows of both companies", async () => {
    const m = await meta.createModel(appId, {
      apiName: "c11_item",
      label: "C11 Item",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const nameField = m.fields[0];
    if (!nameField) return;

    await seedRows(db, m, [{ name: "Row A" }], companyAId);
    await seedRows(db, m, [{ name: "Row B" }], companyBId);

    const spec = {
      apiName: m.apiName,
      label: m.label,
      fields: [
        { id: nameField.id, apiName: "name", label: "Name", type: "text" as const },
        {
          clientKey: "status",
          apiName: "status",
          label: "Status",
          type: "text" as const,
          required: true,
          backfillValue: "open",
        },
      ],
    };
    const plan = await planModelChange(db, m.id, spec);
    expect(plan.highestClass).toBe("safe");
    const res = await applyModelChange(db, m.id, spec, plan.planHash);
    expect((await verifyModel(db, m.id)).clean).toBe(true);

    const statusCol = res.model.fields[1]?.physicalColumn as string;
    const rows = await sql<{ val: string }>`
      SELECT ${sql.id(statusCol)} AS val
      FROM ${sql.id(m.physicalSchema)}.${sql.id(m.physicalTable)}
    `.execute(db);
    expect(rows.rows.map((r) => r.val)).toEqual(["open", "open"]);
  });

  it("C12: archive company model preserves all companies' data and blocks if referenced", async () => {
    const target = await meta.createModel(appId, {
      apiName: "c12_target",
      label: "C12 Target",
      scope: "company",
      fields: [{ apiName: "name", label: "Name", type: "text" }],
    });
    const referrer = await meta.createModel(appId, {
      apiName: "c12_ref",
      label: "C12 Ref",
      scope: "company",
      fields: [
        {
          apiName: "target_id",
          label: "Target",
          type: "many_to_one",
          config: { targetModelId: target.id, onDelete: "restrict" },
        },
      ],
    });

    await seedRows(db, target, [{ name: "T-A" }], companyAId);
    await seedRows(db, target, [{ name: "T-B" }], companyBId);

    // Blocked while referenced
    const blockedPlan = await planModelChange(db, target.id, { archive: true });
    expect(blockedPlan.highestClass).toBe("blocked");

    // Archive referrer first, then target
    const refArchPlan = await planModelChange(db, referrer.id, { archive: true });
    await applyModelChange(db, referrer.id, { archive: true }, refArchPlan.planHash, "destructive");

    const targetArchPlan = await planModelChange(db, target.id, { archive: true });
    expect(targetArchPlan.highestClass).toBe("destructive");
    await applyModelChange(
      db,
      target.id,
      { archive: true },
      targetArchPlan.planHash,
      "destructive",
    );

    const archivedTable = archiveTableName(target.id, target.revision + 1);
    const rows = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM ${sql.id(target.physicalSchema)}.${sql.id(archivedTable)}
    `.execute(db);
    expect(rows.rows[0]?.count).toBe("2");
  });
});
