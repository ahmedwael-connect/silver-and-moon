import {
  API_PREFIXES,
  AggregateResultSchema,
  DashboardDtoSchema,
  DashboardListResponseSchema,
  ModelIndexDtoSchema,
  ModelIndexListResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { CompiledQuery, sql } from "kysely";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75k-admin-01";
const ANALYST_TOKEN = "test-only-dev-api-token-m75k-analyst-02";
const OTHER_CO_TOKEN = "test-only-dev-api-token-m75k-otherco-03";
const NO_READ_TOKEN = "test-only-dev-api-token-m75k-noread-04";

const ANALYST_USER_ID = "75b00001-1111-4111-8111-111111111111";
const OTHER_CO_USER_ID = "75b00002-2222-4222-8222-222222222222";
const NO_READ_USER_ID = "75b00003-3333-4333-8333-333333333333";

describe("M7.5k User-Defined Indexes, Aggregates & Dashboards (D99-D106)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let invoiceModelId = "";
  let invoiceRevision = 1;
  let codeFieldId = "";
  let statusFieldId = "";
  let amountFieldId = "";
  let qtyFieldId = "";
  let issuedDateFieldId = "";
  let issuedAtFieldId = "";
  let notesFieldId = "";

  const appApiName = "m75k_sales";
  const modelApiName = "invoice";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          token: ANALYST_TOKEN,
          id: ANALYST_USER_ID,
          roles: ["analyst_75k"],
          companies: ["CO_A_75K"],
        },
        {
          token: OTHER_CO_TOKEN,
          id: OTHER_CO_USER_ID,
          roles: ["analyst_75k"],
          companies: ["CO_B_75K"],
        },
        {
          token: NO_READ_TOKEN,
          id: NO_READ_USER_ID,
          roles: ["restricted_75k"],
          companies: ["CO_A_75K"],
        },
      ],
    });

    const coA = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "CO_A_75K", name: "Company A 75k" },
    });
    expect(coA.statusCode).toBe(201);
    companyAId = (coA.json() as { data: { id: string } }).data.id;

    const coB = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "CO_B_75K", name: "Company B 75k" },
    });
    expect(coB.statusCode).toBe(201);
    companyBId = (coB.json() as { data: { id: string } }).data.id;

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "Sales 75k" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "paid", label: "Paid" },
                { value: "void", label: "Void" },
              ],
            },
          },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
          { apiName: "qty", label: "Quantity", type: "number", required: true },
          { apiName: "issued_date", label: "Issued Date", type: "date", required: true },
          { apiName: "issued_at", label: "Issued At", type: "datetime", required: false },
          { apiName: "notes", label: "Notes", type: "text", required: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const createdModel = modelRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    invoiceModelId = createdModel.id;
    invoiceRevision = createdModel.revision;
    for (const f of createdModel.fields) {
      if (f.apiName === "code") codeFieldId = f.id;
      if (f.apiName === "status") statusFieldId = f.id;
      if (f.apiName === "amount") amountFieldId = f.id;
      if (f.apiName === "qty") qtyFieldId = f.id;
      if (f.apiName === "issued_date") issuedDateFieldId = f.id;
      if (f.apiName === "issued_at") issuedAtFieldId = f.id;
      if (f.apiName === "notes") notesFieldId = f.id;
    }

    // Enable softDelete on the invoice model so archived filtering can be tested
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${invoiceModelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: invoiceRevision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);
    invoiceRevision = (settingsRes.json() as { revision: number }).revision;

    // Grant permissions
    const permAnalyst = await app.inject({
      method: "PUT",
      url: "/admin/roles/analyst_75k/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        permissions: [
          {
            modelId: invoiceModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(permAnalyst.statusCode).toBe(200);

    const permRestricted = await app.inject({
      method: "PUT",
      url: "/admin/roles/restricted_75k/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        permissions: [
          {
            modelId: invoiceModelId,
            canRead: false,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(permRestricted.statusCode).toBe(200);

    // Seed records in Company A
    const seedA = [
      {
        code: "INV-001",
        status: "paid",
        amount: "100.50",
        qty: 2,
        issued_date: "2026-01-15",
        issued_at: "2026-01-15T23:30:00.000Z",
        notes: "alpha",
      },
      {
        code: "INV-002",
        status: "paid",
        amount: "200.25",
        qty: 3,
        issued_date: "2026-01-20",
        issued_at: "2026-01-20T10:00:00.000Z",
        notes: "beta",
      },
      {
        code: "INV-003",
        status: "draft",
        amount: "50.00",
        qty: 1,
        issued_date: "2026-02-05",
        issued_at: "2026-02-05T12:00:00.000Z",
        notes: "gamma",
      },
      {
        code: "INV-004",
        status: "void",
        amount: "999.99",
        qty: 10,
        issued_date: "2026-02-10",
        issued_at: "2026-02-10T08:00:00.000Z",
        notes: "archived_row",
      },
    ];

    const createdIdsA: string[] = [];
    for (const row of seedA) {
      const r = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: {
          authorization: `Bearer ${ADMIN_TOKEN}`,
          "x-company-id": companyAId,
        },
        payload: row,
      });
      expect(r.statusCode).toBe(201);
      createdIdsA.push((r.json() as { data: { id: string } }).data.id);
    }

    // Archive INV-004
    const archiveRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${createdIdsA[3]}/archive`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(archiveRes.statusCode).toBe(200);

    // Seed a record in Company B
    const rB = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyBId,
      },
      payload: {
        code: "INV-001", // same code allowed in Company B!
        status: "paid",
        amount: "5000.00",
        qty: 50,
        issued_date: "2026-01-15",
        issued_at: "2026-01-15T12:00:00.000Z",
        notes: "company_b_only",
      },
    });
    expect(rB.statusCode).toBe(201);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D99: User-defined index CRUD, company_id prefix, verifyModel drift detection & cleanup on field archive", async () => {
    // Create composite unique index on (status, code)
    const createRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        name: "idx_status_code",
        fieldIds: [statusFieldId, codeFieldId],
        isUnique: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = ModelIndexDtoSchema.parse(createRes.json());
    expect(created.name).toBe("idx_status_code");
    expect(created.fieldApiNames).toEqual(["status", "code"]);
    expect(created.isUnique).toBe(true);

    // List indexes
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listed = ModelIndexListResponseSchema.parse(listRes.json());
    expect(listed.indexes).toHaveLength(1);

    // Verify pg_indexes has ixu_<id> with company_id prefix
    const physicalName = `ixu_${created.id}`;
    const pgIdx = await db.executeQuery<{ indexdef: string }>(
      CompiledQuery.raw(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND tablename = $2 AND indexname = $3`,
        [`a_${appId}`, `m_${invoiceModelId}`, physicalName],
      ),
    );
    expect(pgIdx.rows).toHaveLength(1);
    expect(pgIdx.rows[0]?.indexdef).toContain("UNIQUE INDEX");
    expect(pgIdx.rows[0]?.indexdef).toContain("company_id");

    // verifyModel should be clean
    const verifyClean = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}/verify`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(verifyClean.statusCode).toBe(200);
    expect((verifyClean.json() as { clean: boolean }).clean).toBe(true);

    // Drop the physical index manually to verify missing_user_index drift detection
    await sql`DROP INDEX ${sql.id(`a_${appId}`, physicalName)}`.execute(db);
    const verifyDrift = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}/verify`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(verifyDrift.statusCode).toBe(200);
    const driftJson = verifyDrift.json() as {
      clean: boolean;
      discrepancies: Array<{ kind: string; target: string }>;
    };
    expect(driftJson.clean).toBe(false);
    expect(driftJson.discrepancies.some((d) => d.kind === "missing_user_index")).toBe(true);

    // Delete via API (idempotent DROP INDEX IF EXISTS + deletes _sys_indexes)
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/models/${invoiceModelId}/indexes/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);

    // Create an index on `notes` and then archive `notes` field via plan/apply -> index auto-cleaned
    const notesIdxRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "idx_notes", fieldIds: [notesFieldId], isUnique: false },
    });
    expect(notesIdxRes.statusCode).toBe(201);

    const desiredWithoutNotes = {
      apiName: modelApiName,
      label: "Invoice",
      fields: [
        {
          id: codeFieldId,
          apiName: "code",
          label: "Code",
          type: "text",
          required: true,
          unique: false,
          config: {},
        },
        {
          id: statusFieldId,
          apiName: "status",
          label: "Status",
          type: "select",
          required: true,
          unique: false,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "paid", label: "Paid" },
              { value: "void", label: "Void" },
            ],
          },
        },
        {
          id: amountFieldId,
          apiName: "amount",
          label: "Amount",
          type: "decimal",
          required: true,
          unique: false,
          config: { precision: 12, scale: 2 },
        },
        {
          id: qtyFieldId,
          apiName: "qty",
          label: "Quantity",
          type: "number",
          required: true,
          unique: false,
          config: {},
        },
        {
          id: issuedDateFieldId,
          apiName: "issued_date",
          label: "Issued Date",
          type: "date",
          required: true,
          unique: false,
          config: {},
        },
        {
          id: issuedAtFieldId,
          apiName: "issued_at",
          label: "Issued At",
          type: "datetime",
          required: false,
          unique: false,
          config: {},
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/plan`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: desiredWithoutNotes,
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as {
      planHash: string;
      requiresAcknowledgement: boolean;
      steps: Array<{ op: string }>;
    };

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/apply`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        planHash: plan.planHash,
        acknowledge: "destructive",
        desiredSpec: desiredWithoutNotes,
      },
    });
    expect(applyRes.statusCode).toBe(200);

    const afterArchiveList = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(afterArchiveList.statusCode).toBe(200);
    expect((afterArchiveList.json() as { indexes: unknown[] }).indexes).toHaveLength(0);
  });

  it("D100: User-defined index validation, conflicts, and unique constraint enforcement across companies", async () => {
    const uniqRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "uq_invoice_code", fieldIds: [codeFieldId], isUnique: true },
    });
    expect(uniqRes.statusCode).toBe(201);

    // Duplicate index name -> 409 INDEX_NAME_TAKEN
    const dupNameRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "uq_invoice_code", fieldIds: [statusFieldId], isUnique: false },
    });
    expect(dupNameRes.statusCode).toBe(409);
    expect((dupNameRes.json() as { error: { code: string } }).error.code).toBe("INDEX_NAME_TAKEN");

    // Duplicate fieldIds -> 400 INVALID_INPUT
    const dupFieldsRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "bad_dup_fields", fieldIds: [codeFieldId, codeFieldId], isUnique: false },
    });
    expect(dupFieldsRes.statusCode).toBe(400);

    // Unknown fieldId -> 400 INVALID_INPUT
    const badFieldRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/indexes`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "bad_field", fieldIds: ["nonexistent_field"], isUnique: false },
    });
    expect(badFieldRes.statusCode).toBe(400);

    // Unknown index delete -> 404 INDEX_NOT_FOUND
    const delMissing = await app.inject({
      method: "DELETE",
      url: `/meta/models/${invoiceModelId}/indexes/missing_idx_id`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delMissing.statusCode).toBe(404);
    expect((delMissing.json() as { error: { code: string } }).error.code).toBe("INDEX_NOT_FOUND");

    // Inserting duplicate code in Company A fails with 409 UNIQUE_VIOLATION
    const dupInsert = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        code: "INV-001",
        status: "draft",
        amount: "10.00",
        qty: 1,
        issued_date: "2026-03-01",
      },
    });
    expect(dupInsert.statusCode).toBe(409);
    expect((dupInsert.json() as { error: { code: string } }).error.code).toBe("UNIQUE_VIOLATION");
  });

  it("D101: POST /data/:app/:model/aggregate computes count/sum/avg/min/max, decimal & date precision, and UTC dateBucket", async () => {
    // 1. Overall KPI metrics
    const kpiRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        metrics: [
          { fn: "count", alias: "total_count" },
          { fn: "sum", field: "amount", alias: "total_amount" },
          { fn: "sum", field: "qty", alias: "total_qty" },
          { fn: "min", field: "issued_date", alias: "first_date" },
          { fn: "max", field: "amount", alias: "max_amount" },
        ],
      },
    });
    expect(kpiRes.statusCode).toBe(200);
    const kpi = AggregateResultSchema.parse(kpiRes.json());
    expect(kpi.totalGroups).toBe(1);
    expect(kpi.rows[0]).toEqual({
      total_count: 3, // INV-004 is archived, Company B is excluded
      total_amount: "350.75", // exact decimal string!
      total_qty: 6,
      first_date: "2026-01-15",
      max_amount: "200.25",
    });

    // 2. Group by status
    const byStatusRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        groupBy: [{ field: "status" }],
        metrics: [
          { fn: "count", alias: "cnt" },
          { fn: "sum", field: "amount", alias: "sum_amt" },
        ],
        sort: [{ by: "sum_amt", dir: "desc" }],
      },
    });
    expect(byStatusRes.statusCode).toBe(200);
    const byStatus = AggregateResultSchema.parse(byStatusRes.json());
    expect(byStatus.rows).toEqual([
      { status: "paid", cnt: 2, sum_amt: "300.75" },
      { status: "draft", cnt: 1, sum_amt: "50.00" },
    ]);

    // 3. UTC dateBucket on datetime (2026-01-15T23:30:00Z stays in 2026-01-15 / 2026-01 in UTC)
    const byMonthRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        groupBy: [{ field: "issued_at", dateBucket: "month" }],
        metrics: [{ fn: "count", alias: "cnt" }],
        sort: [{ by: "issued_at", dir: "asc" }],
      },
    });
    expect(byMonthRes.statusCode).toBe(200);
    const byMonth = AggregateResultSchema.parse(byMonthRes.json());
    expect(byMonth.rows).toEqual([
      { issued_at: "2026-01", cnt: 2 },
      { issued_at: "2026-02", cnt: 1 },
    ]);
  });

  it("D102: POST /data/:app/:model/aggregate combines filter AST, archived modes, sort, and limit", async () => {
    // Filter status = 'paid'
    const filteredRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        filter: { field: "status", op: "eq", value: "paid" },
        metrics: [{ fn: "sum", field: "amount", alias: "paid_total" }],
      },
    });
    expect(filteredRes.statusCode).toBe(200);
    expect(
      (filteredRes.json() as { rows: Array<{ paid_total: string }> }).rows[0]?.paid_total,
    ).toBe("300.75");

    // Archived = "only" includes INV-004 (999.99)
    const archivedOnlyRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        archived: "only",
        metrics: [
          { fn: "count", alias: "cnt" },
          { fn: "sum", field: "amount", alias: "arch_total" },
        ],
      },
    });
    expect(archivedOnlyRes.statusCode).toBe(200);
    expect((archivedOnlyRes.json() as { rows: unknown[] }).rows[0]).toEqual({
      cnt: 1,
      arch_total: "999.99",
    });

    // Limit = 1 with 2 groups -> totalGroups = 2
    const limitedRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        groupBy: [{ field: "status" }],
        metrics: [{ fn: "count", alias: "cnt" }],
        limit: 1,
      },
    });
    expect(limitedRes.statusCode).toBe(200);
    const limited = AggregateResultSchema.parse(limitedRes.json());
    expect(limited.rows).toHaveLength(1);
    expect(limited.totalGroups).toBe(2);
  });

  it("D103: POST /data/:app/:model/aggregate enforces company isolation, permissions, and input validation", async () => {
    // Company B user sees only Company B's 5000.00
    const coBRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
      },
      payload: {
        metrics: [{ fn: "sum", field: "amount", alias: "total_amount" }],
      },
    });
    expect(coBRes.statusCode).toBe(200);
    expect((coBRes.json() as { rows: Array<{ total_amount: string }> }).rows[0]?.total_amount).toBe(
      "5000.00",
    );

    // Company B user requesting Company A -> 403 COMPANY_FORBIDDEN
    const crossCoRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        metrics: [{ fn: "count", alias: "cnt" }],
      },
    });
    expect(crossCoRes.statusCode).toBe(403);

    // User without read permission -> 403 PERMISSION_DENIED
    const noReadRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${NO_READ_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        metrics: [{ fn: "count", alias: "cnt" }],
      },
    });
    expect(noReadRes.statusCode).toBe(403);

    // Invalid dateBucket on text field -> 400 INVALID_QUERY
    const badBucketRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        groupBy: [{ field: "code", dateBucket: "month" }],
        metrics: [{ fn: "count", alias: "cnt" }],
      },
    });
    expect(badBucketRes.statusCode).toBe(400);

    // sum on text field -> 400 INVALID_QUERY
    const badSumRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: {
        authorization: `Bearer ${ANALYST_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        metrics: [{ fn: "sum", field: "code", alias: "bad" }],
      },
    });
    expect(badSumRes.statusCode).toBe(400);
  });

  it("D104: Admin Dashboard CRUD (/meta/dashboards*) with baseRevision conflict and duplicate name", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "sales_overview",
        label: "Sales Overview",
        description: "Key sales KPIs",
        allowedRoles: ["analyst_75k"],
        enabled: true,
        widgets: [
          {
            id: "w_kpi_1",
            type: "kpi",
            title: "Total Revenue",
            appApiName,
            modelApiName,
            metric: { fn: "sum", field: "amount", alias: "total_amount" },
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = DashboardDtoSchema.parse(createRes.json());
    expect(created.revision).toBe(1);

    // Duplicate name -> 409 DASHBOARD_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        name: "sales_overview",
        label: "Duplicate",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe("DASHBOARD_NAME_TAKEN");

    // Get by ID
    const getRes = await app.inject({
      method: "GET",
      url: `/meta/dashboards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(DashboardDtoSchema.parse(getRes.json()).label).toBe("Sales Overview");

    // Update with valid baseRevision
    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/dashboards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        baseRevision: 1,
        label: "Sales Overview v2",
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = DashboardDtoSchema.parse(patchRes.json());
    expect(patched.revision).toBe(2);
    expect(patched.label).toBe("Sales Overview v2");

    // Stale baseRevision -> 409 PLAN_STALE
    const staleRes = await app.inject({
      method: "PATCH",
      url: `/meta/dashboards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        baseRevision: 1,
        label: "Should fail",
      },
    });
    expect(staleRes.statusCode).toBe(409);

    // Delete
    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/dashboards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);

    const afterDel = await app.inject({
      method: "GET",
      url: `/meta/dashboards/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(afterDel.statusCode).toBe(404);
  });

  it("D105: Runtime GET /data/dashboards filters by enabled and allowedRoles", async () => {
    // Public (allowedRoles: []) enabled dashboard
    await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "public_dash", label: "Public Dash", enabled: true, allowedRoles: [] },
    });
    // Analyst-only enabled dashboard
    await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        name: "analyst_dash",
        label: "Analyst Dash",
        enabled: true,
        allowedRoles: ["analyst_75k"],
      },
    });
    // Disabled dashboard
    await app.inject({
      method: "POST",
      url: "/meta/dashboards",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "disabled_dash", label: "Disabled Dash", enabled: false, allowedRoles: [] },
    });

    const analystList = await app.inject({
      method: "GET",
      url: "/data/dashboards",
      headers: { authorization: `Bearer ${ANALYST_TOKEN}` },
    });
    expect(analystList.statusCode).toBe(200);
    const analystParsed = DashboardListResponseSchema.parse(analystList.json());
    const analystNames = analystParsed.dashboards.map((d) => d.name);
    expect(analystNames).toContain("public_dash");
    expect(analystNames).toContain("analyst_dash");
    expect(analystNames).not.toContain("disabled_dash");

    const restrictedList = await app.inject({
      method: "GET",
      url: "/data/dashboards",
      headers: { authorization: `Bearer ${NO_READ_TOKEN}` },
    });
    expect(restrictedList.statusCode).toBe(200);
    const restrictedNames = DashboardListResponseSchema.parse(restrictedList.json()).dashboards.map(
      (d) => d.name,
    );
    expect(restrictedNames).toContain("public_dash");
    expect(restrictedNames).not.toContain("analyst_dash");
  });

  it("D106: C38 & X03 compliance for AggregateService and dashboard routes", () => {
    const aggregateSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/data/aggregate.ts"),
      "utf8",
    );
    expect(aggregateSrc).toContain("applyCompanyScope(");
    expect(API_PREFIXES).toContain("/data");
    expect(API_PREFIXES).toContain("/meta");
  });
});
