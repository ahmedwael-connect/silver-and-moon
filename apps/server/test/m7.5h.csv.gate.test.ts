import {
  CSV_UTF8_BOM,
  type CsvImportResult,
  escapeCsvCell,
  formatCsvRow,
  MAX_CSV_IMPORT_BYTES,
  MAX_CSV_IMPORT_ROWS,
  parseCsv,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75h-admin-01";
const VIEWER_TOKEN = "test-only-dev-api-token-m75h-viewer-02";
const NO_READ_TOKEN = "test-only-dev-api-token-m75h-noread-04";
const OTHER_CO_TOKEN = "test-only-dev-api-token-m75h-otherco-03";

const VIEWER_USER_ID = "75b00001-1111-4111-8111-111111111111";
const NO_READ_USER_ID = "75b00003-3333-4333-8333-333333333333";
const OTHER_CO_USER_ID = "75b00002-2222-4222-8222-222222222222";

function buildMultipartCsvPayload(
  filename: string,
  csvText: string,
): {
  boundary: string;
  body: Buffer;
} {
  const boundary = "----SilverMoonCsvBoundary75h";
  const parts = [
    `--${boundary}\r\n`,
    `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n`,
    `Content-Type: text/csv; charset=utf-8\r\n\r\n`,
    csvText,
    `\r\n--${boundary}--\r\n`,
  ];
  return {
    boundary,
    body: Buffer.from(parts.join(""), "utf8"),
  };
}

describe("M7.5h CSV Import & Export (D83-D90)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let modelId = "";
  let companyAId = "";
  let companyBId = "";

  const appApiName = "m75h_sales";
  const modelApiName = "order";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: VIEWER_TOKEN, id: VIEWER_USER_ID, roles: ["viewer"], companies: ["co_a_75h"] },
        {
          token: NO_READ_TOKEN,
          id: NO_READ_USER_ID,
          roles: ["no_read_role"],
          companies: ["co_a_75h"],
        },
        {
          token: OTHER_CO_TOKEN,
          id: OTHER_CO_USER_ID,
          roles: ["viewer"],
          companies: ["co_b_75h"],
        },
      ],
    });

    // Companies A & B
    const coA = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "co_a_75h", name: "Company A" },
    });
    expect(coA.statusCode).toBe(201);
    companyAId = (coA.json() as { data: { id: string } }).data.id;

    const coB = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "co_b_75h", name: "Company B" },
    });
    expect(coB.statusCode).toBe(201);
    companyBId = (coB.json() as { data: { id: string } }).data.id;

    // Insert test users into _sys_users & _sys_user_companies
    await db
      .insertInto("_sys_users")
      .values([
        {
          id: VIEWER_USER_ID,
          email: "viewer-m75h@example.com",
          password_hash: "not-used",
          display_name: "Viewer M75h",
          is_active: true,
        },
        {
          id: OTHER_CO_USER_ID,
          email: "otherco-m75h@example.com",
          password_hash: "not-used",
          display_name: "OtherCo M75h",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: VIEWER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: OTHER_CO_USER_ID, company_id: companyBId, is_default: true },
      ])
      .execute();

    // Create App
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M7.5h Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // Create Sequence for order_no
    const seqRes = await app.inject({
      method: "POST",
      url: "/meta/sequences",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        name: "order_seq",
        label: "Order Seq",
        prefix: "ORD-",
        padding: 4,
      },
    });
    expect(seqRes.statusCode).toBe(201);
    const sequenceId = (seqRes.json() as { id: string }).id;

    // Create Company-Scoped Model
    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Order",
        scope: "company",
        fields: [
          {
            apiName: "order_no",
            label: "Order No",
            type: "text",
            required: false,
            unique: false,
            config: { sequenceId },
          },
          {
            apiName: "code",
            label: "Code",
            type: "text",
            required: true,
            unique: true,
          },
          {
            apiName: "customer_name",
            label: "Customer Name",
            type: "text",
            required: true,
          },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
          {
            apiName: "qty",
            label: "Qty",
            type: "number",
            required: false,
            config: { defaultValue: 1 },
          },
          {
            apiName: "is_paid",
            label: "Paid",
            type: "boolean",
            required: false,
            config: { defaultValue: false },
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: false,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "confirmed", label: "Confirmed" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelJson = modelRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    modelId = modelJson.id;
    const statusField = modelJson.fields.find((f) => f.apiName === "status");
    expect(statusField).toBeDefined();
    if (!statusField) throw new Error("Expected status field");

    // Configure Workflow with initialState = "draft"
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${modelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: statusField.id,
        initialState: "draft",
        lockedStates: [],
        enabled: true,
        transitions: [
          {
            name: "confirm",
            label: "Confirm",
            fromStates: ["draft"],
            toState: "confirmed",
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Configure Declarative Rule: amount > 0
    const ruleRes = await app.inject({
      method: "POST",
      url: "/meta/rules",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "positive_amount",
        label: "Positive Amount",
        kind: "validation",
        targetField: "amount",
        expression: "amount > 0",
        message: "Amount must be positive",
        enabled: true,
      },
    });
    expect(ruleRes.statusCode).toBe(201);

    // Viewer role has read only (no create)
    const permRes = await app.inject({
      method: "PUT",
      url: `/meta/permissions`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "viewer",
        modelId,
        canRead: true,
        canCreate: false,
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

  it("D83: Shared RFC 4180 CSV parser & formula-safe formatter", () => {
    const csvInput =
      `${CSV_UTF8_BOM}name,notes,amount\r\n` +
      `"شركة النيل, القاهرة","Line 1\nLine ""2""",1250.50\r\n`;
    const parsed = parseCsv(csvInput);
    expect(parsed).toEqual([
      ["name", "notes", "amount"],
      ["شركة النيل, القاهرة", 'Line 1\nLine "2"', "1250.50"],
    ]);

    // Preserves valid negative numeric/decimal strings without leading apostrophe
    expect(escapeCsvCell("-12.50")).toBe("-12.50");
    expect(escapeCsvCell("-42")).toBe("-42");

    // Protects formula injection prefixes
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-@SUM(A1)")).toBe("'-@SUM(A1)");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\tcmd")).toBe("'\tcmd");

    expect(formatCsvRow(["شركة", "a,b", "-99.95", "=1+1"])).toBe('شركة,"a,b",-99.95,\'=1+1');
  });

  it("D84: Streaming GET /data/:app/:model/export.csv emits UTF-8 BOM, Arabic UTF-8, honors filter/sort/fields, and sets security headers", async () => {
    // Seed 2 records in Company A
    const r1 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        code: "EXP-001",
        customer_name: "شركة النور للتجارة",
        amount: "150.00",
        qty: 3,
      },
    });
    expect(r1.statusCode).toBe(201);

    const r2 = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        code: "EXP-002",
        customer_name: "Beta Corp",
        amount: "250.00",
        qty: 5,
      },
    });
    expect(r2.statusCode).toBe(201);

    const filter = JSON.stringify({ field: "code", op: "eq", value: "EXP-001" });
    const res = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/export.csv?fields=code,customer_name,amount&filter=${encodeURIComponent(filter)}`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("text/csv; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="order-export.csv"');
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["cache-control"]).toBe("private, no-store");

    const text = res.body;
    expect(text.startsWith(CSV_UTF8_BOM)).toBe(true);
    const parsed = parseCsv(text);
    expect(parsed).toEqual([
      ["code", "customer_name", "amount"],
      ["EXP-001", "شركة النور للتجارة", "150.00"],
    ]);
  });

  it("D85: Export enforces multi-company isolation and read permission", async () => {
    // Seed record in Company B
    const rB = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyBId,
      },
      payload: {
        code: "EXP-B-001",
        customer_name: "Company B Secret",
        amount: "999.00",
      },
    });
    expect(rB.statusCode).toBe(201);

    // Company A viewer must not see Company B record
    const resA = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/export.csv`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(resA.statusCode).toBe(200);
    expect(resA.body).not.toContain("EXP-B-001");
    expect(resA.body).not.toContain("Company B Secret");

    // Viewer cannot access Company B -> 403 COMPANY_FORBIDDEN
    const resForbidden = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/export.csv`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyBId,
      },
    });
    expect(resForbidden.statusCode).toBe(403);

    // User without read permission -> 403 PERMISSION_DENIED
    const resNoRead = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/export.csv`,
      headers: {
        authorization: `Bearer ${NO_READ_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(resNoRead.statusCode).toBe(403);
  });

  it("D86: POST /data/:app/:model/import?dryRun=true validates rows with savepoints, reports row-level errors, and commits zero rows", async () => {
    const csv = [
      "code,customer_name,amount,qty",
      "DRY-001,شركة الفجر,100.00,2",
      "DRY-002,Bad Amount,-5.00,1",
      "DRY-003,Bad Qty,50.00,not_an_int",
    ].join("\r\n");

    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: csv,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as CsvImportResult;
    expect(body.dryRun).toBe(true);
    expect(body.totalRows).toBe(3);
    expect(body.validRows).toBe(1);
    expect(body.errorRows).toBe(2);
    expect(body.importedCount).toBe(0);
    expect(body.errors.map((e) => e.row)).toEqual([3, 4]);

    // Verify DRY-001 was NOT committed
    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}?filter=${encodeURIComponent(
        JSON.stringify({ field: "code", op: "eq", value: "DRY-001" }),
      )}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect((listRes.json() as { data: unknown[] }).data).toHaveLength(0);
  });

  it("D87: POST /data/:app/:model/import?dryRun=false rolls back atomically on any row error (400 IMPORT_VALIDATION_FAILED)", async () => {
    const csv = [
      "code,customer_name,amount",
      "ATOM-001,Valid First Row,120.00",
      "ATOM-002,,80.00", // missing required customer_name
    ].join("\r\n");

    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=false`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "application/json",
      },
      payload: { csv },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json() as CsvImportResult & {
      error: { code: string; message: string };
    };
    expect(body.error.code).toBe("IMPORT_VALIDATION_FAILED");
    expect(body.dryRun).toBe(false);
    expect(body.totalRows).toBe(2);
    expect(body.validRows).toBe(1);
    expect(body.errorRows).toBe(1);
    expect(body.importedCount).toBe(0);
    expect(body.errors[0]?.row).toBe(3);
    expect(body.errors[0]?.field).toBe("customer_name");

    // Verify ATOM-001 was rolled back (zero rows committed)
    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}?filter=${encodeURIComponent(
        JSON.stringify({ field: "code", op: "eq", value: "ATOM-001" }),
      )}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect((listRes.json() as { data: unknown[] }).data).toHaveLength(0);
  });

  it("D88: POST /data/:app/:model/import?dryRun=false commits valid rows with defaults, auto-sequences, workflow initialState, and history", async () => {
    const csv = [
      `${CSV_UTF8_BOM}code,customer_name,amount,is_paid`,
      "IMP-001,مؤسسة الأمل,200.50,true",
      "IMP-002,Horizon Trading,300.00,",
    ].join("\r\n");

    const res = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=false`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: csv,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as CsvImportResult;
    expect(body).toEqual({
      dryRun: false,
      totalRows: 2,
      validRows: 2,
      errorRows: 0,
      importedCount: 2,
      updatedCount: 0,
      errors: [],
    });

    const listRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}?filter=${encodeURIComponent(
        JSON.stringify({ field: "code", op: "in", value: ["IMP-001", "IMP-002"] }),
      )}&sort=code`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    const records = (listRes.json() as { data: Array<Record<string, unknown>> }).data;
    expect(records).toHaveLength(2);
    expect(records[0]?.customer_name).toBe("مؤسسة الأمل");
    expect(records[0]?.is_paid).toBe(true);
    expect(records[0]?.qty).toBe(1); // default applied
    expect(records[0]?.status).toBe("draft"); // workflow initialState applied
    expect(String(records[0]?.order_no)).toMatch(/^ORD-\d{4}$/); // auto-sequence applied
    expect(records[1]?.is_paid).toBe(false); // default applied when cell omitted

    // Verify record history created
    const histRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${String(records[0]?.id)}/history`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(histRes.statusCode).toBe(200);
    expect((histRes.json() as { data: unknown[] }).data.length).toBeGreaterThanOrEqual(1);
  });

  it("D89: Import enforces create permission, rejects unknown/duplicate/system headers, and enforces size/row/syntax limits", async () => {
    // 1. Viewer lacks create permission -> 403
    const permRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: "code,customer_name,amount\nA,B,10.00",
    });
    expect(permRes.statusCode).toBe(403);

    // 2. Unknown / duplicate / system headers -> row 1 errors
    const badHeadersRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: "id,code,code,nonexistent_col\n1,A,B,C",
    });
    expect(badHeadersRes.statusCode).toBe(200);
    const badHeadersBody = badHeadersRes.json() as CsvImportResult;
    expect(badHeadersBody.errors.every((e) => e.row === 1)).toBe(true);
    expect(badHeadersBody.errors.length).toBe(3);

    // 3. Invalid CSV syntax (unclosed quote) -> 400 CSV_INVALID
    const syntaxRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: 'code,customer_name\n"unclosed,hello',
    });
    expect(syntaxRes.statusCode).toBe(400);
    expect((syntaxRes.json() as { error: { code: string } }).error.code).toBe("CSV_INVALID");

    // 4. Exceeds MAX_CSV_IMPORT_BYTES -> 413 CSV_TOO_LARGE
    const hugeCsv = `code,customer_name,amount\n${"x".repeat(MAX_CSV_IMPORT_BYTES + 100)},y,10.00`;
    const hugeRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: hugeCsv,
    });
    expect(hugeRes.statusCode).toBe(413);
    expect((hugeRes.json() as { error: { code: string } }).error.code).toBe("CSV_TOO_LARGE");

    // 5. Exceeds MAX_CSV_IMPORT_ROWS -> 413 CSV_TOO_LARGE
    const manyRows = ["code,customer_name,amount"];
    for (let i = 0; i < MAX_CSV_IMPORT_ROWS + 1; i += 1) {
      manyRows.push(`R${i},Cust,10.00`);
    }
    const tooManyRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": "text/csv",
      },
      payload: manyRows.join("\n"),
    });
    expect(tooManyRes.statusCode).toBe(413);
    expect((tooManyRes.json() as { error: { code: string } }).error.code).toBe("CSV_TOO_LARGE");
  });

  it("D90: Import accepts multipart/form-data upload and isolates company-scoped uniqueness", async () => {
    // Same code "IMP-001" already exists in Company A, must succeed in Company B via multipart upload
    const csv = "code,customer_name,amount\r\nIMP-001,شركة ب,500.00\r\n";
    const { boundary, body } = buildMultipartCsvPayload("orders.csv", csv);

    const resB = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=false`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyBId,
        "content-type": `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });

    expect(resB.statusCode).toBe(200);
    expect((resB.json() as CsvImportResult).importedCount).toBe(1);

    // Duplicate in Company A -> row 2 UNIQUE_VIOLATION
    const dupPayload = buildMultipartCsvPayload("orders.csv", csv);
    const resA = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/import?dryRun=true`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
        "content-type": `multipart/form-data; boundary=${dupPayload.boundary}`,
      },
      payload: dupPayload.body,
    });
    expect(resA.statusCode).toBe(200);
    const bodyA = resA.json() as CsvImportResult;
    expect(bodyA.errorRows).toBe(1);
    expect(bodyA.errors[0]?.code).toBe("UNIQUE_VIOLATION");
  });
});
