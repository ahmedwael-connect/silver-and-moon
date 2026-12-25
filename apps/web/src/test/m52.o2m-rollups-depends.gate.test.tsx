import {
  type CatalogField,
  type CatalogModel,
  evaluateExpression,
  evaluateModelFormulas,
  extractFormulaLineRefs,
  type ModelWithFieldsDto,
  type OverviewAppDto,
  validateModelFormulas,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type ReactElement, useState } from "react";
import type { TFunction } from "i18next";
import { describe, expect, it, vi } from "vitest";
import { OneToManyWizardDialog } from "@/features/builder/OneToManyWizardDialog";
import { OneToManyTableWidget } from "@/features/records/OneToManyTableWidget";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe("M52 O2M Full Line Field Builder, Cross-Line Rollup Formulas, @depends & Draft O2M Lines Web Gate (V261–V264)", () => {
  it("V261: expression.ts & field-logic.ts rollup functions perform exact Decimal math and validate one_to_many refs", () => {
    const lines = [{ subtotal: "0.10" }, { subtotal: "0.20" }, { subtotal: "1.00" }];
    expect(
      evaluateExpression(
        "sumLines(order_lines, subtotal)",
        {},
        { linesByField: { order_lines: lines } },
      ),
    ).toBe("1.3");
    expect(
      evaluateExpression("countLines(order_lines)", {}, { linesByField: { order_lines: lines } }),
    ).toBe("3");
    expect(
      evaluateExpression(
        "avgLines(order_lines, subtotal)",
        {},
        { linesByField: { order_lines: [{ subtotal: "10" }, { subtotal: "20" }] } },
      ),
    ).toBe("15");
    expect(
      evaluateExpression(
        "minLines(order_lines, subtotal)",
        {},
        { linesByField: { order_lines: lines } },
      ),
    ).toBe("0.1");
    expect(
      evaluateExpression(
        "maxLines(order_lines, subtotal)",
        {},
        { linesByField: { order_lines: lines } },
      ),
    ).toBe("1");

    // Empty handling
    expect(evaluateExpression("sumLines(order_lines, subtotal)", {}, { linesByField: {} })).toBe(
      "0",
    );
    expect(evaluateExpression("countLines(order_lines)", {}, { linesByField: {} })).toBe("0");
    expect(
      evaluateExpression("avgLines(order_lines, subtotal)", {}, { linesByField: {} }),
    ).toBeNull();
    expect(
      evaluateExpression("minLines(order_lines, subtotal)", {}, { linesByField: {} }),
    ).toBeNull();
    expect(
      evaluateExpression("maxLines(order_lines, subtotal)", {}, { linesByField: {} }),
    ).toBeNull();

    // Validation requires one_to_many field
    const invalidValidation = validateModelFormulas([
      { apiName: "notes", type: "text" },
      { apiName: "total", type: "decimal", config: { formula: "sumLines(notes, subtotal)" } },
    ]);
    expect(invalidValidation.valid).toBe(false);
    expect(invalidValidation.issues[0]?.code).toBe("UNSUPPORTED_TYPE");

    const refs = extractFormulaLineRefs(
      "sumLines(order_lines, subtotal) + countLines(order_lines)",
    );
    expect(refs).toEqual([
      { o2mField: "order_lines", childField: "subtotal", fn: "sumLines" },
      { o2mField: "order_lines", fn: "countLines" },
    ]);
  });

  it("V262: OneToManyWizardDialog supports many_to_one, select, formula inline child fields and the 1-click Order Line Preset", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const parentModel: ModelWithFieldsDto = {
      id: "mod_orders",
      appId: "app_sales",
      apiName: "sales_order",
      label: "Sales Order",
      scope: "company",
      status: "active",
      revision: 1,
      physicalSchema: "app_sales",
      physicalTable: "m_orders",
      createdAt: "2026-01-01T00:00:00.000Z",
      fields: [],
      settings: {},
    };
    const overviewApps: OverviewAppDto[] = [
      {
        id: "app_sales",
        apiName: "sales",
        label: "Sales",
        models: [
          {
            id: "mod_products",
            apiName: "product",
            label: "Product",
            scope: "company",
            revision: 1,
            fieldCount: 2,
          },
        ],
      },
    ];

    render(
      <QueryClientProvider client={qc}>
        <OneToManyWizardDialog
          open={true}
          onOpenChange={vi.fn()}
          parentModel={parentModel}
          overviewApps={overviewApps}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("o2m-wizard-tab-new"));
    fireEvent.click(screen.getByTestId("o2m-wizard-order-line-preset"));

    // Preset inserts product, quantity, unit_price, subtotal (with formula)
    expect(screen.getByTestId("o2m-wizard-child-field-api-0")).toHaveValue("product");
    expect(screen.getByTestId("o2m-wizard-child-field-api-1")).toHaveValue("quantity");
    expect(screen.getByTestId("o2m-wizard-child-field-api-2")).toHaveValue("unit_price");
    expect(screen.getByTestId("o2m-wizard-child-field-api-3")).toHaveValue("subtotal");
    expect(screen.getByTestId("o2m-wizard-child-field-formula-3")).toHaveValue(
      "round(quantity * unit_price, 2)",
    );

    // Switch row 0 to many_to_one -> target model picker appears
    fireEvent.change(screen.getByTestId("o2m-wizard-child-field-type-0"), {
      target: { value: "many_to_one" },
    });
    expect(screen.getByTestId("o2m-wizard-child-field-target-0")).toBeInTheDocument();

    // Switch row 0 to select -> options input appears
    fireEvent.change(screen.getByTestId("o2m-wizard-child-field-type-0"), {
      target: { value: "select" },
    });
    expect(screen.getByTestId("o2m-wizard-child-field-options-0")).toBeInTheDocument();
  });

  it("V263: OneToManyTableWidget draft mode adds/edits/deletes unsaved lines and updates parent live rollup formulas", () => {
    const childModel: CatalogModel = {
      apiName: "order_line",
      label: "Order Line",
      scope: "company",
      revision: 1,
      fields: [
        {
          apiName: "order_id",
          label: "Order",
          type: "many_to_one",
          required: true,
          unique: false,
          readonly: false,
          position: 0,
          config: {},
        },
        {
          apiName: "quantity",
          label: "Qty",
          type: "decimal",
          required: true,
          unique: false,
          readonly: false,
          position: 1,
          config: { scale: 2 },
        },
        {
          apiName: "unit_price",
          label: "Unit Price",
          type: "decimal",
          required: true,
          unique: false,
          readonly: false,
          position: 2,
          config: { scale: 2 },
        },
        {
          apiName: "subtotal",
          label: "Subtotal",
          type: "decimal",
          required: false,
          unique: false,
          readonly: true,
          position: 3,
          config: { scale: 2, formula: "round(quantity * unit_price, 2)" },
        },
      ],
      permissions: { read: true, create: true, update: true, delete: true },
    };

    const o2mField: CatalogField = {
      apiName: "order_lines",
      label: "Order Lines",
      type: "one_to_many",
      required: false,
      unique: false,
      readonly: false,
      position: 0,
      config: { allowCreateNew: true, allowLinkExisting: false },
      relation: {
        kind: "one_to_many",
        app: "sales",
        model: "order_line",
        inverseField: "order_id",
        targetReadable: true,
      },
    };

    const parentFields = [
      { apiName: "order_lines", type: "one_to_many" as const },
      {
        apiName: "total",
        type: "decimal" as const,
        config: { scale: 2, formula: "sumLines(order_lines, subtotal)" },
      },
    ];

    function Harness(): ReactElement {
      const [val, setVal] = useState("");
      const parsed = val
        ? (JSON.parse(val) as { rows?: Array<{ data: Record<string, unknown> }> })
        : { rows: [] };
      const lines = (parsed.rows ?? []).map((r) => r.data);
      const computed = evaluateModelFormulas(
        parentFields,
        {},
        { linesByField: { order_lines: lines } },
      );
      return (
        <div>
          <span data-testid="live-total">{String(computed.total ?? "")}</span>
          <OneToManyTableWidget
            id="order_lines"
            field={o2mField}
            value={val}
            onChange={setVal}
            onBlur={vi.fn()}
            disabled={false}
            hasError={false}
            companyCode="co1"
            companyId="c1"
            resolveTargetModel={() => childModel}
            parentApp="sales"
            parentModel="order"
            t={((k: string) => k) as unknown as TFunction}
          />
        </div>
      );
    }

    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <Harness />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("live-total")).toHaveTextContent("0.00");
    fireEvent.click(screen.getByTestId("o2m-add-order_lines"));
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-quantity"), {
      target: { value: "3" },
    });
    fireEvent.change(screen.getByTestId("o2m-cell-order_lines-0-unit_price"), {
      target: { value: "12.50" },
    });

    expect(screen.getByTestId("o2m-cell-order_lines-0-subtotal")).toHaveValue("37.50");
    expect(screen.getByTestId("live-total")).toHaveTextContent("37.50");
  });

  it("V264: 100% EN/AR i18n parity & logical Tailwind check", () => {
    const enKeys = new Set(flattenKeys(enJson as Record<string, unknown>));
    const arKeys = new Set(flattenKeys(arJson as Record<string, unknown>));

    const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));
    const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));

    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);

    const touchedFiles = [
      "src/features/builder/OneToManyWizardDialog.tsx",
      "src/features/builder/FieldLogicEditor.tsx",
      "src/features/records/OneToManyTableWidget.tsx",
      "src/routes/record-form.tsx",
      "src/routes/builder-script-editor.tsx",
    ];
    const physicalRe = /\b(?:ml|mr|pl|pr|left|right)-\d|\btext-(?:left|right)\b/;
    for (const rel of touchedFiles) {
      const content = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(physicalRe.test(content)).toBe(false);
    }
  });
});
