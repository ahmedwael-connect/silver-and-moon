import { describe, expect, it } from "vitest";
import { FIELD_RUNTIME_REGISTRY } from "../src/data/field-runtime.js";
import type { ModelRuntime, RuntimeField } from "../src/data/runtime.js";
import { validateCreatePayload, validatePatchPayload } from "../src/data/validate.js";

function makeRuntime(fields: RuntimeField[]): ModelRuntime {
  const fieldsByApiName = new Map<string, RuntimeField>();
  const fieldsByPhysicalColumn = new Map<string, RuntimeField>();
  const fieldsById = new Map<string, RuntimeField>();
  for (const f of fields) {
    fieldsByApiName.set(f.apiName, f);
    fieldsByPhysicalColumn.set(f.physicalColumn, f);
    fieldsById.set(f.id, f);
  }
  return {
    modelId: "mod_test",
    appId: "app_test",
    appApiName: "shop",
    modelApiName: "product",
    revision: 1,
    physicalSchema: "app_test",
    physicalTable: "tbl_test",
    fields,
    fieldsByApiName,
    fieldsByPhysicalColumn,
    fieldsById,
  };
}

function makeAllTypesRuntime(): ModelRuntime {
  return makeRuntime([
    {
      id: "fld_txt",
      apiName: "title",
      label: "Title",
      type: "text",
      required: true,
      unique: false,
      config: {},
      position: 0,
      physicalColumn: "col_txt",
    },
    {
      id: "fld_num",
      apiName: "qty",
      label: "Qty",
      type: "number",
      required: false,
      unique: false,
      config: {},
      position: 1,
      physicalColumn: "col_num",
    },
    {
      id: "fld_dec",
      apiName: "price",
      label: "Price",
      type: "decimal",
      required: false,
      unique: false,
      config: { precision: 5, scale: 2 },
      position: 2,
      physicalColumn: "col_dec",
    },
    {
      id: "fld_bool",
      apiName: "active",
      label: "Active",
      type: "boolean",
      required: false,
      unique: false,
      config: {},
      position: 3,
      physicalColumn: "col_bool",
    },
    {
      id: "fld_date",
      apiName: "release_date",
      label: "Release Date",
      type: "date",
      required: false,
      unique: false,
      config: {},
      position: 4,
      physicalColumn: "col_date",
    },
    {
      id: "fld_dt",
      apiName: "published_at",
      label: "Published At",
      type: "datetime",
      required: false,
      unique: false,
      config: {},
      position: 5,
      physicalColumn: "col_dt",
    },
    {
      id: "fld_sel",
      apiName: "status",
      label: "Status",
      type: "select",
      required: false,
      unique: false,
      config: {
        options: [
          { value: "draft", label: "Draft" },
          { value: "live", label: "Live" },
        ],
      },
      position: 6,
      physicalColumn: "col_sel",
    },
    {
      id: "fld_m2o",
      apiName: "category",
      label: "Category",
      type: "many_to_one",
      required: false,
      unique: false,
      config: { targetModelId: "mod_cat", onDelete: "restrict" },
      position: 7,
      physicalColumn: "col_m2o",
      relation: { fieldId: "fld_m2o", targetModelId: "mod_cat", onDelete: "restrict" },
    },
  ]);
}

describe("field runtime & validation (unit)", () => {
  it("D02: serializes all types cleanly under TZ=Pacific/Auckland", () => {
    const rt = makeAllTypesRuntime();
    const dec = rt.fieldsByApiName.get("price") as RuntimeField;
    const dateF = rt.fieldsByApiName.get("release_date") as RuntimeField;
    const dtF = rt.fieldsByApiName.get("published_at") as RuntimeField;
    const numF = rt.fieldsByApiName.get("qty") as RuntimeField;

    expect(FIELD_RUNTIME_REGISTRY.decimal.fromDb("123.40", dec)).toBe("123.40");
    expect(FIELD_RUNTIME_REGISTRY.date.fromDb("2026-11-19", dateF)).toBe("2026-11-19");
    expect(FIELD_RUNTIME_REGISTRY.datetime.fromDb(new Date("2026-11-19T10:00:00.123Z"), dtF)).toBe(
      "2026-11-19T10:00:00.123Z",
    );
    expect(FIELD_RUNTIME_REGISTRY.number.fromDb("42", numF)).toBe(42);
    expect(FIELD_RUNTIME_REGISTRY.number.selectExpr("col_num")).toBe(
      '"col_num"::text as "col_num"',
    );
    expect(FIELD_RUNTIME_REGISTRY.date.selectExpr("col_date")).toBe(
      '"col_date"::text as "col_date"',
    );
  });

  it("D03: required field missing or null collects all errors (capped at 50)", () => {
    const fields: RuntimeField[] = [];
    for (let i = 0; i < 60; i++) {
      fields.push({
        id: `fld_${i}`,
        apiName: `req_${i}`,
        label: `Req ${i}`,
        type: "text",
        required: true,
        unique: false,
        config: {},
        position: i,
        physicalColumn: `col_${i}`,
      });
    }
    const rt = makeRuntime(fields);
    const res = validateCreatePayload(rt, { req_0: null });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toHaveLength(50);
      expect(res.errors[0]?.field).toBe("req_0");
      expect(res.errors[0]?.code).toBe("REQUIRED_FIELD");
    }
  });

  it("D04: unknown key in body is rejected", () => {
    const rt = makeAllTypesRuntime();
    const res = validateCreatePayload(rt, { title: "ok", bogus: 123 });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors).toEqual([
        { field: "bogus", code: "UNKNOWN_FIELD", message: 'Unknown field "bogus"' },
      ]);
    }
  });

  it("D05: system keys in body are rejected on create and patch", () => {
    const rt = makeAllTypesRuntime();
    for (const sysKey of ["id", "createdAt", "updatedAt", "createdBy", "updatedBy"]) {
      const c = validateCreatePayload(rt, { title: "ok", [sysKey]: "x" });
      expect(c.ok).toBe(false);
      const p = validatePatchPayload(rt, { [sysKey]: "x" });
      expect(p.ok).toBe(false);
    }
  });

  it("D06: wrong type & boundary values per field type", () => {
    const rt = makeAllTypesRuntime();

    // Valid boundaries: decimal(5,2) 999.99, leap-day 2024-02-29, text without trimming, offset datetime
    const valid = validateCreatePayload(rt, {
      title: "  keep spaces  ",
      qty: 10,
      price: "999.99",
      active: true,
      release_date: "2024-02-29",
      published_at: "2026-11-19T23:00:00+13:00",
      status: "draft",
      category: "11111111-1111-4111-8111-111111111111",
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      const titleField = rt.fieldsByApiName.get("title") as RuntimeField;
      expect(valid.dbValues.get(titleField)).toBe("  keep spaces  ");
    }

    // Invalid cases
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ title: 123 }, "title"],
      [{ title: "ok", qty: "10" }, "qty"],
      [{ title: "ok", qty: 1.5 }, "qty"],
      [{ title: "ok", price: "1.234" }, "price"],
      [{ title: "ok", price: "1000.00" }, "price"],
      [{ title: "ok", release_date: "2026-02-30" }, "release_date"],
      [{ title: "ok", release_date: "2025-02-29" }, "release_date"],
      [{ title: "ok", published_at: "2026-11-19T10:00:00" }, "published_at"],
      [{ title: "ok", active: "true" }, "active"],
      [{ title: "ok", status: "archived" }, "status"],
      [{ title: "ok", category: "not-a-uuid" }, "category"],
    ];

    for (const [payload, expectedField] of cases) {
      const res = validateCreatePayload(rt, payload);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.errors.some((e) => e.field === expectedField)).toBe(true);
      }
    }
  });

  it("D07: number outside JavaScript safe integer range is rejected, edges accepted", () => {
    const rt = makeAllTypesRuntime();

    const validMax = validateCreatePayload(rt, { title: "ok", qty: Number.MAX_SAFE_INTEGER });
    expect(validMax.ok).toBe(true);

    const validMin = validateCreatePayload(rt, { title: "ok", qty: Number.MIN_SAFE_INTEGER });
    expect(validMin.ok).toBe(true);

    const overMax = validateCreatePayload(rt, { title: "ok", qty: Number.MAX_SAFE_INTEGER + 1 });
    expect(overMax.ok).toBe(false);

    const underMin = validateCreatePayload(rt, { title: "ok", qty: Number.MIN_SAFE_INTEGER - 1 });
    expect(underMin.ok).toBe(false);
  });

  it("D25 (validation): removed select option can still be read via fromDb, but writing it fails", () => {
    const rt = makeAllTypesRuntime();
    const statusField = rt.fieldsByApiName.get("status") as RuntimeField;

    expect(FIELD_RUNTIME_REGISTRY.select.fromDb("old_option", statusField)).toBe("old_option");
    const writeRes = validateCreatePayload(rt, { title: "ok", status: "old_option" });
    expect(writeRes.ok).toBe(false);
    if (!writeRes.ok) {
      expect(writeRes.errors[0]?.code).toBe("INVALID_OPTION");
    }
  });
});
