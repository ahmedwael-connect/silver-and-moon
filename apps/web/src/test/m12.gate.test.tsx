import type { CatalogField } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  buildOneToManyDiff,
  computeOneToManyColumnSum,
  formatManyToManyChips,
  formatOneToManyCount,
  type OneToManyRowState,
} from "@/features/records/relations-helpers";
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

describe("M12 Relations — Pure Web Logic (V129–V132)", () => {
  it("V129: buildOneToManyDiff produces accurate create/update/delete diffs while preserving exact decimal and date strings", () => {
    const editableFields: CatalogField[] = [
      {
        apiName: "description",
        label: "Description",
        type: "text",
        required: true,
        unique: false,
        position: 1,
        config: {},
      },
      {
        apiName: "amount",
        label: "Amount",
        type: "decimal",
        required: false,
        unique: false,
        position: 2,
        config: { precision: 18, scale: 2 },
      },
      {
        apiName: "due_date",
        label: "Due Date",
        type: "date",
        required: false,
        unique: false,
        position: 3,
        config: {},
      },
    ];

    const rows: OneToManyRowState[] = [
      {
        localKey: "existing-1",
        id: "11111111-1111-1111-1111-111111111111",
        data: { description: "Line 1 edited", amount: "12.30", due_date: "2026-12-01" },
        originalData: { description: "Line 1", amount: "12.30", due_date: "2026-12-01" },
      },
      {
        localKey: "existing-2",
        id: "22222222-2222-2222-2222-222222222222",
        data: { description: "Line 2", amount: "5.00", due_date: "2026-12-02" },
        originalData: { description: "Line 2", amount: "5.00", due_date: "2026-12-02" },
        deleted: true,
      },
      {
        localKey: "new-1",
        data: { description: "Line 3", amount: "0.10", due_date: "2026-12-03" },
      },
    ];

    const diff = buildOneToManyDiff(rows, editableFields);
    expect(diff).toEqual({
      create: [{ description: "Line 3", amount: "0.10", due_date: "2026-12-03" }],
      update: [
        {
          id: "11111111-1111-1111-1111-111111111111",
          data: { description: "Line 1 edited" },
        },
      ],
      delete: ["22222222-2222-2222-2222-222222222222"],
    });
  });

  it("V130: computeOneToManyColumnSum computes exact Decimal sums without JS floating-point drift", () => {
    const sum = computeOneToManyColumnSum(
      [{ total: "0.1" }, { total: "0.2" }, { total: "" }, { total: null }],
      "total",
      2,
    );
    expect(sum).toBe("0.30");

    const largeSum = computeOneToManyColumnSum(
      [{ total: "999999999999.99" }, { total: "0.01" }],
      "total",
      2,
    );
    expect(largeSum).toBe("1000000000000.00");
  });

  it("V131: formatManyToManyChips and formatOneToManyCount format compact list-view summaries", () => {
    const chips = formatManyToManyChips(
      [
        { id: "1", label: "VIP" },
        { id: "2", label: "Urgent" },
        { id: "3", label: "Wholesale" },
        { id: "4", label: "Export" },
        { id: "5", label: "Taxable" },
      ],
      3,
    );
    expect(chips.visible).toHaveLength(3);
    expect(chips.overflow).toBe(2);

    expect(formatManyToManyChips(null, 3)).toEqual({ visible: [], overflow: 0 });
    expect(formatOneToManyCount(4)).toBe(4);
    expect(formatOneToManyCount([{ id: "a" }, { id: "b" }])).toBe(2);
    expect(formatOneToManyCount(undefined)).toBe(0);
  });

  it("V132: en.json and ar.json maintain 100% key and placeholder parity after M12 additions", () => {
    const enMap = flattenKeysWithPlaceholders(en as Record<string, unknown>);
    const arMap = flattenKeysWithPlaceholders(ar as Record<string, unknown>);

    const missingInAr = Array.from(enMap.keys()).filter((k) => !arMap.has(k));
    const missingInEn = Array.from(arMap.keys()).filter((k) => !enMap.has(k));
    expect(missingInAr).toEqual([]);
    expect(missingInEn).toEqual([]);

    for (const [key, enPlaceholders] of enMap.entries()) {
      expect(arMap.get(key)).toEqual(enPlaceholders);
    }
  });
});
