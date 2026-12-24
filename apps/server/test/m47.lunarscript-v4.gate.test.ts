import type { AuthUser } from "@erp/shared";
import { describe, expect, it } from "vitest";
import { buildXlsxBuffer, parseXlsxBuffer } from "../src/data/xlsx.js";
import { compileScriptTs } from "../src/scripting/compiler.js";
import { ScriptError } from "../src/scripting/errors.js";
import { runSandboxedScript, type HostBridgeHandler } from "../src/scripting/runner.js";
import { generateScriptTypeDefinitions, type TypegenAppInput } from "../src/scripting/typegen.js";

function compileOrThrow(sourceTs: string): string {
  const compiled = compileScriptTs(sourceTs);
  if (!compiled.ok) {
    throw new Error(
      `Script compile failed: ${compiled.diagnostics.map((d) => d.message).join("; ")}`,
    );
  }
  return compiled.compiledJs;
}

const TEST_USER: AuthUser = {
  id: "47000000-0000-4000-8000-000000000001",
  username: "lunar_tester",
  email: "lunar@example.com",
  roles: ["sales_user"],
  active: true,
};

describe("M47 Scripting v4 (LunarScript) Runtime & Deep Platform Integration (T84-T89)", () => {
  it("T84: rel(field), lines(field), and relOf() resolve 1-hop M2O/O2M records via host bridge with ACL/company context", async () => {
    const calls: Array<{ method: string; args: unknown }> = [];

    const hostHandlers: Record<string, HostBridgeHandler> = {
      "rel.resolve": (rawArgs) => {
        calls.push({ method: "rel.resolve", args: rawArgs });
        const args = rawArgs as { field?: string; record?: Record<string, unknown> };
        if (args.field === "partner_id") {
          if (args.record?.partner_id === null) {
            return Promise.resolve(null);
          }
          return Promise.resolve({
            id: "partner-1",
            name: "Acme Corp",
            company_id: "comp-1",
          });
        }
        return Promise.reject(
          new ScriptError("PERMISSION_DENIED", "Caller lacks read ACL on target model", 403),
        );
      },
      "rel.lines": (rawArgs) => {
        calls.push({ method: "rel.lines", args: rawArgs });
        return Promise.resolve([
          { id: "line-1", qty: "2", price: "10.00" },
          { id: "line-2", qty: "3", price: "5.50" },
        ]);
      },
    };

    const compiledJs = compileOrThrow(`
      const partner = rel("partner_id");
      const orderLines = lines("order_lines", { limit: 10 });
      const crossPartner = relOf(env.sales.order, { id: "ord-2", partner_id: "partner-1" }, "partner_id");
      return { partner, orderLines, crossPartner };
    `);

    const runRes = await runSandboxedScript({
      compiledJs,
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1", partner_id: "partner-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });

    expect(runRes.status).toBe("ok");
    const output = runRes.result as {
      partner: { id: string; name: string } | null;
      orderLines: Array<{ id: string }>;
      crossPartner: { id: string } | null;
    };
    expect(output.partner?.name).toBe("Acme Corp");
    expect(output.orderLines).toHaveLength(2);
    expect(output.crossPartner?.id).toBe("partner-1");
    expect(calls.map((c) => c.method)).toEqual(["rel.resolve", "rel.lines", "rel.resolve"]);

    const deniedRes = await runSandboxedScript({
      compiledJs: compileOrThrow(`return rel("secret_ref");`),
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1", secret_ref: "sec-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });

    expect(deniedRes.status).toBe("error");
    expect(deniedRes.errorCode).toBe("PERMISSION_DENIED");
    expect(deniedRes.errorStatusCode).toBe(403);
  });

  it("T85: chainable ui.hide().readonly().require().toast().redirect() emits fieldOverrides & uiEffects while preserving ui.setField", async () => {
    const compiledJs = compileOrThrow(`
      ui.hide("internal_note")
        .show("customer_note")
        .readonly("total")
        .require("due_date")
        .label("due_date", "Payment Due")
        .value("status", "review")
        .setField("discount", "5.00")
        .toast("Ready for review", "info")
        .notify("Heads up")
        .redirect("/apps/sales/order");
      return { chained: true };
    `);

    const runRes = await runSandboxedScript({
      compiledJs,
      ctx: {
        trigger: "on_load",
        dryRun: true,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
    });

    expect(runRes.status).toBe("ok");
    expect(runRes.fieldOverrides?.internal_note?.hidden).toBe(true);
    expect(runRes.fieldOverrides?.customer_note?.hidden).toBe(false);
    expect(runRes.fieldOverrides?.total?.readOnly).toBe(true);
    expect(runRes.fieldOverrides?.due_date?.required).toBe(true);
    expect(runRes.fieldOverrides?.due_date?.label).toBe("Payment Due");
    expect(runRes.fieldOverrides?.status?.value).toBe("review");
    expect(runRes.fieldOverrides?.discount?.value).toBe("5.00");
    expect(runRes.uiEffects).toEqual([
      { type: "toast", message: "Ready for review", variant: "info" },
      { type: "toast", message: "Heads up", variant: "info" },
      { type: "navigate", path: "/apps/sales/order" },
    ]);
  });

  it("T86: chatter.note/activity, workflow.go, and notify.user execute in action triggers and are blocked in readOnly / dryRun", async () => {
    const calls: string[] = [];
    const hostHandlers: Record<string, HostBridgeHandler> = {
      "orm.logNote": () => {
        calls.push("orm.logNote");
        return Promise.resolve({ id: "note-1" });
      },
      "orm.scheduleActivity": () => {
        calls.push("orm.scheduleActivity");
        return Promise.resolve({ id: "act-1" });
      },
      "orm.transition": () => {
        calls.push("orm.transition");
        return Promise.resolve({ id: "ord-1", state: "confirmed" });
      },
      "notify.send": () => {
        calls.push("notify.send");
        return Promise.resolve(1);
      },
    };

    const actionJs = compileOrThrow(`
      const note = chatter.note("Approved by manager");
      const act = chatter.activity("Follow up", { type: "todo", dueDays: 2 });
      const next = workflow.go("confirm");
      const sent = notify.user("user-99", "Order Confirmed", "Order #1 confirmed", "/apps/sales/order/ord-1");
      return { note, act, next, sent };
    `);

    const okRes = await runSandboxedScript({
      compiledJs: actionJs,
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });

    expect(okRes.status).toBe("ok");
    expect(calls).toEqual(["orm.logNote", "orm.scheduleActivity", "orm.transition", "notify.send"]);

    for (const [trigger, dryRun] of [
      ["action", true],
      ["on_load", false],
      ["field_change", false],
      ["before_update", false],
    ] as const) {
      const blockedRes = await runSandboxedScript({
        compiledJs: compileOrThrow(`return chatter.note("Should fail");`),
        ctx: {
          trigger,
          dryRun,
          app: "sales",
          model: "order",
          record: { id: "ord-1" },
          previous: null,
          user: { id: TEST_USER.id, roles: TEST_USER.roles },
          companyId: "comp-1",
        },
        hostHandlers,
      });

      expect(blockedRes.status).toBe("error");
      expect(blockedRes.errorCode).toBe("SCRIPT_READ_ONLY");
      expect(blockedRes.errorStatusCode).toBe(403);
    }
  });

  it("T87: calc.sum/avg/min/max/pct/round/money perform exact Decimal math with zero float drift", async () => {
    const compiledJs = compileOrThrow(`
      const rows = [
        { amount: "0.1" },
        { amount: "0.2" },
        { amount: "0.3" },
      ];
      return {
        sum: calc.sum(rows, "amount"),
        avg: calc.avg(rows, "amount"),
        min: calc.min(rows, "amount"),
        max: calc.max(rows, "amount"),
        pct: calc.pct("19.99", "15", 2),
        round: calc.round("1.005", 2, "HALF_UP"),
        money: calc.money("1234.567"),
        emptyAvg: calc.avg([], "amount"),
      };
    `);

    const runRes = await runSandboxedScript({
      compiledJs,
      ctx: {
        trigger: "action",
        dryRun: true,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
    });

    expect(runRes.status).toBe("ok");
    expect(runRes.result).toEqual({
      sum: "0.6",
      avg: "0.200000",
      min: "0.1",
      max: "0.3",
      pct: "3.00",
      round: "1.01",
      money: "1234.57",
      emptyAvg: null,
    });
  });

  it("T88: pdf.render & excel.export generate real document outputs, enforce readOnly/dryRun block, 1-call cap, and 2000-row cap", async () => {
    let pdfCalls = 0;
    let excelCalls = 0;

    const xlsxBuffer = await buildXlsxBuffer({
      columns: ["id", "name"],
      rows: [["ord-1", "Alpha"]],
      sheetName: "order",
    });
    const parsedXlsx = await parseXlsxBuffer(xlsxBuffer);
    expect(parsedXlsx.headers).toEqual(["id", "name"]);
    expect(parsedXlsx.rows).toEqual([["ord-1", "Alpha"]]);

    const hostHandlers: Record<string, HostBridgeHandler> = {
      "pdf.render": () => {
        pdfCalls += 1;
        if (pdfCalls > 1) {
          return Promise.reject(
            new ScriptError(
              "SCRIPT_DB_LIMIT",
              "pdf.render exceeded maximum of 1 call per script run",
              400,
            ),
          );
        }
        return Promise.resolve({
          attachmentId: "att-pdf-1",
          fileName: "invoice.pdf",
          sizeBytes: 1024,
        });
      },
      "excel.export": (rawArgs) => {
        const args = rawArgs as { limit?: number };
        if (typeof args.limit === "number" && args.limit > 2000) {
          return Promise.reject(
            new ScriptError(
              "INVALID_INPUT",
              "excel.export limit must be an integer between 1 and 2000",
              400,
            ),
          );
        }
        excelCalls += 1;
        if (excelCalls > 1) {
          return Promise.reject(
            new ScriptError(
              "SCRIPT_DB_LIMIT",
              "excel.export exceeded maximum of 1 call per script run",
              400,
            ),
          );
        }
        return Promise.resolve({
          attachmentId: "att-xlsx-1",
          fileName: "orders.xlsx",
          sizeBytes: xlsxBuffer.byteLength,
          rowCount: 1,
        });
      },
    };

    const okRes = await runSandboxedScript({
      compiledJs: compileOrThrow(`
        const p = pdf.render("order_invoice", { fileName: "invoice.pdf" });
        const x = excel.export(env.sales.order, { limit: 100, fileName: "orders.xlsx" });
        return { p, x };
      `),
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });

    expect(okRes.status).toBe("ok");
    expect(okRes.result).toEqual({
      p: { attachmentId: "att-pdf-1", fileName: "invoice.pdf", sizeBytes: 1024 },
      x: {
        attachmentId: "att-xlsx-1",
        fileName: "orders.xlsx",
        sizeBytes: xlsxBuffer.byteLength,
        rowCount: 1,
      },
    });

    const dryRunBlocked = await runSandboxedScript({
      compiledJs: compileOrThrow(`return pdf.render("order_invoice");`),
      ctx: {
        trigger: "action",
        dryRun: true,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });
    expect(dryRunBlocked.status).toBe("error");
    expect(dryRunBlocked.errorCode).toBe("SCRIPT_READ_ONLY");
    expect(dryRunBlocked.errorStatusCode).toBe(403);

    const rowCapBlocked = await runSandboxedScript({
      compiledJs: compileOrThrow(`return excel.export("sales.order", { limit: 5000 });`),
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });
    expect(rowCapBlocked.status).toBe("error");
    expect(rowCapBlocked.errorCode).toBe("INVALID_INPUT");

    const callCapBlocked = await runSandboxedScript({
      compiledJs: compileOrThrow(`
        pdf.render("order_invoice");
        return pdf.render("order_invoice");
      `),
      ctx: {
        trigger: "action",
        dryRun: false,
        app: "sales",
        model: "order",
        record: { id: "ord-1" },
        previous: null,
        user: { id: TEST_USER.id, roles: TEST_USER.roles },
        companyId: "comp-1",
      },
      hostHandlers,
    });
    expect(callCapBlocked.status).toBe("error");
    expect(callCapBlocked.errorCode).toBe("SCRIPT_DB_LIMIT");
  });

  it("T89: generateScriptTypeDefinitions emits full LunarScript v4 declarations with model-aware rel/lines overloads", () => {
    const apps: TypegenAppInput[] = [
      {
        id: "app-sales",
        apiName: "sales",
        models: [
          {
            id: "model-partner",
            apiName: "partner",
            scope: "company",
            fields: [{ apiName: "name", type: "text", required: true, config: {} }],
          },
          {
            id: "model-line",
            apiName: "order_line",
            scope: "company",
            fields: [{ apiName: "qty", type: "decimal", required: true, config: {} }],
          },
          {
            id: "model-order",
            apiName: "order",
            scope: "company",
            fields: [
              {
                apiName: "partner_id",
                type: "many_to_one",
                required: false,
                config: { targetModelId: "model-partner" },
              },
              {
                apiName: "order_lines",
                type: "one_to_many",
                required: false,
                config: { targetModelId: "model-line" },
              },
            ],
          },
        ],
      },
    ];

    const dts = generateScriptTypeDefinitions(apps, {
      appId: "app-sales",
      modelId: "model-order",
      trigger: "action",
    });

    expect(dts).toContain("interface UiApi {");
    expect(dts).toContain("hide(field: string): UiApi;");
    expect(dts).toContain("readonly(field: string, flag?: boolean): UiApi;");
    expect(dts).toContain("require(field: string, flag?: boolean): UiApi;");
    expect(dts).toContain("redirect(path: string): UiApi;");
    expect(dts).toContain(
      'declare function rel(fieldApiName: "partner_id"): Model_sales_partner | null;',
    );
    expect(dts).toContain(
      'declare function lines(fieldApiName: "order_lines", opts?: RelLinesOptions): Model_sales_order_line[];',
    );
    expect(dts).toContain("declare function relOf(");
    expect(dts).toContain("declare const chatter: {");
    expect(dts).toContain("declare const workflow: {");
    expect(dts).toContain(
      "user(userId: string, title: string, body: string, linkPath?: string): number;",
    );
    expect(dts).toContain("declare const pdf: {");
    expect(dts).toContain("declare const excel: {");
    expect(dts).toContain("declare const calc: {");
  });
});
