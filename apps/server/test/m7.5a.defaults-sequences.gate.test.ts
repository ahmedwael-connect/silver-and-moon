import type { CatalogResponse, Plan, SequenceDto } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { SequenceService } from "../src/sequences/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75a-admin-01";
const SALES_TOKEN = "test-only-dev-api-token-m75a-sales-02";
const SALES_USER_ID = "75a00001-1111-4111-8111-111111111111";

describe("M7.5a Persistent Defaults, Blank-Required-Text & Race-Safe Sequences (D37-D46)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let otherAppId = "";
  let companyAId = "";
  let companyBId = "";

  const appApiName = "m75a_erp";
  const otherAppApiName = "m75a_other";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [{ token: SALES_TOKEN, id: SALES_USER_ID, roles: ["sales"] }],
    });

    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(companiesRes.statusCode).toBe(200);
    const companies = (companiesRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).not.toBe("");

    const createCompanyBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "BR2", name: "Branch Two" },
    });
    expect(createCompanyBRes.statusCode).toBe(201);
    companyBId = (createCompanyBRes.json() as { data: { id: string } }).data.id;

    await db
      .insertInto("_sys_users")
      .values({
        id: SALES_USER_ID,
        email: "sales-m75a@example.test",
        display_name: "Sales M75a",
        password_hash: "test-hash",
        is_active: true,
      })
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: SALES_USER_ID, company_id: companyAId, is_default: true },
        { user_id: SALES_USER_ID, company_id: companyBId, is_default: false },
      ])
      .execute();

    const app1Res = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5a ERP" },
    });
    expect(app1Res.statusCode).toBe(201);
    appId = (app1Res.json() as { id: string }).id;

    const app2Res = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: otherAppApiName, label: "M7.5a Other" },
    });
    expect(app2Res.statusCode).toBe(201);
    otherAppId = (app2Res.json() as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D37: blank required text rejected on POST & PATCH; non-blank text never trimmed", async () => {
    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "customer_d37",
        label: "Customer D37",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    for (const blank of ["", "   ", "\t\n"]) {
      const postBlank = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/customer_d37`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { name: blank },
      });
      expect(postBlank.statusCode).toBe(400);
      const body = postBlank.json() as {
        error: { code: string; details?: Array<{ field?: string; code?: string }> };
      };
      expect(body.error.code).toBe("VALIDATION_FAILED");
      expect(body.error.details?.[0]?.code).toBe("REQUIRED_FIELD");
    }

    const createOk = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/customer_d37`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "  Acme Corp  " },
    });
    expect(createOk.statusCode).toBe(201);
    const created = (createOk.json() as { data: { id: string; name: string; updatedAt: string } })
      .data;
    expect(created.name).toBe("  Acme Corp  ");

    const patchBlank = await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/customer_d37/${created.id}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "if-match": `"${created.updatedAt}"`,
      },
      payload: { name: "   " },
    });
    expect(patchBlank.statusCode).toBe(400);
    expect(
      (patchBlank.json() as { error: { details?: Array<{ code?: string }> } }).error.details?.[0]
        ?.code,
    ).toBe("REQUIRED_FIELD");
  });

  it("D38: persistent defaultValue applied on POST for all 7 non-relation types and explicit override respected", async () => {
    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "defaults_d38",
        label: "Defaults D38",
        scope: "shared",
        fields: [
          {
            apiName: "title",
            label: "Title",
            type: "text",
            required: true,
            unique: false,
            config: { defaultValue: "Untitled" },
          },
          {
            apiName: "qty",
            label: "Qty",
            type: "number",
            required: true,
            unique: false,
            config: { defaultValue: 5 },
          },
          {
            apiName: "rate",
            label: "Rate",
            type: "decimal",
            required: true,
            unique: false,
            config: { precision: 10, scale: 2, defaultValue: "12.50" },
          },
          {
            apiName: "active",
            label: "Active",
            type: "boolean",
            required: true,
            unique: false,
            config: { defaultValue: true },
          },
          {
            apiName: "doc_date",
            label: "Doc Date",
            type: "date",
            required: true,
            unique: false,
            config: { defaultValue: "2026-01-15" },
          },
          {
            apiName: "posted_at",
            label: "Posted At",
            type: "datetime",
            required: true,
            unique: false,
            config: { defaultValue: "2026-01-15T09:30:00Z" },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            unique: false,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "open", label: "Open" },
              ],
              defaultValue: "draft",
            },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    const postOmitted = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/defaults_d38`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {},
    });
    expect(postOmitted.statusCode).toBe(201);
    const rec = (postOmitted.json() as { data: Record<string, unknown> }).data;
    expect(rec.title).toBe("Untitled");
    expect(rec.qty).toBe(5);
    expect(rec.rate).toBe("12.50");
    expect(rec.active).toBe(true);
    expect(rec.doc_date).toBe("2026-01-15");
    expect(rec.posted_at).toBe("2026-01-15T09:30:00.000Z");
    expect(rec.status).toBe("draft");

    const postOverride = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/defaults_d38`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        title: "Custom",
        qty: 0,
        active: false,
        status: "open",
      },
    });
    expect(postOverride.statusCode).toBe(201);
    const rec2 = (postOverride.json() as { data: Record<string, unknown> }).data;
    expect(rec2.title).toBe("Custom");
    expect(rec2.qty).toBe(0);
    expect(rec2.active).toBe(false);
    expect(rec2.status).toBe("open");
    expect(rec2.rate).toBe("12.50");
  });

  it("D39: invalid defaultValue rejected; select default must match option; many_to_one rejects defaultValue", async () => {
    const targetRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "target_d39",
        label: "Target D39",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: false }],
      },
    });
    expect(targetRes.statusCode).toBe(201);
    const targetModelId = (targetRes.json() as { id: string }).id;

    const badNumber = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "bad_num_d39",
        label: "Bad Num",
        scope: "shared",
        fields: [
          {
            apiName: "qty",
            label: "Qty",
            type: "number",
            required: false,
            unique: false,
            config: { defaultValue: "not-a-number" },
          },
        ],
      },
    });
    expect(badNumber.statusCode).toBe(400);

    const badSelect = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "bad_sel_d39",
        label: "Bad Sel",
        scope: "shared",
        fields: [
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: false,
            unique: false,
            config: {
              options: [{ value: "open", label: "Open" }],
              defaultValue: "archived",
            },
          },
        ],
      },
    });
    expect(badSelect.statusCode).toBe(400);

    const badRelation = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "bad_rel_d39",
        label: "Bad Rel",
        scope: "shared",
        fields: [
          {
            apiName: "target_id",
            label: "Target",
            type: "many_to_one",
            required: false,
            unique: false,
            config: {
              targetModelId,
              onDelete: "restrict",
              defaultValue: "11111111-1111-4111-8111-111111111111",
            },
          },
        ],
      },
    });
    expect(badRelation.statusCode).toBe(400);

    const badTextBoth = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "bad_both_d39",
        label: "Bad Both",
        scope: "shared",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: false,
            unique: false,
            config: { defaultValue: "A", sequenceId: "seq-123" },
          },
        ],
      },
    });
    expect(badTextBoth.statusCode).toBe(400);
  });

  it("D40: changing config.defaultValue or config.sequenceId classifies as metadata_only with zero DDL", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { appId, name: "d40_seq", label: "D40 Seq", prefix: "D40-", padding: 3 },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "m2_meta_d40",
        label: "M2 Meta D40",
        scope: "shared",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true, unique: false },
          { apiName: "note", label: "Note", type: "text", required: false, unique: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const model = modelRes.json() as {
      id: string;
      apiName: string;
      label: string;
      scope: "shared";
      revision: number;
      fields: Array<{ id: string; apiName: string; label: string; type: string }>;
    };
    const codeField = model.fields.find((f) => f.apiName === "code");
    const noteField = model.fields.find((f) => f.apiName === "note");
    if (!codeField || !noteField) {
      throw new Error("Expected code and note fields");
    }

    const desiredSpec = {
      apiName: model.apiName,
      label: model.label,
      fields: [
        {
          id: codeField.id,
          apiName: "code",
          label: "Code",
          type: "text",
          required: true,
          unique: false,
          config: { sequenceId: seqId },
        },
        {
          id: noteField.id,
          apiName: "note",
          label: "Note",
          type: "text",
          required: false,
          unique: false,
          config: { defaultValue: "N/A" },
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${model.id}/plan`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const plan = planRes.json() as Plan;
    expect(plan.isNoop).toBe(false);
    expect(plan.highestClass).toBe("metadata_only");
    expect(plan.steps.every((s) => s.class === "metadata_only" && s.sql.length === 0)).toBe(true);

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${model.id}/apply`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { desiredSpec, planHash: plan.planHash },
    });
    expect(applyRes.statusCode).toBe(200);

    const postRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/m2_meta_d40`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {},
    });
    expect(postRes.statusCode).toBe(201);
    const created = (postRes.json() as { data: Record<string, unknown> }).data;
    expect(created.code).toBe("D40-001");
    expect(created.note).toBe("N/A");
  });

  it("D41: /meta/sequences CRUD, baseRevision conflict, duplicate name, and cross-app sequenceId rejection", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "inv_seq_d41",
        label: "Invoice Seq",
        prefix: "INV-",
        padding: 4,
        step: 1,
        startValue: 1,
        resetPeriod: "none",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as SequenceDto;
    expect(created.revision).toBe(1);

    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { appId, name: "inv_seq_d41", label: "Dup" },
    });
    expect(dupRes.statusCode).toBe(409);

    const listRes = await app.inject({
      method: "GET",
      url: `/meta/sequences?appId=${appId}&withTotal=true`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { data: SequenceDto[] }).data.some((s) => s.id === created.id)).toBe(
      true,
    );

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/sequences/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Invoice Seq V2" },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as SequenceDto).revision).toBe(2);

    const staleRes = await app.inject({
      method: "PATCH",
      url: `/meta/sequences/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Stale" },
    });
    expect(staleRes.statusCode).toBe(409);

    const crossAppModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${otherAppId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "cross_app_d41",
        label: "Cross App",
        scope: "shared",
        fields: [
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            unique: false,
            config: { sequenceId: created.id },
          },
        ],
      },
    });
    expect(crossAppModelRes.statusCode).toBe(400);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/sequences/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("D42: auto-sequence allocates on POST when omitted/blank; explicit non-blank respected without consuming counter", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { appId, name: "po_d42", label: "PO D42", prefix: "PO-", padding: 4 },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "po_d42",
        label: "PO D42",
        scope: "shared",
        fields: [
          {
            apiName: "po_number",
            label: "PO Number",
            type: "text",
            required: true,
            unique: true,
            config: { sequenceId: seqId, sequenceReadonly: false },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    const r1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/po_d42`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {},
    });
    expect(r1.statusCode).toBe(201);
    expect((r1.json() as { data: { po_number: string } }).data.po_number).toBe("PO-0001");

    const rManual = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/po_d42`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { po_number: "MANUAL-99" },
    });
    expect(rManual.statusCode).toBe(201);
    expect((rManual.json() as { data: { po_number: string } }).data.po_number).toBe("MANUAL-99");

    const rBlank = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/po_d42`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { po_number: "   " },
    });
    expect(rBlank.statusCode).toBe(201);
    expect((rBlank.json() as { data: { po_number: string } }).data.po_number).toBe("PO-0002");
  });

  it("D43: 20-way concurrent Promise.all POST allocates 20 distinct monotonic sequence values", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { appId, name: "conc_d43", label: "Conc D43", prefix: "C-", padding: 4 },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "ticket_d43",
        label: "Ticket D43",
        scope: "shared",
        fields: [
          {
            apiName: "ticket_no",
            label: "Ticket No",
            type: "text",
            required: true,
            unique: true,
            config: { sequenceId: seqId },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        app.inject({
          method: "POST",
          url: `/data/${appApiName}/ticket_d43`,
          headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
          payload: {},
        }),
      ),
    );

    const values = results.map((r) => {
      expect(r.statusCode).toBe(201);
      return (r.json() as { data: { ticket_no: string } }).data.ticket_no;
    });
    expect(new Set(values).size).toBe(20);
    const sorted = [...values].sort();
    expect(sorted[0]).toBe("C-0001");
    expect(sorted[19]).toBe("C-0020");
  });

  it("D44: per-company isolation and yearly/monthly period key counter reset", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "comp_d44",
        label: "Comp D44",
        prefix: "CO-",
        padding: 3,
        resetPeriod: "none",
      },
    });
    expect(seqRes.statusCode).toBe(201);
    const seqId = (seqRes.json() as SequenceDto).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "doc_d44",
        label: "Doc D44",
        scope: "company",
        fields: [
          {
            apiName: "doc_no",
            label: "Doc No",
            type: "text",
            required: true,
            unique: true,
            config: { sequenceId: seqId },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);

    const a1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/doc_d44`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });
    expect(a1.statusCode).toBe(201);
    expect((a1.json() as { data: { doc_no: string } }).data.doc_no).toBe("CO-001");

    const b1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/doc_d44`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyBId },
      payload: {},
    });
    expect(b1.statusCode).toBe(201);
    expect((b1.json() as { data: { doc_no: string } }).data.doc_no).toBe("CO-001");

    const monthlySeqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "monthly_d44",
        label: "Monthly D44",
        prefix: "M-{YYYY}-{MM}-",
        padding: 3,
        resetPeriod: "monthly",
      },
    });
    expect(monthlySeqRes.statusCode).toBe(201);
    const monthlyId = (monthlySeqRes.json() as SequenceDto).id;

    const svc = new SequenceService(db);
    const jan1 = await svc.nextValue(db, {
      appId,
      sequenceId: monthlyId,
      companyId: null,
      now: new Date("2026-01-10T00:00:00Z"),
    });
    const jan2 = await svc.nextValue(db, {
      appId,
      sequenceId: monthlyId,
      companyId: null,
      now: new Date("2026-01-20T00:00:00Z"),
    });
    const feb1 = await svc.nextValue(db, {
      appId,
      sequenceId: monthlyId,
      companyId: null,
      now: new Date("2026-02-01T00:00:00Z"),
    });
    expect(jan1).toBe("M-2026-01-001");
    expect(jan2).toBe("M-2026-01-002");
    expect(feb1).toBe("M-2026-02-001");
  });

  it("D45: script seq.next(name) allocates in trx, rolls back on abort, blocked in dryRun & field_change, and emitted in typegen", async () => {
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { appId, name: "script_d45", label: "Script D45", prefix: "S-", padding: 3 },
    });
    expect(seqRes.statusCode).toBe(201);

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "order_d45",
        label: "Order D45",
        scope: "shared",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: false, unique: false },
          { apiName: "fail_flag", label: "Fail", type: "boolean", required: false, unique: false },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelId = (modelRes.json() as { id: string }).id;

    const typesRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?appId=${appId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(typesRes.statusCode).toBe(200);
    expect((typesRes.json() as { dts: string }).dts).toContain("declare const seq:");

    const hookScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "assign_seq_d45",
        label: "Assign Seq D45",
        trigger: "before_create",
        sourceTs: `
          const code = seq.next("script_d45");
          if (ctx.record.fail_flag) {
            abort("ABORTED_TEST", "Intentional rollback");
          }
          return { code };
        `,
        enabled: true,
      },
    });
    expect(hookScriptRes.statusCode).toBe(201);
    const hookScriptId = (hookScriptRes.json() as { id: string }).id;

    // Dry-run must fail when calling seq.next
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${hookScriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { record: { fail_flag: false } },
    });
    expect(dryRunRes.statusCode).toBe(200);
    expect((dryRunRes.json() as { status: string }).status).toBe("error");

    // Aborted create must roll back counter
    const failCreate = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/order_d45`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { fail_flag: true },
    });
    expect(failCreate.statusCode).toBe(400);

    // Next successful create must still get S-001
    const okCreate = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/order_d45`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { fail_flag: false },
    });
    expect(okCreate.statusCode).toBe(201);
    expect((okCreate.json() as { data: { code: string } }).data.code).toBe("S-001");

    // field_change hook must reject seq.next with SCRIPT_READ_ONLY
    const fcScriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "fc_seq_d45",
        label: "FC Seq D45",
        trigger: "field_change",
        watchFields: ["fail_flag"],
        sourceTs: `const v = seq.next("script_d45"); return { code: v };`,
        enabled: true,
      },
    });
    expect(fcScriptRes.statusCode).toBe(201);

    const fcRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/order_d45/field-change`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { field: "fail_flag", record: { fail_flag: true } },
    });
    expect(fcRes.statusCode).toBe(400);
    expect((fcRes.json() as { error: { code: string } }).error.code).toBe("SCRIPT_READ_ONLY");
  });

  it("D46: GET /catalog exposes defaultValue and autoSequence: true without leaking internal sequenceId", async () => {
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json() as CatalogResponse;
    const erpApp = catalog.apps.find((a) => a.apiName === appApiName);
    expect(erpApp).toBeDefined();

    const defaultsModel = erpApp?.models.find((m) => m.apiName === "defaults_d38");
    const titleField = defaultsModel?.fields.find((f) => f.apiName === "title");
    expect(titleField?.defaultValue).toBe("Untitled");

    const poModel = erpApp?.models.find((m) => m.apiName === "po_d42");
    const poNumField = poModel?.fields.find((f) => f.apiName === "po_number");
    expect(poNumField?.autoSequence).toBe(true);
    expect(poNumField?.config).not.toHaveProperty("sequenceId");
  });
});
