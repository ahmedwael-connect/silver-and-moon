import {
  evaluateFieldUiConditions,
  evaluateFilterNodeOnRecord,
  evaluateModelFormulas,
  type FilterNode,
  isFormulaField,
  validateModelFormulas,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { describe, expect, it, vi } from "vitest";
import { createEmptyDraftField, type DraftField } from "@/features/builder/draft";
import { FieldLogicEditor } from "@/features/builder/FieldLogicEditor";
import { ModelLivePreviewPane } from "@/features/builder/ModelLivePreviewPane";
import { i18n } from "@/lib/i18n";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

function renderWithProviders(ui: ReactElement): ReturnType<typeof render> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>{ui}</I18nextProvider>
    </QueryClientProvider>,
  );
}

function makeDraftField(overrides: Partial<DraftField>): DraftField {
  return {
    ...createEmptyDraftField(overrides.apiName ?? "f_1", overrides.type ?? "text"),
    ...overrides,
  };
}

describe("M45 No-Code Formula / Computed Fields & Conditional UI Rules (V237–V240)", () => {
  it("V237: packages/shared validateModelFormulas & evaluateModelFormulas handle Decimal arithmetic, text/boolean coercion, topological chaining, unknown refs, and cycle detection", () => {
    const fields = [
      { apiName: "qty", type: "number" as const, config: {} },
      { apiName: "price", type: "decimal" as const, config: { precision: 18, scale: 2 } },
      {
        apiName: "subtotal",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "qty * price" },
      },
      {
        apiName: "tax",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "round(subtotal * 0.14, 2)" },
      },
      {
        apiName: "total",
        type: "decimal" as const,
        config: { precision: 18, scale: 2, formula: "subtotal + tax" },
      },
      {
        apiName: "label_summary",
        type: "text" as const,
        config: { formula: 'concat("Total: ", total)' },
      },
      {
        apiName: "is_high_value",
        type: "boolean" as const,
        config: { formula: "total >= 100" },
      },
      {
        apiName: "whole_total",
        type: "number" as const,
        config: { formula: "total" },
      },
    ];

    const validation = validateModelFormulas(fields);
    expect(validation.valid).toBe(true);
    expect(validation.order.indexOf("subtotal")).toBeLessThan(validation.order.indexOf("tax"));
    expect(validation.order.indexOf("tax")).toBeLessThan(validation.order.indexOf("total"));

    // Exact Decimal precision (0.1 + 0.2 style test via 3 * 33.33)
    const evaluated = evaluateModelFormulas(fields, { qty: 3, price: "33.33" });
    expect(evaluated.subtotal).toBe("99.99");
    expect(evaluated.tax).toBe("14.00");
    expect(evaluated.total).toBe("113.99");
    expect(evaluated.label_summary).toBe("Total: 113.99");
    expect(evaluated.is_high_value).toBe(true);
    expect(evaluated.whole_total).toBe(114);

    // Partial draft tolerates missing inputs gracefully without throwing
    const partial = evaluateModelFormulas(fields, { qty: null, price: "10.00" });
    expect(partial.subtotal).toBeNull();
    expect(partial.tax).toBeNull();

    // isFormulaField helper
    expect(isFormulaField({ config: { formula: "qty * price" } })).toBe(true);
    expect(isFormulaField({ config: { formula: "   " } })).toBe(false);
    expect(isFormulaField({ config: {} })).toBe(false);

    // Unknown reference detection
    const unknownRes = validateModelFormulas([
      { apiName: "total", type: "decimal", config: { formula: "ghost * 2" } },
    ]);
    expect(unknownRes.valid).toBe(false);
    expect(unknownRes.issues[0]?.code).toBe("UNKNOWN_FIELD");

    // Cycle detection
    const cycleRes = validateModelFormulas([
      { apiName: "a", type: "decimal", config: { formula: "b + 1" } },
      { apiName: "b", type: "decimal", config: { formula: "a + 1" } },
    ]);
    expect(cycleRes.valid).toBe(false);
    expect(cycleRes.issues.some((i) => i.code === "CYCLE")).toBe(true);
  });

  it("V238: evaluateFilterNodeOnRecord & evaluateFieldUiConditions evaluate visibleWhen, readonlyWhen, and requiredWhen accurately across nested and/or/not rules", () => {
    const complexRule: FilterNode = {
      and: [
        {
          or: [
            { field: "status", op: "eq", value: "approved" },
            { field: "status", op: "eq", value: "posted" },
          ],
        },
        { not: { field: "archived", op: "eq", value: true } },
        { field: "total", op: "gt", value: 100 },
      ],
    };

    expect(
      evaluateFilterNodeOnRecord(complexRule, {
        status: "approved",
        archived: false,
        total: "150.00",
      }),
    ).toBe(true);
    expect(
      evaluateFilterNodeOnRecord(complexRule, {
        status: "approved",
        archived: true,
        total: "150.00",
      }),
    ).toBe(false);
    expect(
      evaluateFilterNodeOnRecord(complexRule, {
        status: "draft",
        archived: false,
        total: "200.00",
      }),
    ).toBe(false);

    const field = {
      apiName: "approval_note",
      type: "text" as const,
      required: false,
      config: {
        uiConditions: {
          visibleWhen: { field: "kind", op: "eq", value: "expense" },
          readonlyWhen: { field: "status", op: "eq", value: "posted" },
          requiredWhen: { field: "total", op: "gte", value: 500 },
        },
      },
    };

    expect(
      evaluateFieldUiConditions(field, { kind: "expense", status: "draft", total: "600.00" }),
    ).toEqual({
      visible: true,
      readonly: false,
      required: true,
    });

    expect(
      evaluateFieldUiConditions(field, { kind: "income", status: "posted", total: "100.00" }),
    ).toEqual({
      visible: false,
      readonly: true,
      required: false,
    });

    // Formula fields are always readonly by default
    const formulaField = {
      apiName: "grand_total",
      type: "decimal" as const,
      required: false,
      config: { formula: "qty * price" },
    };
    expect(evaluateFieldUiConditions(formulaField, { qty: 2, price: "5.00" }).readonly).toBe(true);
  });

  it("V239: FieldLogicEditor inserts sibling field pills, shows live syntax/cycle errors, and updates visibleWhen/readonlyWhen/requiredWhen via VisualDomainBuilder", () => {
    const onChange = vi.fn();
    const siblings = [
      { apiName: "qty", label: "Quantity", type: "number" as const },
      { apiName: "unit_price", label: "Unit Price", type: "decimal" as const },
    ];

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (node: ReactElement): ReactElement => (
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={i18n}>{node}</I18nextProvider>
      </QueryClientProvider>
    );

    const { rerender } = render(
      wrap(
        <FieldLogicEditor
          field={makeDraftField({ apiName: "total", label: "Total", type: "decimal", formula: "" })}
          siblingFields={siblings}
          onChange={onChange}
        />,
      ),
    );

    // Clicking sibling pill inserts apiName into formula
    fireEvent.click(screen.getByTestId("formula-pill-qty"));
    expect(onChange).toHaveBeenCalledWith({ formula: "qty" });

    // Valid formula indicator
    rerender(
      wrap(
        <FieldLogicEditor
          field={makeDraftField({
            apiName: "total",
            label: "Total",
            type: "decimal",
            formula: "qty * unit_price",
          })}
          siblingFields={siblings}
          onChange={onChange}
        />,
      ),
    );
    expect(screen.getByTestId("field-logic-formula-valid")).toBeInTheDocument();

    // Live syntax error feedback
    rerender(
      wrap(
        <FieldLogicEditor
          field={makeDraftField({
            apiName: "total",
            label: "Total",
            type: "decimal",
            formula: "qty * (",
          })}
          siblingFields={siblings}
          onChange={onChange}
        />,
      ),
    );
    expect(screen.getByTestId("field-logic-formula-errors")).toBeInTheDocument();

    // Switch to requiredWhen tab and verify VisualDomainBuilder renders
    fireEvent.click(screen.getByTestId("condition-tab-requiredWhen"));
    expect(screen.getByTestId("condition-tab-requiredWhen")).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId("ui-condition-requiredWhen-add-btn")).toBeInTheDocument();
  });

  it("V240: ModelLivePreviewPane Sandbox mode recalculates formulas live, renders the fx badge, and applies conditional visibility/readonly/required + 100% EN/AR i18n parity", () => {
    const qtyField = makeDraftField({ apiName: "qty", label: "Quantity", type: "number" });
    const priceField = makeDraftField({
      apiName: "price",
      label: "Price",
      type: "decimal",
      decimalPrecision: 18,
      decimalScale: 2,
    });
    const totalField = makeDraftField({
      apiName: "total",
      label: "Total",
      type: "decimal",
      decimalPrecision: 18,
      decimalScale: 2,
      formula: "qty * price",
    });
    const noteField = makeDraftField({
      apiName: "approval_note",
      label: "Approval Note",
      type: "text",
      uiConditions: {
        visibleWhen: { field: "total", op: "gt", value: 1000 },
        requiredWhen: { field: "total", op: "gt", value: 1000 },
      },
    });

    renderWithProviders(
      <ModelLivePreviewPane
        modelLabel="Order"
        modelApiName="order"
        defaultMode="sandbox"
        fields={[
          { id: "f1", field: qtyField },
          { id: "f2", field: priceField },
          { id: "f3", field: totalField },
          { id: "f4", field: noteField },
        ]}
      />,
    );

    // Formula badge `fx` renders on computed total field
    expect(screen.getByTestId("preview-formula-badge-total")).toHaveTextContent("fx");
    expect(screen.getByTestId("preview-field-total")).toHaveAttribute("data-readonly", "true");

    // Default sample: qty=12, price=1250.00 -> total=15000.00 (>1000 so approval_note visible & required)
    const totalInput = screen.getByLabelText("Total") as HTMLInputElement;
    expect(totalInput.value).toBe("15000.00");
    expect(screen.getByTestId("preview-field-approval_note")).toHaveAttribute(
      "data-required",
      "true",
    );

    // Edit qty to 0 -> total recalculates to 0.00 and approval_note hides
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "0" } });
    expect(totalInput.value).toBe("0.00");
    expect(screen.queryByTestId("preview-field-approval_note")).not.toBeInTheDocument();

    // Verify 100% EN/AR i18n parity for builder.fieldLogic keys
    const enKeys = Object.keys(enJson.builder.fieldLogic).sort();
    const arKeys = Object.keys(arJson.builder.fieldLogic).sort();
    expect(arKeys).toEqual(enKeys);
  });
});
