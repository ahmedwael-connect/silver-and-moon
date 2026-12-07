import {
  calendarAddDays,
  calendarAddMonths,
  calendarDiffDays,
  calendarTodayUtc,
  ERROR_CODES,
  SCRIPT_TRIGGERS,
  type CatalogField,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { SCRIPT_STARTER_TEMPLATES } from "@/features/builder/scripts/script-editor-helpers";
import {
  applyDynamicOverrideToField,
  mergeDynamicFieldOverrides,
} from "@/features/records/dynamic-overrides";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function flattenKeysWithPlaceholders(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [key, val] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (typeof val === "string") {
      const matches = Array.from(val.matchAll(/\{\{(\w+)\}\}/g))
        .map((m) => m[1] ?? "")
        .sort();
      result.set(fullKey, matches);
    } else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
      for (const [k, v] of flattenKeysWithPlaceholders(val as Record<string, unknown>, fullKey)) {
        result.set(k, v);
      }
    }
  }
  return result;
}

describe("M16 Scripting v2 — pure web unit gate (V147-V150)", () => {
  it("V147: calendarAddDays, calendarAddMonths, calendarDiffDays handle leap years and month-end boundaries cleanly under TZ=Pacific/Auckland", () => {
    expect(calendarTodayUtc("2024-02-29T23:30:00.000Z")).toBe("2024-02-29");
    expect(calendarAddDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(calendarAddDays("2024-02-28", 2)).toBe("2024-03-01");
    expect(calendarAddDays("2023-02-28", 1)).toBe("2023-03-01");

    expect(calendarAddMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(calendarAddMonths("2023-01-31", 1)).toBe("2023-02-28");
    expect(calendarAddMonths("2024-02-29", 12)).toBe("2025-02-28");
    expect(calendarAddMonths("2024-03-31", -1)).toBe("2024-02-29");

    expect(calendarDiffDays("2024-03-01", "2024-02-28")).toBe(2);
    expect(calendarDiffDays("2023-03-01", "2023-02-28")).toBe(1);
    expect(calendarDiffDays("2024-02-28", "2024-03-01")).toBe(-2);
  });

  it("V148: mergeDynamicFieldOverrides merges on_load and field_change overrides cleanly", () => {
    const afterOnLoad = mergeDynamicFieldOverrides(
      {},
      {
        priority: {
          options: [
            { value: "low", label: "Low" },
            { value: "high", label: "High" },
          ],
          required: true,
        },
        notes: { hidden: true },
      },
    );

    const afterFieldChange = mergeDynamicFieldOverrides(afterOnLoad, {
      priority: { readOnly: true, label: "Urgency" },
      notes: { hidden: false },
    });

    expect(afterOnLoad.notes?.hidden).toBe(true);
    expect(afterFieldChange.priority).toEqual({
      options: [
        { value: "low", label: "Low" },
        { value: "high", label: "High" },
      ],
      required: true,
      readOnly: true,
      label: "Urgency",
    });
    expect(afterFieldChange.notes).toEqual({ hidden: false });

    const baseField: CatalogField = {
      apiName: "priority",
      label: "Priority",
      type: "select",
      required: false,
      unique: false,
      position: 1,
      config: { options: [{ value: "old", label: "Old" }] },
    };
    const effective = applyDynamicOverrideToField(baseField, afterFieldChange.priority);
    expect(effective.label).toBe("Urgency");
    expect(effective.required).toBe(true);
    expect(effective.config.options).toEqual([
      { value: "low", label: "Low" },
      { value: "high", label: "High" },
    ]);
  });

  it("V149: Script editor trigger metadata and starter templates include library and on_load", () => {
    expect(SCRIPT_TRIGGERS).toContain("library");
    expect(SCRIPT_TRIGGERS).toContain("on_load");
    expect(SCRIPT_STARTER_TEMPLATES.library).toContain("export function");
    expect(SCRIPT_STARTER_TEMPLATES.on_load).toContain("ui.setOptions");
    expect(en.builder.scripts.triggers.library).toBeTruthy();
    expect(en.builder.scripts.triggers.on_load).toBeTruthy();
    expect(ar.builder.scripts.triggers.library).toBeTruthy();
    expect(ar.builder.scripts.triggers.on_load).toBeTruthy();
  });

  it("V150: en.json and ar.json maintain 100% key, placeholder, and ERROR_CODES (W07) parity", () => {
    const enFlat = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arFlat = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    const missingInAr = Array.from(enFlat.keys()).filter((k) => !arFlat.has(k));
    const missingInEn = Array.from(arFlat.keys()).filter((k) => !enFlat.has(k));
    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);

    for (const [key, enPlaceholders] of enFlat.entries()) {
      expect(arFlat.get(key), `Placeholder mismatch for ${key}`).toEqual(enPlaceholders);
    }

    const enErrors = en.errors as Record<string, string>;
    const arErrors = ar.errors as Record<string, string>;
    for (const code of ERROR_CODES) {
      expect(enErrors[code], `Missing en.errors.${code}`).toBeTruthy();
      expect(arErrors[code], `Missing ar.errors.${code}`).toBeTruthy();
    }
  });
});
