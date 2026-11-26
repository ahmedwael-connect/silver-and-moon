import {
  evaluateExpression,
  ExpressionEvaluationError,
  ExpressionSyntaxError,
  MAX_EXPRESSION_AST_DEPTH,
  MAX_EXPRESSION_LENGTH,
  parseExpression,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { MetadataService } from "../src/metadata/service.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";

describe("M5c Declarative Rules Engine (T29-T38)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;

  let appId = "";
  let modelId = "";
  const appApiName = "m5c_orders";
  const modelApiName = "order_line";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
    });
    meta = new MetadataService(db);

    const createdApp = await meta.createApp({
      apiName: appApiName,
      label: "M5c Orders",
    });
    appId = createdApp.id;

    const createdModel = await meta.createModel(appId, {
      apiName: modelApiName,
      label: "Order Line",
      scope: "shared",
      fields: [
        { apiName: "status", label: "Status", type: "text", required: false },
        { apiName: "qty", label: "Qty", type: "number", required: true },
        {
          apiName: "unit_price",
          label: "Unit Price",
          type: "decimal",
          required: true,
          config: { precision: 12, scale: 2 },
        },
        {
          apiName: "subtotal",
          label: "Subtotal",
          type: "decimal",
          required: false,
          config: { precision: 12, scale: 2 },
        },
        {
          apiName: "tax",
          label: "Tax",
          type: "decimal",
          required: false,
          config: { precision: 12, scale: 2 },
        },
        {
          apiName: "grand_total",
          label: "Grand Total",
          type: "decimal",
          required: false,
          config: { precision: 12, scale: 2 },
        },
        { apiName: "discount_note", label: "Discount Note", type: "text", required: false },
        { apiName: "is_vip", label: "Is VIP", type: "boolean", required: false },
      ],
    });
    modelId = createdModel.id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  async function createRule(payload: Record<string, unknown>) {
    return app.inject({
      method: "POST",
      url: "/meta/rules",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { modelId, ...payload },
    });
  }

  async function deleteRule(ruleId: string) {
    const res = await app.inject({
      method: "DELETE",
      url: `/meta/rules/${ruleId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(res.statusCode).toBe(204);
  }

  it("T29: /meta/rules CRUD, syntax validation, unknown/system field rejection, baseRevision conflict, and cycle detection", async () => {
    // Syntax error -> 400 RULE_EXPRESSION_INVALID
    const badSyntax = await createRule({
      name: "bad_syntax",
      label: "Bad Syntax",
      kind: "computed",
      targetField: "subtotal",
      expression: "qty * (",
    });
    expect(badSyntax.statusCode).toBe(400);
    expect(badSyntax.json<{ error: { code: string } }>().error.code).toBe(
      "RULE_EXPRESSION_INVALID",
    );

    // Unknown field in expression -> 400 RULE_EXPRESSION_INVALID
    const unknownExprField = await createRule({
      name: "unknown_ref",
      label: "Unknown Ref",
      kind: "computed",
      targetField: "subtotal",
      expression: "nonexistent_field * 2",
    });
    expect(unknownExprField.statusCode).toBe(400);
    expect(unknownExprField.json<{ error: { code: string } }>().error.code).toBe(
      "RULE_EXPRESSION_INVALID",
    );

    // Targeting system field -> 400 INVALID_INPUT
    const sysTarget = await createRule({
      name: "sys_target",
      label: "Sys Target",
      kind: "computed",
      targetField: "created_at",
      expression: '"now"',
    });
    expect(sysTarget.statusCode).toBe(400);
    expect(sysTarget.json<{ error: { code: string } }>().error.code).toBe("INVALID_INPUT");

    // Valid CRUD create
    const createdRes = await createRule({
      name: "crud_rule",
      label: "CRUD Rule",
      kind: "computed",
      targetField: "subtotal",
      expression: "qty * unit_price",
    });
    expect(createdRes.statusCode).toBe(201);
    const created = createdRes.json<{ id: string; revision: number }>();
    expect(created.revision).toBe(1);

    // Duplicate name -> 409 RULE_NAME_TAKEN
    const dupRes = await createRule({
      name: "crud_rule",
      label: "Dup",
      kind: "computed",
      targetField: "subtotal",
      expression: "qty * unit_price",
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json<{ error: { code: string } }>().error.code).toBe("RULE_NAME_TAKEN");

    // List & Get
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/rules?modelId=${modelId}&withTotal=true`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    expect(
      listRes.json<{ data: Array<{ id: string }>; paging: { total: number } }>().paging.total,
    ).toBe(1);

    const getRes = await app.inject({
      method: "GET",
      url: `/meta/rules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);

    // Update & stale baseRevision -> 409 PLAN_STALE
    const patchOk = await app.inject({
      method: "PATCH",
      url: `/meta/rules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "CRUD Rule v2" },
    });
    expect(patchOk.statusCode).toBe(200);
    expect(patchOk.json<{ revision: number }>().revision).toBe(2);

    const patchStale = await app.inject({
      method: "PATCH",
      url: `/meta/rules/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, label: "Stale" },
    });
    expect(patchStale.statusCode).toBe(409);
    expect(patchStale.json<{ error: { code: string } }>().error.code).toBe("PLAN_STALE");

    // Cycle detection -> 400 RULE_CYCLE_DETECTED
    const rTax = await createRule({
      name: "cycle_tax",
      label: "Cycle Tax",
      kind: "computed",
      targetField: "tax",
      expression: "grand_total * 0.1",
    });
    expect(rTax.statusCode).toBe(201);
    const rTaxId = rTax.json<{ id: string }>().id;

    const rCycle = await createRule({
      name: "cycle_total",
      label: "Cycle Total",
      kind: "computed",
      targetField: "grand_total",
      expression: "tax + subtotal",
    });
    // subtotal -> (via crud_rule), tax -> grand_total -> tax is a cycle!
    expect(rCycle.statusCode).toBe(400);
    expect(rCycle.json<{ error: { code: string } }>().error.code).toBe("RULE_CYCLE_DETECTED");

    await deleteRule(rTaxId);
    await deleteRule(created.id);
  });

  it("T30: default rule sets missing field on create only, preserves explicit values, and skips update", async () => {
    const ruleRes = await createRule({
      name: "default_status",
      label: "Default Status",
      kind: "default",
      targetField: "status",
      expression: '"draft"',
    });
    expect(ruleRes.statusCode).toBe(201);
    const ruleId = ruleRes.json<{ id: string }>().id;

    try {
      // Missing status on create -> set to "draft"
      const c1 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 1, unit_price: "10.00" },
      });
      expect(c1.statusCode).toBe(201);
      const rec1 = c1.json<{ data: { id: string; status: string } }>().data;
      expect(rec1.status).toBe("draft");

      // Explicit status on create -> preserved
      const c2 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 1, unit_price: "10.00", status: "confirmed" },
      });
      expect(c2.statusCode).toBe(201);
      expect(c2.json<{ data: { status: string } }>().data.status).toBe("confirmed");

      // Update clearing status to null -> default rule does NOT run on update
      const u1 = await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${modelApiName}/${rec1.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { status: null },
      });
      expect(u1.statusCode).toBe(200);
      expect(u1.json<{ data: { status: string | null } }>().data.status).toBeNull();
    } finally {
      await deleteRule(ruleId);
    }
  });

  it("T31: computed rule calculates with Decimal precision on create and update", async () => {
    const ruleRes = await createRule({
      name: "compute_subtotal",
      label: "Compute Subtotal",
      kind: "computed",
      targetField: "subtotal",
      expression: "round(qty * unit_price, 2)",
    });
    expect(ruleRes.statusCode).toBe(201);
    const ruleId = ruleRes.json<{ id: string }>().id;

    try {
      const c1 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 3, unit_price: "19.99" },
      });
      expect(c1.statusCode).toBe(201);
      const rec = c1.json<{ data: { id: string; subtotal: string } }>().data;
      expect(rec.subtotal).toBe("59.97");

      const u1 = await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 4 },
      });
      expect(u1.statusCode).toBe(200);
      expect(u1.json<{ data: { subtotal: string } }>().data.subtotal).toBe("79.96");
    } finally {
      await deleteRule(ruleId);
    }
  });

  it("T32: chained computed rules execute in topological dependency order regardless of alphabetical name", async () => {
    // Deliberately name grand_total "a_grand_total" so alphabetical order would run it BEFORE "z_subtotal"
    const rTotal = await createRule({
      name: "a_grand_total",
      label: "Grand Total",
      kind: "computed",
      targetField: "grand_total",
      expression: "round(subtotal + coalesce(tax, 0), 2)",
    });
    expect(rTotal.statusCode).toBe(201);
    const rTotalId = rTotal.json<{ id: string }>().id;

    const rTax = await createRule({
      name: "m_tax",
      label: "Tax",
      kind: "computed",
      targetField: "tax",
      expression: "round(subtotal * 0.14, 2)",
    });
    expect(rTax.statusCode).toBe(201);
    const rTaxId = rTax.json<{ id: string }>().id;

    const rSub = await createRule({
      name: "z_subtotal",
      label: "Subtotal",
      kind: "computed",
      targetField: "subtotal",
      expression: "round(qty * unit_price, 2)",
    });
    expect(rSub.statusCode).toBe(201);
    const rSubId = rSub.json<{ id: string }>().id;

    try {
      const c1 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 2, unit_price: "50.00" },
      });
      expect(c1.statusCode).toBe(201);
      const data = c1.json<{
        data: { subtotal: string; tax: string; grand_total: string };
      }>().data;
      expect(data.subtotal).toBe("100.00");
      expect(data.tax).toBe("14.00");
      expect(data.grand_total).toBe("114.00");
    } finally {
      await deleteRule(rTotalId);
      await deleteRule(rTaxId);
      await deleteRule(rSubId);
    }
  });

  it("T33: on_change rule fires on create when watchField is set and on update only when watchField changes", async () => {
    const rOnChange = await createRule({
      name: "vip_note_on_change",
      label: "VIP Note",
      kind: "on_change",
      watchField: "is_vip",
      targetField: "discount_note",
      conditionExpr: "is_vip == true",
      expression: '"VIP 10% applied"',
    });
    expect(rOnChange.statusCode).toBe(201);
    const ruleId = rOnChange.json<{ id: string }>().id;

    try {
      // Create with is_vip = true -> fires
      const c1 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 1, unit_price: "10.00", is_vip: true },
      });
      expect(c1.statusCode).toBe(201);
      const rec = c1.json<{ data: { id: string; discount_note: string } }>().data;
      expect(rec.discount_note).toBe("VIP 10% applied");

      // Update discount_note manually without changing is_vip -> on_change does NOT fire
      const u1 = await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { discount_note: "Custom override", is_vip: true },
      });
      expect(u1.statusCode).toBe(200);
      expect(u1.json<{ data: { discount_note: string } }>().data.discount_note).toBe(
        "Custom override",
      );

      // Change is_vip false -> true -> fires again
      await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { is_vip: false },
      });
      const u3 = await app.inject({
        method: "PATCH",
        url: `/data/${appApiName}/${modelApiName}/${rec.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { is_vip: true },
      });
      expect(u3.statusCode).toBe(200);
      expect(u3.json<{ data: { discount_note: string } }>().data.discount_note).toBe(
        "VIP 10% applied",
      );
    } finally {
      await deleteRule(ruleId);
    }
  });

  it("T34: validation rule rejects invalid create/update with VALIDATION_FAILED + RULE_VALIDATION_FAILED details", async () => {
    const rVal = await createRule({
      name: "qty_positive",
      label: "Qty Positive",
      kind: "validation",
      targetField: "qty",
      expression: "qty > 0",
      message: "Quantity must be greater than zero",
    });
    expect(rVal.statusCode).toBe(201);
    const ruleId = rVal.json<{ id: string }>().id;

    try {
      const badCreate = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 0, unit_price: "10.00" },
      });
      expect(badCreate.statusCode).toBe(400);
      const errBody = badCreate.json<{
        error: {
          code: string;
          details?: Array<{ field?: string; code: string; message: string }>;
        };
      }>();
      expect(errBody.error.code).toBe("VALIDATION_FAILED");
      expect(errBody.error.details).toEqual([
        {
          field: "qty",
          code: "RULE_VALIDATION_FAILED",
          message: "Quantity must be greater than zero",
        },
      ]);

      const okCreate = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 2, unit_price: "10.00" },
      });
      expect(okCreate.statusCode).toBe(201);
    } finally {
      await deleteRule(ruleId);
    }
  });

  it("T35: rules execute before before_* scripts and failing validation rule skips QuickJS worker", async () => {
    const rComp = await createRule({
      name: "pre_hook_subtotal",
      label: "Pre-Hook Subtotal",
      kind: "computed",
      targetField: "subtotal",
      expression: "round(qty * unit_price, 2)",
    });
    const rCompId = rComp.json<{ id: string }>().id;

    const rVal = await createRule({
      name: "pre_hook_positive",
      label: "Pre-Hook Positive",
      kind: "validation",
      targetField: "qty",
      expression: "qty > 0",
      message: "Qty must be positive",
    });
    const rValId = rVal.json<{ id: string }>().id;

    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId,
        name: "t35_before_create",
        label: "T35 Hook",
        trigger: "before_create",
        sourceTs: `
          const r = ctx.record as { subtotal: unknown };
          return { discount_note: "saw:" + String(r.subtotal) };
        `,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = scriptRes.json<{ id: string }>().id;

    try {
      // 1. Failing validation rule must throw BEFORE spawning QuickJS worker (0 new script logs)
      const beforeLogs = await db
        .selectFrom("_sys_script_logs")
        .select(["id"])
        .where("script_id", "=", scriptId)
        .execute();
      expect(beforeLogs.length).toBe(0);

      const failRes = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 0, unit_price: "15.00" },
      });
      expect(failRes.statusCode).toBe(400);

      const afterFailLogs = await db
        .selectFrom("_sys_script_logs")
        .select(["id"])
        .where("script_id", "=", scriptId)
        .execute();
      expect(afterFailLogs.length).toBe(0);

      // 2. Valid create -> before_create sees computed subtotal
      const okRes = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 3, unit_price: "10.00" },
      });
      expect(okRes.statusCode).toBe(201);
      expect(okRes.json<{ data: { discount_note: string } }>().data.discount_note).toBe("saw:30");
    } finally {
      await app.inject({
        method: "DELETE",
        url: `/meta/scripts/${scriptId}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      await deleteRule(rCompId);
      await deleteRule(rValId);
    }
  });

  it("T36: ui_condition rules appear in GET /catalog without internal IDs", async () => {
    const rUi = await createRule({
      name: "hide_note_when_vip",
      label: "Hide Note",
      kind: "ui_condition",
      targetField: "discount_note",
      uiEffect: "hidden",
      expression: "is_vip == true",
    });
    expect(rUi.statusCode).toBe(201);
    const ruleId = rUi.json<{ id: string }>().id;

    try {
      const catRes = await app.inject({
        method: "GET",
        url: "/catalog",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(catRes.statusCode).toBe(200);
      const body = catRes.json<{
        apps: Array<{
          apiName: string;
          models: Array<{
            apiName: string;
            uiRules?: Array<Record<string, unknown>>;
          }>;
        }>;
      }>();
      const targetModel = body.apps
        .find((a) => a.apiName === appApiName)
        ?.models.find((m) => m.apiName === modelApiName);
      expect(targetModel?.uiRules).toEqual([
        {
          name: "hide_note_when_vip",
          targetField: "discount_note",
          effect: "hidden",
          expression: "is_vip == true",
        },
      ]);
      expect(Object.keys(targetModel?.uiRules?.[0] ?? {})).not.toContain("id");
    } finally {
      await deleteRule(ruleId);
    }
  });

  it("T37: disabled rules are skipped during evaluation and excluded from /catalog uiRules", async () => {
    const rComp = await createRule({
      name: "disabled_computed",
      label: "Disabled Computed",
      kind: "computed",
      targetField: "subtotal",
      expression: "999",
      enabled: false,
    });
    const rCompId = rComp.json<{ id: string }>().id;

    const rUi = await createRule({
      name: "disabled_ui",
      label: "Disabled UI",
      kind: "ui_condition",
      targetField: "discount_note",
      uiEffect: "readonly",
      expression: "true",
      enabled: false,
    });
    const rUiId = rUi.json<{ id: string }>().id;

    try {
      const c1 = await app.inject({
        method: "POST",
        url: `/data/${appApiName}/${modelApiName}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { qty: 1, unit_price: "10.00" },
      });
      expect(c1.statusCode).toBe(201);
      expect(c1.json<{ data: { subtotal: string | null } }>().data.subtotal).toBeNull();

      const catRes = await app.inject({
        method: "GET",
        url: "/catalog",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      const body = catRes.json<{
        apps: Array<{
          apiName: string;
          models: Array<{ apiName: string; uiRules?: unknown[] }>;
        }>;
      }>();
      const targetModel = body.apps
        .find((a) => a.apiName === appApiName)
        ?.models.find((m) => m.apiName === modelApiName);
      expect(targetModel?.uiRules).toEqual([]);
    } finally {
      await deleteRule(rCompId);
      await deleteRule(rUiId);
    }
  });

  it("T38: expression engine enforces max length 2000, max AST depth 20, division by zero, and unknown function", () => {
    const tooLong = "1 + ".repeat(501) + "1";
    expect(tooLong.length).toBeGreaterThan(MAX_EXPRESSION_LENGTH);
    expect(() => parseExpression(tooLong)).toThrow(ExpressionSyntaxError);

    // Depth 21 (20 unary negations + 1 literal = depth 21) -> throws
    const tooDeep = "-".repeat(MAX_EXPRESSION_AST_DEPTH) + "1";
    expect(() => parseExpression(tooDeep)).toThrow(ExpressionSyntaxError);

    expect(() => evaluateExpression("10 / 0", {})).toThrow(ExpressionEvaluationError);
    expect(() => evaluateExpression("eval('1')", {})).toThrow(ExpressionEvaluationError);
  });
});
