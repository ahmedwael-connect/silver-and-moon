import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Decimal, decimal } from "@erp/shared";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb } from "../src/db/client.js";
import { compileScriptSource } from "../src/scripting/compiler.js";
import { ScriptError } from "../src/scripting/errors.js";
import { runSandboxedScript } from "../src/scripting/runner.js";
import { createTestDatabase } from "./helpers/pg.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");

const ADMIN_TOKEN = "test-only-dev-api-token-silver-and-moon-01";
const READER_TOKEN = "reader-token-for-m5a-tests-123456";

describe("M5a Scripting Runtime, Exact Decimal & Script Storage (T01-T16)", () => {
  it("T01: exact Decimal arithmetic in @erp/shared handles financial precision, rounding modes, and errors", () => {
    expect(decimal("0.1").add("0.2").toString()).toBe("0.3");
    expect(decimal("123456789012345678.90").add("0.10").toString()).toBe("123456789012345679");
    expect(decimal("100.00").sub("99.99").toString()).toBe("0.01");
    expect(decimal("19.99").mul("3").toString()).toBe("59.97");
    expect(decimal("10").div("3", 4, "HALF_UP").toString()).toBe("3.3333");
    expect(decimal("2.5").round(0, "HALF_UP").toString()).toBe("3");
    expect(decimal("2.5").round(0, "HALF_EVEN").toString()).toBe("2");
    expect(decimal("3.5").round(0, "HALF_EVEN").toString()).toBe("4");
    expect(decimal("2.1").round(0, "UP").toString()).toBe("3");
    expect(decimal("2.9").round(0, "DOWN").toString()).toBe("2");
    expect(decimal("5").toFixed(2)).toBe("5.00");
    expect(Decimal.sum(["1.10", "2.20", "3.30"]).toFixed(2)).toBe("6.60");
    expect(Decimal.min(["10.5", "2.3", "9"]).toString()).toBe("2.3");
    expect(Decimal.max(["10.5", "2.3", "9"]).toString()).toBe("10.5");

    expect(() => decimal("abc")).toThrow(/Invalid Decimal/);
    expect(() => decimal(Number.NaN)).toThrow(/Invalid Decimal/);
    expect(() => decimal("10").div("0")).toThrow(/Division by zero/);
  });

  it("T02: exact Decimal arithmetic inside QuickJS sandbox matches @erp/shared", async () => {
    const compiled = await compileScriptSource(`
      const sum = Decimal("0.1").add("0.2").toString();
      const halfEven = new Decimal("2.5").round(0, "HALF_EVEN").toString();
      const div = Decimal("10").div("4", 2, "HALF_UP").toFixed(2);
      const total = Decimal.sum(["1.25", "2.75"]).toFixed(2);
      return { sum, halfEven, div, total };
    `);

    const res = await runSandboxedScript({ compiledJs: compiled, ctx: {} });
    expect(res.status).toBe("ok");
    expect(res.result).toEqual({
      sum: "0.3",
      halfEven: "2",
      div: "2.50",
      total: "4.00",
    });
  });

  it("T03: migration 008 creates _sys_scripts, _sys_script_versions, and _sys_script_logs with FKs and unique constraints", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    try {
      const appId = "1111222233334444";
      await db
        .insertInto("_sys_apps")
        .values({ id: appId, api_name: "sales", label: "Sales" })
        .execute();

      const scriptId = "aaaa1111bbbb2222";
      await db
        .insertInto("_sys_scripts")
        .values({
          id: scriptId,
          app_id: appId,
          model_id: null,
          name: "calc_total",
          label: "Calc Total",
          trigger: "before_create",
          source_ts: "return {};",
          compiled_js: "return {};",
        })
        .execute();

      await db
        .insertInto("_sys_script_versions")
        .values({
          id: "cccc1111dddd2222",
          script_id: scriptId,
          revision: 1,
          source_ts: "return {};",
          compiled_js: "return {};",
        })
        .execute();

      await db
        .insertInto("_sys_script_logs")
        .values({
          script_id: scriptId,
          script_name: "calc_total",
          revision: 1,
          trigger: "before_create",
          status: "ok",
          duration_ms: 4,
        })
        .execute();

      // Deleting script cascades versions, preserves logs with script_id = null
      await db.deleteFrom("_sys_scripts").where("id", "=", scriptId).execute();

      const versions = await db
        .selectFrom("_sys_script_versions")
        .select(["id"])
        .where("script_id", "=", scriptId)
        .execute();
      expect(versions).toHaveLength(0);

      const logs = await db
        .selectFrom("_sys_script_logs")
        .select(["script_id", "script_name"])
        .where("script_name", "=", "calc_total")
        .execute();
      expect(logs).toHaveLength(1);
      expect(logs[0]?.script_id).toBeNull();
    } finally {
      await db.destroy();
      await testDb.stop();
    }
  });

  it("T04: restricted-subset compiler transpiles valid TS and rejects forbidden constructs, syntax errors, and oversized scripts", async () => {
    const valid = await compileScriptSource(`
      interface Line { qty: string; price: string; }
      const line: Line = ctx.record as Line;
      return { total: Decimal(line.qty).mul(line.price).toFixed(2) };
    `);
    expect(valid).toContain("__sm_script_entry");

    const forbiddenSamples = [
      "eval('1+1')",
      "new Function('return 1')()",
      "import fs from 'node:fs';",
      "const f = require('fs');",
      "return process.env;",
      "const obj: Record<string, unknown> = {}; obj.__proto__ = {};",
      "return ({}).constructor.constructor('return 1')();",
    ];
    for (const bad of forbiddenSamples) {
      await expect(compileScriptSource(bad)).rejects.toMatchObject({
        code: "SCRIPT_FORBIDDEN_CONSTRUCT",
      });
    }

    await expect(compileScriptSource("const x: = ;")).rejects.toMatchObject({
      code: "SCRIPT_SYNTAX_ERROR",
    });

    const oversized = "const a = 1;\n".repeat(6000);
    await expect(compileScriptSource(oversized)).rejects.toBeInstanceOf(ScriptError);
  });

  it("T05: sandbox happy path transforms ctx.record, logs info, and uses deterministic ctx.now()", async () => {
    const compiled = await compileScriptSource(`
      const rec = ctx.record as { amount: string; taxRate: string };
      const tax = Decimal(rec.amount).mul(rec.taxRate).round(2, "HALF_UP");
      log.info("Calculated tax", tax.toFixed(2));
      return {
        tax: tax.toFixed(2),
        at: ctx.now(),
      };
    `);

    const res = await runSandboxedScript({
      compiledJs: compiled,
      nowIso: "2026-11-26T12:00:00.000Z",
      ctx: { record: { amount: "199.95", taxRate: "0.14" } },
    });

    expect(res.status).toBe("ok");
    expect(res.result).toEqual({
      tax: "27.99",
      at: "2026-11-26T12:00:00.000Z",
    });
    expect(res.logs).toEqual([{ level: "info", message: "Calculated tax 27.99" }]);
  });

  it("T06: abort(code, message, fieldErrors) halts execution with status aborted and structured field errors", async () => {
    const compiled = await compileScriptSource(`
      abort("NEGATIVE_TOTAL", "Total must be positive", [
        { field: "total", code: "MIN_VALUE", message: "Must be > 0" }
      ]);
      return { unreachable: true };
    `);

    const res = await runSandboxedScript({ compiledJs: compiled, ctx: {} });
    expect(res.status).toBe("aborted");
    expect(res.errorCode).toBe("SCRIPT_ABORTED".replace("SCRIPT_ABORTED", "NEGATIVE_TOTAL"));
    expect(res.errorMessage).toBe("Total must be positive");
    expect(res.fieldErrors).toEqual([
      { field: "total", code: "MIN_VALUE", message: "Must be > 0" },
    ]);
  });

  it("T07: CPU timeout safety rail interrupts infinite loops without blocking the main event loop", async () => {
    const compiled = await compileScriptSource(`while (true) {}`);
    const started = Date.now();
    const res = await runSandboxedScript({
      compiledJs: compiled,
      ctx: {},
      timeoutMs: 120,
    });
    const elapsed = Date.now() - started;
    expect(res.status).toBe("timeout");
    expect(res.errorCode).toBe("SCRIPT_TIMEOUT");
    expect(elapsed).toBeLessThan(2000);
  });

  it("T08: memory limit safety rail stops runaway allocations cleanly", async () => {
    const compiled = await compileScriptSource(`
      const buf = new Uint8Array(8 * 1024 * 1024);
      return buf.byteLength;
    `);

    const res = await runSandboxedScript({
      compiledJs: compiled,
      ctx: {},
      memoryLimitBytes: 2 * 1024 * 1024,
      timeoutMs: 2000,
    });

    expect(res.status).toBe("memory_limit");
    expect(res.errorCode).toBe("SCRIPT_MEMORY_LIMIT");
  });

  it("T09: sandbox blocks host globals, eval, and prototype pollution across runs", async () => {
    // Pass raw JS directly to QuickJS to verify runtime isolation independently of the static compiler guard
    const rawEscapeJs = `
      var results = {};
      results.hasProcess = typeof globalThis.process;
      results.hasRequire = typeof globalThis.require;
      results.hasFetch = typeof globalThis.fetch;
      results.hasEval = typeof globalThis.eval;
      try {
        Object.prototype.polluted = "yes";
      } catch (e) {
        results.protoFrozen = true;
      }
      return results;
    `;

    const r1 = await runSandboxedScript({ compiledJs: rawEscapeJs, ctx: {} });
    expect(r1.status).toBe("ok");
    expect(r1.result).toEqual({
      hasProcess: "undefined",
      hasRequire: "undefined",
      hasFetch: "undefined",
      hasEval: "undefined",
      protoFrozen: true,
    });
    expect((Object.prototype as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("T10: SharedArrayBuffer + Atomics.wait synchronous host-call bridge resolves async main-thread handlers cleanly", async () => {
    const compiled = await compileScriptSource(`
      const raw = __hostCall("lookupTax", JSON.stringify({ code: "EG_VAT" }));
      const data = JSON.parse(raw) as { rate: string };
      return { gross: Decimal("100").mul(Decimal("1").add(data.rate)).toFixed(2) };
    `);

    const res = await runSandboxedScript({
      compiledJs: compiled,
      ctx: {},
      hostHandlers: {
        lookupTax: async (args) => {
          await new Promise((r) => setTimeout(r, 5));
          const input = args as { code: string };
          return { code: input.code, rate: "0.14" };
        },
      },
    });

    expect(res.status).toBe("ok");
    expect(res.result).toEqual({ gross: "114.00" });
  });

  it("T11: log redaction strips secret keys and caps log entries at 50", async () => {
    const compiled = await compileScriptSource(`
      log.info({ username: "alice", password: "my-secret-password", apiToken: "tok_123" });
      for (let i = 0; i < 120; i += 1) {
        log.info("entry", i);
      }
      return true;
    `);

    const res = await runSandboxedScript({ compiledJs: compiled, ctx: {} });
    expect(res.status).toBe("ok");
    expect(res.logs).toHaveLength(50);
    expect(res.logs[0]?.message).toContain("[REDACTED]");
    expect(res.logs[0]?.message).not.toContain("my-secret-password");
    expect(res.logs[0]?.message).not.toContain("tok_123");
  });

  it("T12: /meta/scripts CRUD enforces admin role and SCRIPT_NAME_TAKEN", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    const app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [{ token: READER_TOKEN, id: "dev-reader", roles: ["reader"] }],
      scryptN: 1024,
    });

    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { apiName: "inv", label: "Inventory" },
      });
      expect(appRes.statusCode).toBe(201);
      const createdApp = appRes.json<{ id: string }>();

      // Non-admin receives 403
      const forbidden = await app.inject({
        method: "GET",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${READER_TOKEN}` },
      });
      expect(forbidden.statusCode).toBe(403);

      // Create script
      const createRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "validate_qty",
          label: "Validate Quantity",
          trigger: "before_create",
          sourceTs: `return { ok: true };`,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const script = createRes.json<{ id: string; revision: number }>();
      expect(script.revision).toBe(1);

      // Duplicate name -> 409 SCRIPT_NAME_TAKEN
      const dupRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "validate_qty",
          label: "Duplicate",
          trigger: "before_create",
          sourceTs: `return { ok: true };`,
        },
      });
      expect(dupRes.statusCode).toBe(409);
      expect(dupRes.json<{ error: { code: string } }>().error.code).toBe("SCRIPT_NAME_TAKEN");

      // List & Get
      const listRes = await app.inject({
        method: "GET",
        url: `/meta/scripts?appId=${createdApp.id}&withTotal=true`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json<{ page: { total: number } }>().page.total).toBe(1);
    } finally {
      await app.close();
      await db.destroy();
      await testDb.stop();
    }
  });

  it("T13: PATCH /meta/scripts/:id enforces baseRevision concurrency (409 PLAN_STALE) and records immutable versions", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    const app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      scryptN: 1024,
    });

    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { apiName: "acc", label: "Accounting" },
      });
      const createdApp = appRes.json<{ id: string }>();

      const createRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "round_amount",
          label: "Round Amount",
          trigger: "before_create",
          sourceTs: `return { v: 1 };`,
        },
      });
      const script = createRes.json<{ id: string; revision: number }>();

      const patchRes = await app.inject({
        method: "PATCH",
        url: `/meta/scripts/${script.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          baseRevision: 1,
          sourceTs: `return { v: 2 };`,
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json<{ revision: number }>().revision).toBe(2);

      // Stale baseRevision -> 409 PLAN_STALE
      const staleRes = await app.inject({
        method: "PATCH",
        url: `/meta/scripts/${script.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          baseRevision: 1,
          sourceTs: `return { v: 3 };`,
        },
      });
      expect(staleRes.statusCode).toBe(409);
      expect(staleRes.json<{ error: { code: string } }>().error.code).toBe("PLAN_STALE");

      const versionsRes = await app.inject({
        method: "GET",
        url: `/meta/scripts/${script.id}/versions`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(versionsRes.statusCode).toBe(200);
      const versions = versionsRes.json<{ data: Array<{ revision: number; sourceTs: string }> }>()
        .data;
      expect(versions.map((v) => v.revision)).toEqual([2, 1]);
    } finally {
      await app.close();
      await db.destroy();
      await testDb.stop();
    }
  });

  it("T14: POST /meta/scripts/:id/test dry-runs in QuickJS and logs execution", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    const app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      scryptN: 1024,
    });

    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { apiName: "pos", label: "POS" },
      });
      const createdApp = appRes.json<{ id: string }>();

      const createRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "pos_discount",
          label: "POS Discount",
          trigger: "action",
          sourceTs: `
            const r = ctx.record as { total: string };
            log.info("Applying 10% discount");
            return { discounted: Decimal(r.total).mul("0.9").toFixed(2) };
          `,
        },
      });
      const script = createRes.json<{ id: string }>();

      const testRes = await app.inject({
        method: "POST",
        url: `/meta/scripts/${script.id}/test`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { record: { total: "200.00" } },
      });
      expect(testRes.statusCode).toBe(200);
      const body = testRes.json<{
        status: string;
        result: unknown;
        logs: Array<{ message: string }>;
      }>();
      expect(body.status).toBe("ok");
      expect(body.result).toEqual({ discounted: "180.00" });
      expect(body.logs[0]?.message).toBe("Applying 10% discount");
    } finally {
      await app.close();
      await db.destroy();
      await testDb.stop();
    }
  });

  it("T15: GET /meta/scripts/:id/logs returns paged, redacted logs newest-first", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    const app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      scryptN: 1024,
    });

    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { apiName: "hr", label: "HR" },
      });
      const createdApp = appRes.json<{ id: string }>();

      const createRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "hr_audit",
          label: "HR Audit",
          trigger: "after_create",
          sourceTs: `
            log.info({ password: "secret-user-pass", ok: true });
            if ((ctx.record as { fail?: boolean }).fail) {
              abort("HR_BLOCK", "Blocked by HR");
            }
            return { done: true };
          `,
        },
      });
      const script = createRes.json<{ id: string }>();

      await app.inject({
        method: "POST",
        url: `/meta/scripts/${script.id}/test`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { record: {} },
      });
      await app.inject({
        method: "POST",
        url: `/meta/scripts/${script.id}/test`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { record: { fail: true } },
      });

      const logsRes = await app.inject({
        method: "GET",
        url: `/meta/scripts/${script.id}/logs?withTotal=true`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(logsRes.statusCode).toBe(200);
      const body = logsRes.json<{
        data: Array<{ status: string; logs: Array<{ message: string }> }>;
        page: { total: number };
      }>();
      expect(body.page.total).toBe(2);
      expect(body.data[0]?.status).toBe("aborted");
      expect(body.data[1]?.status).toBe("ok");
      expect(JSON.stringify(body.data)).not.toContain("secret-user-pass");
      expect(JSON.stringify(body.data)).toContain("[REDACTED]");
    } finally {
      await app.close();
      await db.destroy();
      await testDb.stop();
    }
  });

  it("T16: DELETE /meta/scripts/:id preserves logs and compiled production worker runs cleanly under node --conditions=production", async () => {
    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    const app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      scryptN: 1024,
    });

    try {
      const appRes = await app.inject({
        method: "POST",
        url: "/meta/apps",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { apiName: "mfg", label: "Manufacturing" },
      });
      const createdApp = appRes.json<{ id: string }>();

      const createRes = await app.inject({
        method: "POST",
        url: "/meta/scripts",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          appId: createdApp.id,
          name: "bom_check",
          label: "BOM Check",
          trigger: "before_update",
          sourceTs: `return { checked: true };`,
        },
      });
      const script = createRes.json<{ id: string }>();

      await app.inject({
        method: "POST",
        url: `/meta/scripts/${script.id}/test`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: { record: {} },
      });

      const delRes = await app.inject({
        method: "DELETE",
        url: `/meta/scripts/${script.id}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      });
      expect(delRes.statusCode).toBe(204);

      const preservedLogs = await db
        .selectFrom("_sys_script_logs")
        .select(["script_id", "script_name"])
        .where("script_name", "=", "bom_check")
        .execute();
      expect(preservedLogs).toHaveLength(1);
      expect(preservedLogs[0]?.script_id).toBeNull();

      // Verify compiled production runner works under node --conditions=production
      const prodCheck = spawnSync(
        process.execPath,
        [
          "--conditions=production",
          "-e",
          `import { runSandboxedScript } from "./apps/server/dist/scripting/runner.js";
           const r = await runSandboxedScript({ compiledJs: "return { prod: Decimal('1.5').mul('2').toString() };", ctx: {} });
           if (r.status !== "ok" || r.result?.prod !== "3") process.exit(1);`,
        ],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );
      expect(prodCheck.status).toBe(0);
    } finally {
      await app.close();
      await db.destroy();
      await testDb.stop();
    }
  });
});
