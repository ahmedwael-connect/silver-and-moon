import { ScriptTypesResponseSchema } from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { generateScriptTypeDefinitions } from "../src/scripting/typegen.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";
const USER_TOKEN = "test-only-dev-api-token-user-02";
const USER_ID = "11111111-1111-4111-8111-111111111111";

describe("M7a Script Editor Server Gate (T40-T43)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let appId = "";
  let companyModelId = "";
  let sharedModelId = "";
  let scriptId = "";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [{ token: USER_TOKEN, id: USER_ID, roles: ["sales"] }],
    });

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: "m7a_sales", label: "M7a Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const compModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "code", label: "Code", type: "text", required: true },
          { apiName: "qty", label: "Qty", type: "number", required: true },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 12, scale: 2 },
          },
          { apiName: "active", label: "Active", type: "boolean", required: true },
          { apiName: "issued_on", label: "Issued On", type: "date", required: false },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: true,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "posted", label: "Posted" },
              ],
            },
          },
        ],
      },
    });
    expect(compModelRes.statusCode).toBe(201);
    companyModelId = (compModelRes.json() as { id: string }).id;

    const sharedModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "currency",
        label: "Currency",
        scope: "shared",
        fields: [{ apiName: "iso_code", label: "ISO Code", type: "text", required: true }],
      },
    });
    expect(sharedModelRes.statusCode).toBe(201);
    sharedModelId = (sharedModelRes.json() as { id: string }).id;

    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: companyModelId,
        name: "calc_invoice",
        label: "Calc Invoice",
        trigger: "before_create",
        sourceTs: `log.info("saved");\nreturn { status: "saved" };`,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    scriptId = (scriptRes.json() as { id: string }).id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("T40: generateScriptTypeDefinitions & GET /meta/scripts/types emit ambient SDK, logical names only, field types, and safe escaping", async () => {
    const pureDts = generateScriptTypeDefinitions([
      {
        id: "app1",
        apiName: "crm",
        models: [
          {
            id: "mod1",
            apiName: "lead",
            scope: "company",
            fields: [
              { apiName: "title", type: "text", required: true, config: {} },
              {
                apiName: "stage",
                type: "select",
                required: false,
                config: { options: [{ value: 'new"quote' }, { value: "won" }] },
              },
            ],
          },
        ],
      },
    ]);

    expect(pureDts).toContain("declare class Decimal");
    expect(pureDts).toContain("declare const log:");
    expect(pureDts).toContain("declare function abort(");
    expect(pureDts).toContain("declare const ui:");
    expect(pureDts).toContain("declare const db:");
    expect(pureDts).toContain("declare const ctx: ScriptContext;");
    expect(pureDts).toContain('stage: "new\\"quote" | "won" | null;');

    const res = await app.inject({
      method: "GET",
      url: "/meta/scripts/types",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = ScriptTypesResponseSchema.parse(res.json());
    const dts = parsed.dts;

    // Logical API names present
    expect(dts).toContain('"m7a_sales.invoice": Model_m7a_sales_invoice;');
    expect(dts).toContain('"m7a_sales.currency": Model_m7a_sales_currency;');
    expect(dts).toContain("code: string;");
    expect(dts).toContain("qty: number;");
    expect(dts).toContain("total: string | null;");
    expect(dts).toContain("active: boolean;");
    expect(dts).toContain("issued_on: string | null;");
    expect(dts).toContain('status: "draft" | "posted";');
    expect(dts).toContain("company_id: string;");

    // Shared model has no company_id
    const currencyBlock = dts.slice(
      dts.indexOf("interface Model_m7a_sales_currency {"),
      dts.indexOf("}", dts.indexOf("interface Model_m7a_sales_currency {")) + 1,
    );
    expect(currencyBlock).not.toContain("company_id");

    // Physical names (a_/m_/f_ + 16 hex) must never appear
    expect(dts).not.toMatch(/\b[amf]_[0-9a-f]{16}\b/);
  });

  it("T41: GET /meta/scripts/types narrows ctx.record/previous by modelId, includes changedField for field_change, and rejects non-admins", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?appId=${appId}&modelId=${companyModelId}&trigger=field_change`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(res.statusCode).toBe(200);
    const body = ScriptTypesResponseSchema.parse(res.json());
    expect(body.dts).toContain("record: Model_m7a_sales_invoice;");
    expect(body.dts).toContain("previous: Model_m7a_sales_invoice | null;");
    expect(body.dts).toContain('trigger: "field_change";');
    expect(body.dts).toContain("changedField: string;");

    const sharedRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/types?modelId=${sharedModelId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(sharedRes.statusCode).toBe(200);
    const sharedBody = ScriptTypesResponseSchema.parse(sharedRes.json());
    expect(sharedBody.dts).toContain("record: Model_m7a_sales_currency;");

    const nonAdminRes = await app.inject({
      method: "GET",
      url: "/meta/scripts/types",
      headers: { authorization: `Bearer ${USER_TOKEN}` },
    });
    expect(nonAdminRes.statusCode).toBe(403);
  });

  it("T42: POST /meta/scripts/:id/test with unsaved sourceTs executes in-memory without mutating _sys_scripts or _sys_script_versions", async () => {
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${scriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        record: { qty: 3 },
        sourceTs: `const doubled = Number(ctx.record.qty) * 2;\nlog.info("unsaved", doubled);\nreturn { doubled };`,
      },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const body = dryRunRes.json() as {
      status: string;
      result: { doubled: number };
      logs: Array<{ level: string; message: string }>;
    };
    expect(body.status).toBe("ok");
    expect(body.result).toEqual({ doubled: 6 });
    expect(body.logs.some((l) => l.message.includes("unsaved"))).toBe(true);

    // Verify DB was not mutated
    const getRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${scriptId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);
    const saved = getRes.json() as { revision: number; sourceTs: string };
    expect(saved.revision).toBe(1);
    expect(saved.sourceTs).toContain('log.info("saved")');

    const versionsRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${scriptId}/versions`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(versionsRes.statusCode).toBe(200);
    const versions = (versionsRes.json() as { data: unknown[] }).data;
    expect(versions).toHaveLength(1);
  });

  it("T43: POST /meta/scripts/:id/test with invalid unsaved sourceTs returns 400 SCRIPT_SYNTAX_ERROR or SCRIPT_FORBIDDEN_CONSTRUCT without persisting", async () => {
    const syntaxRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${scriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        record: {},
        sourceTs: "const broken = (",
      },
    });
    expect(syntaxRes.statusCode).toBe(400);
    expect((syntaxRes.json() as { error: { code: string } }).error.code).toBe(
      "SCRIPT_SYNTAX_ERROR",
    );

    const forbiddenRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${scriptId}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        record: {},
        sourceTs: "return eval('1+1');",
      },
    });
    expect(forbiddenRes.statusCode).toBe(400);
    expect((forbiddenRes.json() as { error: { code: string } }).error.code).toBe(
      "SCRIPT_FORBIDDEN_CONSTRUCT",
    );

    // Confirm saved script revision is still 1
    const getRes = await app.inject({
      method: "GET",
      url: `/meta/scripts/${scriptId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect((getRes.json() as { revision: number }).revision).toBe(1);
  });
});
