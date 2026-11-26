import type { UiEffect } from "@erp/shared";
import { describe, expect, it, vi } from "vitest";
import {
  evaluateActionVisibility,
  executeUiEffects,
  isSafeRelativePath,
} from "@/features/actions/effect-runner";

describe("M6a UI Effect Protocol & Actions Web Unit Tests (V49–V50)", () => {
  it("V49: isSafeRelativePath and evaluateActionVisibility enforce safe paths and coerce form values", () => {
    // Safe relative paths
    expect(isSafeRelativePath("/c/MAIN/apps/sales/order")).toBe(true);
    expect(isSafeRelativePath("/c/MAIN/apps/sales/order?tab=1:2")).toBe(true);
    expect(isSafeRelativePath("/")).toBe(true);

    // Unsafe paths
    expect(isSafeRelativePath("https://evil.com")).toBe(false);
    expect(isSafeRelativePath("//evil.com/path")).toBe(false);
    expect(isSafeRelativePath("javascript:alert(1)")).toBe(false);
    expect(isSafeRelativePath("/foo\\bar")).toBe(false);
    expect(isSafeRelativePath("/foo\nbar")).toBe(false);
    expect(isSafeRelativePath("relative/path")).toBe(false);

    // Visibility expressions
    expect(evaluateActionVisibility(null, {})).toBe(true);
    expect(evaluateActionVisibility("", {})).toBe(true);
    expect(
      evaluateActionVisibility('status == "draft" && amount > 0', {
        status: "draft",
        amount: "100.50",
      }),
    ).toBe(true);
    expect(
      evaluateActionVisibility('status == "draft" && amount > 0', {
        status: "approved",
        amount: "100.50",
      }),
    ).toBe(false);
    expect(
      evaluateActionVisibility("!is_locked", {
        is_locked: "false",
      }),
    ).toBe(true);
    // Partial typing / invalid expression falls back gracefully to true
    expect(evaluateActionVisibility("amount > ", { amount: "-" })).toBe(true);
  });

  it("V50: executeUiEffects dispatches toast, safe navigate, refresh, highlightField, and confirm while blocking unsafe navigate", async () => {
    const navigate = vi.fn();
    const toast = vi.fn();
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const onHighlightField = vi.fn();
    const onConfirm = vi.fn();

    const effects: UiEffect[] = [
      { type: "toast", message: "Order approved", variant: "success" },
      { type: "highlightField", field: "status", message: "Updated to approved" },
      { type: "refresh" },
      { type: "navigate", path: "/c/MAIN/apps/sales/order" },
      { type: "confirm", title: "Proceed?", message: "Confirm second step" },
    ];

    await executeUiEffects(effects, {
      navigate,
      toast,
      onRefresh,
      onHighlightField,
      onConfirm,
    });

    expect(toast).toHaveBeenCalledWith("Order approved", "success");
    expect(onHighlightField).toHaveBeenCalledWith("status", "Updated to approved");
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/c/MAIN/apps/sales/order");
    expect(onConfirm).toHaveBeenCalledWith("Proceed?", "Confirm second step");

    // Unsafe navigate path is ignored even if injected directly
    const navigate2 = vi.fn();
    await executeUiEffects(
      [{ type: "navigate", path: "https://evil.com" } as unknown as UiEffect],
      { navigate: navigate2, toast: vi.fn() },
    );
    expect(navigate2).not.toHaveBeenCalled();
  });
});
