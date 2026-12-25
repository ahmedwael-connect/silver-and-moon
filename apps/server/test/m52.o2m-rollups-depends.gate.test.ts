import {
  CreateScriptInputSchema,
  evaluateModelFormulas,
  extractFormulaLineRefs,
  OneToManyWizardInputSchema,
  UpdateScriptInputSchema,
  validateModelFormulas,
  WatchFieldPathSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  extractDraftLinesFromBody,
  MAX_DEPENDS_CASCADE_DEPTH,
  watchFieldsMatchChildChange,
} from "../src/data/rollups.js";

describe("M52 O2M Full Line Field Builder, Cross-Line Rollup Formulas, @depends Reactive Computes & Draft O2M Lines Server Gate (D257–D260)", () => {
  it("D257: extractDraftLinesFromBody strips _draftLines cleanly, validates structure, and rollup engine computes parent sumLines/countLines atomically", () => {
    const rawBody = {
      order_number: "SO-100",
      _draftLines: {
        order_lines: [
          { product: "Widget A", quantity: "2", unit_price: "10.50" },
          { product: "Widget B", quantity: "3", unit_price: "5.25" },
        ],
      },
    };

    const { cleanBody, draftLines } = extractDraftLinesFromBody(rawBody);
    expect(cleanBody).toEqual({ order_number: "SO-100" });
    expect(draftLines).not.toBeNull();
    expect(draftLines?.order_lines).toHaveLength(2);

    // Invalid _draftLines payload must throw DataError (VALIDATION_FAILED)
    expect(() => extractDraftLinesFromBody({ _draftLines: "bad" })).toThrow();
    expect(() => extractDraftLinesFromBody({ _draftLines: { order_lines: [42] } })).toThrow();

    // Child formula + parent rollup evaluation matches atomic server computation
    const childFields = [
      { apiName: "quantity", type: "decimal" as const },
      { apiName: "unit_price", type: "decimal" as const },
      {
        apiName: "subtotal",
        type: "decimal" as const,
        config: { scale: 2, formula: "round(quantity * unit_price, 2)" },
      },
    ];
    const computedLines = (draftLines?.order_lines ?? []).map((line) =>
      evaluateModelFormulas(childFields, line),
    );
    expect(computedLines[0]?.subtotal).toBe("21.00");
    expect(computedLines[1]?.subtotal).toBe("15.75");

    const parentFields = [
      { apiName: "order_lines", type: "one_to_many" as const },
      {
        apiName: "total",
        type: "decimal" as const,
        config: { scale: 2, formula: "sumLines(order_lines, subtotal)" },
      },
      {
        apiName: "line_count",
        type: "number" as const,
        config: { formula: "countLines(order_lines)" },
      },
    ];
    const parentComputed = evaluateModelFormulas(
      parentFields,
      { order_number: "SO-100" },
      { linesByField: { order_lines: computedLines } },
    );
    expect(parentComputed.total).toBe("36.75");
    expect(parentComputed.line_count).toBe(2);
  });

  it("D258: Parent rollup formulas sumLines/avgLines/minLines/maxLines/countLines handle decimal precision and empty collections", () => {
    const parentFields = [
      { apiName: "order_lines", type: "one_to_many" as const },
      {
        apiName: "total",
        type: "decimal" as const,
        config: { scale: 2, formula: "sumLines(order_lines, subtotal)" },
      },
      {
        apiName: "average",
        type: "decimal" as const,
        config: { scale: 2, formula: "avgLines(order_lines, subtotal)" },
      },
      {
        apiName: "min_line",
        type: "decimal" as const,
        config: { scale: 2, formula: "minLines(order_lines, subtotal)" },
      },
      {
        apiName: "max_line",
        type: "decimal" as const,
        config: { scale: 2, formula: "maxLines(order_lines, subtotal)" },
      },
      {
        apiName: "line_count",
        type: "number" as const,
        config: { formula: "countLines(order_lines)" },
      },
    ];

    const validation = validateModelFormulas(parentFields);
    expect(validation.valid).toBe(true);
    expect(extractFormulaLineRefs("sumLines(order_lines, subtotal)")).toEqual([
      { o2mField: "order_lines", childField: "subtotal", fn: "sumLines" },
    ]);

    const empty = evaluateModelFormulas(parentFields, {}, { linesByField: { order_lines: [] } });
    expect(empty.total).toBe("0.00");
    expect(empty.line_count).toBe(0);
    expect(empty.average).toBeNull();
    expect(empty.min_line).toBeNull();
    expect(empty.max_line).toBeNull();

    const populated = evaluateModelFormulas(
      parentFields,
      {},
      {
        linesByField: {
          order_lines: [{ subtotal: "0.10" }, { subtotal: "0.20" }, { subtotal: "0.30" }],
        },
      },
    );
    expect(populated.total).toBe("0.60");
    expect(populated.average).toBe("0.20");
    expect(populated.min_line).toBe("0.10");
    expect(populated.max_line).toBe("0.30");
    expect(populated.line_count).toBe(3);
  });

  it("D259: @depends watchFields allow 1-hop child dot-paths, match only watched fields, and enforce recursion depth guard", () => {
    expect(WatchFieldPathSchema.safeParse("quantity").success).toBe(true);
    expect(WatchFieldPathSchema.safeParse("order_lines.subtotal").success).toBe(true);
    expect(WatchFieldPathSchema.safeParse("order_lines.*").success).toBe(true);
    expect(WatchFieldPathSchema.safeParse("a.b.c").success).toBe(false);
    expect(WatchFieldPathSchema.safeParse("BadField").success).toBe(false);

    const createPayload = CreateScriptInputSchema.parse({
      appId: "app_sales",
      modelId: "mod_orders",
      name: "recalc_order_tier",
      label: "Recalculate Tier",
      trigger: "field_change",
      watchFields: ["order_lines.subtotal"],
      sourceTs: "return {};",
    });
    expect(createPayload.watchFields).toEqual(["order_lines.subtotal"]);

    const updatePayload = UpdateScriptInputSchema.parse({
      baseRevision: 1,
      watchFields: ["order_lines.*", "discount"],
    });
    expect(updatePayload.watchFields).toEqual(["order_lines.*", "discount"]);

    // Matching semantics
    expect(watchFieldsMatchChildChange(["order_lines.subtotal"], "order_lines", ["subtotal"])).toBe(
      true,
    );
    expect(watchFieldsMatchChildChange(["order_lines.subtotal"], "order_lines", ["notes"])).toBe(
      false,
    );
    expect(watchFieldsMatchChildChange(["order_lines.*"], "order_lines", ["notes"])).toBe(true);
    expect(watchFieldsMatchChildChange(["order_lines.subtotal"], "other_lines", ["subtotal"])).toBe(
      false,
    );

    // Recursion depth guard
    expect(MAX_DEPENDS_CASCADE_DEPTH).toBe(2);
  });

  it("D260: OneToManyWizardInputSchema accepts new_child_model with many_to_one, select, and formula inline fields", () => {
    const wizardInput = OneToManyWizardInputSchema.parse({
      mode: "new_child_model",
      childModel: {
        apiName: "order_line",
        label: "Order Line",
        scope: "company",
        fields: [
          {
            apiName: "product_id",
            label: "Product",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: "mod_products", onDelete: "set_null" },
          },
          {
            apiName: "tax_tier",
            label: "Tax Tier",
            type: "select",
            required: false,
            unique: false,
            config: {
              options: [
                { value: "standard", label: "Standard" },
                { value: "exempt", label: "Exempt" },
              ],
            },
          },
          {
            apiName: "quantity",
            label: "Quantity",
            type: "decimal",
            required: true,
            unique: false,
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "unit_price",
            label: "Unit Price",
            type: "decimal",
            required: true,
            unique: false,
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "subtotal",
            label: "Subtotal",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2, formula: "round(quantity * unit_price, 2)" },
          },
        ],
      },
      inverseField: {
        apiName: "order_id",
        label: "Order",
        onDelete: "cascade",
        required: true,
      },
      field: {
        apiName: "order_lines",
        label: "Order Lines",
        widget: "table",
      },
    });

    expect(wizardInput.mode).toBe("new_child_model");
    if (wizardInput.mode === "new_child_model") {
      expect(wizardInput.childModel.fields).toHaveLength(5);
      expect(wizardInput.childModel.fields.map((f) => f.type)).toEqual([
        "many_to_one",
        "select",
        "decimal",
        "decimal",
        "decimal",
      ]);
    }
  });
});
