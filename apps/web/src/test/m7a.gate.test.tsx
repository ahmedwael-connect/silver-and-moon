import { SCRIPT_TRIGGERS, type ScriptDto } from "@erp/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import "@/lib/i18n";
import {
  isScriptDirty,
  MONACO_TS_DIAGNOSTICS_OPTIONS,
  parseSampleJsonObject,
  parseWatchFieldsInput,
  SCRIPT_STARTER_TEMPLATES,
} from "@/features/builder/scripts/script-editor-helpers";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { dryRunScript, fetchScriptTypes, listScripts } from "@/lib/api/scripts";

describe("M7a Script Editor Web Unit Tests (V53-V56)", () => {
  it("V53: SCRIPT_STARTER_TEMPLATES and parseSampleJsonObject handle all triggers and reject non-object JSON", () => {
    for (const trigger of SCRIPT_TRIGGERS) {
      expect(SCRIPT_STARTER_TEMPLATES[trigger]).toBeTypeOf("string");
      expect(SCRIPT_STARTER_TEMPLATES[trigger].length).toBeGreaterThan(10);
    }

    expect(parseSampleJsonObject("")).toEqual({ ok: true, value: {} });
    expect(parseSampleJsonObject('{"qty": 5}')).toEqual({ ok: true, value: { qty: 5 } });

    expect(parseSampleJsonObject("{bad json")).toEqual({ ok: false, errorKey: "invalidJson" });
    expect(parseSampleJsonObject("[1, 2, 3]")).toEqual({ ok: false, errorKey: "mustBeObject" });
    expect(parseSampleJsonObject("123")).toEqual({ ok: false, errorKey: "mustBeObject" });
    expect(parseSampleJsonObject('"hello"')).toEqual({ ok: false, errorKey: "mustBeObject" });
    expect(parseSampleJsonObject("null")).toEqual({ ok: false, errorKey: "mustBeObject" });
  });

  it("V54: parseWatchFieldsInput, isScriptDirty, and MONACO_TS_DIAGNOSTICS_OPTIONS behave deterministically", () => {
    expect(parseWatchFieldsInput("")).toEqual({ ok: true, value: null });
    expect(parseWatchFieldsInput(" qty , unit_price , qty ")).toEqual({
      ok: true,
      value: ["qty", "unit_price"],
    });
    expect(parseWatchFieldsInput("qty, BadField")).toEqual({
      ok: false,
      invalidField: "BadField",
    });

    const saved: ScriptDto = {
      id: "scr_1",
      appId: "app_1",
      modelId: "mod_1",
      name: "calc_total",
      label: "Calc Total",
      trigger: "before_create",
      watchFields: null,
      sourceTs: "return {};",
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-11-27T00:00:00.000Z",
      updatedAt: "2026-11-27T00:00:00.000Z",
    };

    expect(
      isScriptDirty(saved, {
        label: "Calc Total",
        sourceTs: "return {};",
        enabled: true,
        watchFields: null,
      }),
    ).toBe(false);

    expect(
      isScriptDirty(saved, {
        label: "Calc Total",
        sourceTs: "return { ok: true };",
        enabled: true,
        watchFields: null,
      }),
    ).toBe(true);

    expect(MONACO_TS_DIAGNOSTICS_OPTIONS.diagnosticCodesToIgnore).toContain(1108);
    expect(MONACO_TS_DIAGNOSTICS_OPTIONS.noSemanticValidation).toBe(false);
    expect(MONACO_TS_DIAGNOSTICS_OPTIONS.noSyntaxValidation).toBe(false);
  });

  it("V55: scripts API client validates responses via @erp/shared Zod schemas", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          dts: "declare const ctx: Record<string, unknown>;",
          generatedAt: "2026-11-27T00:00:00.000Z",
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    const types = await fetchScriptTypes({ appId: "app_1" });
    expect(types.dts).toContain("declare const ctx");

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [],
          page: { limit: 50, offset: 0, hasMore: false },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const list = await listScripts({ appId: "app_1" });
    expect(list.data).toEqual([]);

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "ok",
          result: { total: 42 },
          logs: [{ level: "info", message: "computed" }],
          durationMs: 12,
          errorCode: null,
          errorMessage: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const dryRun = await dryRunScript("scr_1", {
      record: { qty: 2 },
      sourceTs: "return { total: 42 };",
    });
    expect(dryRun.result).toEqual({ total: 42 });

    fetchSpy.mockRestore();
  });

  it("V56: ScriptTestPanel validates JSON inputs and renders dry-run output", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<ScriptTestPanel scriptId="scr_1" sourceTs="return { doubled: 10 };" />);

    const recordInput = screen.getByLabelText(/Sample record/i);
    await user.clear(recordInput);
    await user.click(recordInput);
    await user.paste("[1, 2]");
    await user.click(screen.getByRole("button", { name: /Run test/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/JSON object/i);
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.clear(recordInput);
    await user.click(recordInput);
    await user.paste('{"qty": 5}');

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "ok",
          result: { doubled: 10 },
          logs: [{ level: "info", message: "test-log" }],
          durationMs: 8,
          errorCode: null,
          errorMessage: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await user.click(screen.getByRole("button", { name: /Run test/i }));

    await waitFor(() => {
      expect(screen.getByTestId("script-test-result")).toHaveTextContent("test-log");
    });
    expect(screen.getByTestId("script-test-result")).toHaveTextContent("10");

    fetchSpy.mockRestore();
  });
});
