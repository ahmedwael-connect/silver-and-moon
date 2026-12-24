import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { I18nextProvider } from "react-i18next";
import { i18n } from "@/lib/i18n";

const addExtraLibMock = vi.fn(() => ({ dispose: vi.fn() }));
const setDiagnosticsOptionsMock = vi.fn();
const setCompilerOptionsMock = vi.fn();

vi.mock("@monaco-editor/react", () => ({
  loader: { config: vi.fn() },
}));

vi.mock("monaco-editor/editor/editor.worker.js?worker", () => ({
  default: vi.fn(),
}));

vi.mock("monaco-editor/language/typescript/ts.worker.js?worker", () => ({
  default: vi.fn(),
}));

vi.mock("monaco-editor", () => ({
  typescript: {
    ScriptTarget: { ES2020: 7 },
    ModuleResolutionKind: { NodeJs: 2 },
    typescriptDefaults: {
      setDiagnosticsOptions: setDiagnosticsOptionsMock,
      setCompilerOptions: setCompilerOptionsMock,
      addExtraLib: addExtraLibMock,
    },
  },
}));

const dryRunScriptMock = vi.fn();

vi.mock("@/lib/api/scripts", () => ({
  dryRunScript: (...args: unknown[]) => dryRunScriptMock(...args),
}));

describe("M47 LunarScript v4 Web Gate (V245-V246)", () => {
  it("V245: setScriptCatalogExtraLib registers LunarScript v4 declarations in Monaco typescriptDefaults", async () => {
    const { setScriptCatalogExtraLib } = await import("@/features/builder/scripts/monaco-setup");
    const sampleDts = [
      "interface UiApi { hide(field: string): UiApi; toast(msg: string): UiApi; }",
      "declare const ui: UiApi;",
      'declare function rel(fieldApiName: "partner_id"): Record<string, unknown> | null;',
      "declare const chatter: { note(body: string): Record<string, unknown> };",
      "declare const workflow: { go(transitionName: string): Record<string, unknown> };",
      "declare const pdf: { render(templateKey: string): { attachmentId: string } };",
      "declare const excel: { export(modelRef: string): { attachmentId: string; rowCount: number } };",
      "declare const calc: { money(value: string | number): string };",
    ].join("\n");

    const dispose = setScriptCatalogExtraLib(sampleDts);

    expect(addExtraLibMock).toHaveBeenCalledWith(sampleDts, "ts:filename/silver-moon-sdk.d.ts");
    dispose();
  });

  it("V246: ScriptTestPanel displays chainable ui.* fieldOverrides and toast uiEffects from a dry-run", async () => {
    dryRunScriptMock.mockResolvedValueOnce({
      status: "ok",
      result: { ok: true },
      logs: [],
      durationMs: 12,
      errorCode: null,
      errorMessage: null,
      fieldOverrides: {
        internal_note: { hidden: true },
        total: { readOnly: true },
      },
      uiEffects: [
        { type: "toast", message: "LunarScript ready", variant: "success" },
        { type: "navigate", path: "/apps/sales/order" },
      ],
    });

    render(
      <I18nextProvider i18n={i18n}>
        <ScriptTestPanel
          scriptId="scr-m47-1"
          sourceTs='ui.hide("internal_note").readonly("total").toast("LunarScript ready", "success");'
        />
      </I18nextProvider>,
    );

    const runBtn = screen.getByRole("button", { name: /run/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(screen.getByTestId("script-test-field-overrides")).toBeInTheDocument();
      expect(screen.getByTestId("script-test-ui-effects")).toBeInTheDocument();
    });

    expect(screen.getByTestId("script-test-field-overrides").textContent).toContain(
      '"internal_note"',
    );
    expect(screen.getByTestId("script-test-field-overrides").textContent).toContain(
      '"readOnly": true',
    );
    expect(screen.getByTestId("script-test-ui-effects").textContent).toContain("LunarScript ready");
    expect(screen.getByTestId("script-test-ui-effects").textContent).toContain("/apps/sales/order");
  });
});
