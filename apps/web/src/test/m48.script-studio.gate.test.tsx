import fs from "node:fs";
import path from "node:path";
import type { ModelWithFieldsDto } from "@erp/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildSampleRecordFromModel,
  computeRecordDiff,
  LUNARSCRIPT_RECIPES,
  renderRecipeSource,
} from "@/features/builder/scripts/lunarscript-recipes";
import { ScriptRecipePalette } from "@/features/builder/scripts/ScriptRecipePalette";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { i18n } from "@/lib/i18n";

const dryRunScriptMock = vi.fn();
const fetchRecordListMock = vi.fn();

vi.mock("@/lib/api/scripts", () => ({
  dryRunScript: (...args: unknown[]) => dryRunScriptMock(...args),
}));

vi.mock("@/lib/api/data", () => ({
  fetchRecordList: (...args: unknown[]) => fetchRecordListMock(...args),
}));

const SAMPLE_MODEL: ModelWithFieldsDto = {
  id: "00000000-0000-0000-0000-000000000010",
  appId: "00000000-0000-0000-0000-000000000001",
  apiName: "sales_order",
  label: "Sales Order",
  scope: "company",
  status: "active",
  revision: 1,
  physicalSchema: "app_sales",
  physicalTable: "sales_order",
  createdAt: "2026-01-01T00:00:00Z",
  fields: [
    {
      id: "f-1",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "reference",
      label: "Reference",
      type: "text",
      required: true,
      unique: false,
      config: {},
      physicalColumn: "reference",
      position: 0,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "f-2",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "customer_id",
      label: "Customer",
      type: "many_to_one",
      required: false,
      unique: false,
      config: {},
      physicalColumn: "customer_id",
      position: 1,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "f-3",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "order_lines",
      label: "Order Lines",
      type: "one_to_many",
      required: false,
      unique: false,
      config: {},
      physicalColumn: "order_lines",
      position: 2,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "f-4",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "grand_total",
      label: "Grand Total",
      type: "decimal",
      required: false,
      unique: false,
      config: {},
      physicalColumn: "grand_total",
      position: 3,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "f-5",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "order_state",
      label: "State",
      type: "select",
      required: false,
      unique: false,
      config: { options: ["draft", "approved"] },
      physicalColumn: "order_state",
      position: 4,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
    {
      id: "f-6",
      modelId: "00000000-0000-0000-0000-000000000010",
      apiName: "computed_badge",
      label: "Computed",
      type: "text",
      required: false,
      unique: false,
      config: { formula: "reference" },
      physicalColumn: "computed_badge",
      position: 5,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
    },
  ],
};

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys;
}

describe("M48 LunarScript Studio Web Gate (V247–V250)", () => {
  beforeEach(() => {
    dryRunScriptMock.mockReset();
    fetchRecordListMock.mockReset();
    fetchRecordListMock.mockResolvedValue({ data: [] });
  });

  it("V247: LUNARSCRIPT_RECIPES, renderRecipeSource, buildSampleRecordFromModel, and computeRecordDiff", () => {
    expect(LUNARSCRIPT_RECIPES).toHaveLength(10);

    const resolveRecipe = LUNARSCRIPT_RECIPES.find((r) => r.id === "resolve-m2o");
    expect(resolveRecipe).toBeDefined();
    if (resolveRecipe) {
      const rendered = renderRecipeSource(resolveRecipe, SAMPLE_MODEL);
      expect(rendered).toContain('rel("customer_id")');
      expect(rendered).toContain("reference");

      const fallback = renderRecipeSource(resolveRecipe);
      expect(fallback).toContain('rel("partner_id")');
    }

    const sample = buildSampleRecordFromModel(SAMPLE_MODEL);
    expect(sample.reference).toBe("sample_reference");
    expect(sample.grand_total).toBe("100.00");
    expect(sample.order_state).toBe("draft");
    expect(sample.customer_id).toBeTypeOf("string");
    expect("order_lines" in sample).toBe(false);
    expect("computed_badge" in sample).toBe(false);

    const diff = computeRecordDiff(
      { reference: "SO-1", grand_total: "100.00", stale: true },
      { reference: "SO-1", grand_total: "114.00", approved_by: "admin" },
    );
    expect(diff).toEqual([
      { field: "approved_by", kind: "added", before: undefined, after: "admin" },
      { field: "grand_total", kind: "changed", before: "100.00", after: "114.00" },
      { field: "stale", kind: "removed", before: true, after: undefined },
    ]);
  });

  it("V248: ScriptRecipePalette filters by search/category and triggers Insert at Cursor with schema-aware code", () => {
    const onInsert = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <ScriptRecipePalette
          modelDetail={SAMPLE_MODEL}
          appApiName="sales"
          modelApiName="sales_order"
          onInsertRecipe={onInsert}
        />
      </I18nextProvider>,
    );

    expect(screen.getByTestId("recipe-card-resolve-m2o")).toBeInTheDocument();
    expect(screen.getByTestId("recipe-card-render-pdf-attachment")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("recipe-category-documents"));
    expect(screen.queryByTestId("recipe-card-resolve-m2o")).not.toBeInTheDocument();
    expect(screen.getByTestId("recipe-card-render-pdf-attachment")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("recipe-category-all"));
    fireEvent.change(screen.getByTestId("recipe-search-input"), { target: { value: "sum" } });
    expect(screen.getByTestId("recipe-card-sum-o2m-lines")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("recipe-insert-sum-o2m-lines"));
    expect(onInsert).toHaveBeenCalledTimes(1);
    const [insertedCode] = onInsert.mock.calls[0] as [string, string];
    expect(insertedCode).toContain('lines("order_lines")');
    expect(insertedCode).toContain("grand_total");
  });

  it("V249: Upgraded ScriptTestPanel supports Auto-fill, Load Real Record, diff table, log filtering, and run history", async () => {
    fetchRecordListMock.mockResolvedValueOnce({
      data: [
        {
          id: "rec-101-uuid",
          name: "SO-2026-001",
          reference: "SO-2026-001",
          grand_total: "250.00",
        },
      ],
    });

    dryRunScriptMock
      .mockResolvedValueOnce({
        status: "ok",
        result: { reference: "sample_reference", grand_total: "114.00" },
        logs: [
          { level: "info", message: "calculated subtotal" },
          { level: "warn", message: "discount threshold high" },
        ],
        durationMs: 14,
        errorCode: null,
        errorMessage: null,
        fieldOverrides: { grand_total: { readOnly: true } },
        uiEffects: [{ type: "toast", message: "Updated", variant: "success" }],
      })
      .mockResolvedValueOnce({
        status: "ok",
        result: { reference: "SO-2026-001", grand_total: "285.00" },
        logs: [{ level: "error", message: "simulated warning error" }],
        durationMs: 9,
        errorCode: null,
        errorMessage: null,
      });

    render(
      <I18nextProvider i18n={i18n}>
        <ScriptTestPanel
          scriptId="scr-m48-1"
          sourceTs="return { grand_total: '114.00' };"
          modelDetail={SAMPLE_MODEL}
          appApiName="sales"
          modelApiName="sales_order"
          companyId="comp-1"
        />
      </I18nextProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("script-test-load-record-select")).not.toBeDisabled();
    });

    fireEvent.click(screen.getByTestId("script-test-autofill-btn"));
    expect((screen.getByLabelText(/sample record/i) as HTMLTextAreaElement).value).toContain(
      '"sample_reference"',
    );

    fireEvent.click(screen.getByRole("button", { name: /run test/i }));
    await waitFor(() => {
      expect(screen.getByTestId("script-test-diff-table")).toBeInTheDocument();
    });
    expect(screen.getByTestId("script-test-diff-table").textContent).toContain("grand_total");
    expect(screen.getByTestId("script-test-field-overrides")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("script-test-log-filter-warn"));
    expect(screen.getByTestId("script-test-result").textContent).toContain(
      "discount threshold high",
    );
    expect(screen.getByTestId("script-test-result").textContent).not.toContain(
      "calculated subtotal",
    );

    fireEvent.change(screen.getByTestId("script-test-load-record-select"), {
      target: { value: "rec-101-uuid" },
    });
    expect((screen.getByLabelText(/sample record/i) as HTMLTextAreaElement).value).toContain(
      "SO-2026-001",
    );

    fireEvent.click(screen.getByRole("button", { name: /run test/i }));
    await waitFor(() => {
      expect(screen.getByTestId("script-test-history-item-1")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId("script-test-history-item-1"));
    expect(screen.getByTestId("script-test-result").textContent).toContain("14");
  });

  it("V250: 100% EN/AR i18n parity for M48 keys and logical Tailwind utilities only", () => {
    const enPath = path.resolve(process.cwd(), "src/lib/i18n/en.json");
    const arPath = path.resolve(process.cwd(), "src/lib/i18n/ar.json");
    const enJson = JSON.parse(fs.readFileSync(enPath, "utf8")) as {
      builder: { scripts: { recipes: Record<string, unknown>; debugger: Record<string, unknown> } };
    };
    const arJson = JSON.parse(fs.readFileSync(arPath, "utf8")) as {
      builder: { scripts: { recipes: Record<string, unknown>; debugger: Record<string, unknown> } };
    };

    const enRecipeKeys = flattenKeys(enJson.builder.scripts.recipes).sort();
    const arRecipeKeys = flattenKeys(arJson.builder.scripts.recipes).sort();
    expect(enRecipeKeys).toEqual(arRecipeKeys);

    const enDebuggerKeys = flattenKeys(enJson.builder.scripts.debugger).sort();
    const arDebuggerKeys = flattenKeys(arJson.builder.scripts.debugger).sort();
    expect(enDebuggerKeys).toEqual(arDebuggerKeys);

    const checkedFiles = [
      "src/features/builder/scripts/ScriptRecipePalette.tsx",
      "src/features/builder/scripts/ScriptTestPanel.tsx",
      "src/routes/builder-script-editor.tsx",
    ];
    const physicalTailwindRe = /\b(?:ml|mr|pl|pr|left|right)-|\btext-(?:left|right)\b/;

    for (const relFile of checkedFiles) {
      const content = fs.readFileSync(path.resolve(process.cwd(), relFile), "utf8");
      expect(content).not.toMatch(physicalTailwindRe);
    }
  });
});
