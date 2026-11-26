import {
  type CatalogUiRule,
  evaluateExpression,
  ExpressionEvaluationError,
  ExpressionSyntaxError,
  extractExpressionFieldRefs,
  parseExpression,
  RuleCycleError,
  topologicalSortRules,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { evaluateFormUiRules } from "@/features/records/ui-rules";

describe("M5c Declarative Rules Web Unit Tests (V47–V48)", () => {
  it("V47: parseExpression, evaluateExpression, extractExpressionFieldRefs, and topologicalSortRules handle Decimal math, built-ins, and cycles", () => {
    // Decimal precision (0.1 + 0.2 === 0.3)
    expect(evaluateExpression("0.1 + 0.2", {})).toBe("0.3");
    expect(evaluateExpression("round(qty * unit_price, 2)", { qty: 3, unit_price: "12.345" })).toBe(
      "37.04",
    );

    // Built-ins & short-circuiting
    expect(evaluateExpression("abs(-15.5)", {})).toBe("15.5");
    expect(evaluateExpression("min(10, 3.5, 8)", {})).toBe("3.5");
    expect(evaluateExpression("max(10, 3.5, 8)", {})).toBe("10");
    expect(evaluateExpression('coalesce(discount, "0")', { discount: null })).toBe("0");
    expect(evaluateExpression("isEmpty(notes)", { notes: "" })).toBe(true);
    expect(
      evaluateExpression('concat(upper(first), " ", lower(last))', {
        first: "ada",
        last: "LOVELACE",
      }),
    ).toBe("ADA lovelace");
    expect(evaluateExpression("len(code)", { code: "INV-01" })).toBe("6");
    expect(evaluateExpression("qty > 0 && (total / qty) > 5", { qty: 0, total: 10 })).toBe(false);
    expect(evaluateExpression("active ? 100 : 0", { active: true })).toBe("100");

    // Field extraction excludes built-in function names & keywords
    expect(
      extractExpressionFieldRefs(
        "round(qty * unit_price, 2) + coalesce(tax, 0) + (true ? 1 : 0)",
      ).sort(),
    ).toEqual(["qty", "tax", "unit_price"]);

    // Errors
    expect(() => parseExpression("")).toThrow(ExpressionSyntaxError);
    expect(() => evaluateExpression("10 / 0", {})).toThrow(ExpressionEvaluationError);
    expect(() => evaluateExpression("unknownFn(1)", {})).toThrow(ExpressionEvaluationError);

    // Topological sort (tie-broken alphabetically by name)
    const sorted = topologicalSortRules([
      { name: "a_total", targetField: "total", expression: "subtotal + tax" },
      { name: "z_subtotal", targetField: "subtotal", expression: "qty * price" },
    ]);
    expect(sorted.map((r) => r.name)).toEqual(["z_subtotal", "a_total"]);

    // Cycle detection
    expect(() =>
      topologicalSortRules([
        { name: "r1", targetField: "a", expression: "b + 1" },
        { name: "r2", targetField: "b", expression: "a + 1" },
      ]),
    ).toThrow(RuleCycleError);
  });

  it("V48: evaluateFormUiRules coerces string form values, computes hiddenFields/readonlyFields, and ignores partial typing errors", () => {
    const uiRules: CatalogUiRule[] = [
      {
        name: "hide_reason",
        targetField: "reason",
        effect: "hidden",
        expression: 'status == "approved" || is_locked',
      },
      {
        name: "lock_amount",
        targetField: "amount",
        effect: "readonly",
        expression: "amount > 1000 && !override",
      },
    ];

    const res1 = evaluateFormUiRules(uiRules, {
      status: "approved",
      is_locked: "false",
      amount: "1500.50",
      override: "false",
      reason: "",
    });
    expect(res1.hiddenFields.has("reason")).toBe(true);
    expect(res1.readonlyFields.has("amount")).toBe(true);

    // Partial/invalid typing in amount (e.g. "-") must not throw
    const res2 = evaluateFormUiRules(uiRules, {
      status: "draft",
      is_locked: "false",
      amount: "-",
      override: "true",
      reason: "",
    });
    expect(res2.hiddenFields.has("reason")).toBe(false);
    expect(res2.readonlyFields.has("amount")).toBe(false);

    // Undefined uiRules returns empty sets
    const res3 = evaluateFormUiRules(undefined, {});
    expect(res3.hiddenFields.size).toBe(0);
    expect(res3.readonlyFields.size).toBe(0);
  });
});
