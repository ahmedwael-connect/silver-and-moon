import { describe, expect, it } from "vitest";
import { DataError } from "../src/data/errors.js";
import {
  compileFilterAst,
  parseAndCompileFilter,
  parseExpand,
  parseFieldsProjection,
  parsePagination,
  parseSort,
} from "../src/data/filter.js";
import type { ModelRuntime, RuntimeField } from "../src/data/runtime.js";

function makeRuntime(): ModelRuntime {
  const fields: RuntimeField[] = [
    {
      id: "fld_txt",
      apiName: "name",
      label: "Name",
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
      config: { precision: 8, scale: 2 },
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
      apiName: "due_date",
      label: "Due Date",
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
  ];

  const fieldsByApiName = new Map(fields.map((f) => [f.apiName, f]));
  const fieldsByPhysicalColumn = new Map(fields.map((f) => [f.physicalColumn, f]));
  const fieldsById = new Map(fields.map((f) => [f.id, f]));

  return {
    modelId: "mod_prod",
    appId: "app_shop",
    appApiName: "shop",
    modelApiName: "product",
    revision: 1,
    physicalSchema: "app_shop",
    physicalTable: "tbl_prod",
    fields,
    fieldsByApiName,
    fieldsByPhysicalColumn,
    fieldsById,
  };
}

describe("filter, sort, and pagination compiler (unit)", () => {
  it("D15: compiles every allowed operator per type and escapes %, _, \\ literally in LIKE", () => {
    const rt = makeRuntime();

    const textOps = compileFilterAst(rt, {
      and: [
        { field: "name", op: "eq", value: "Bolt" },
        { field: "name", op: "ne", value: "Nut" },
        { field: "name", op: "in", value: ["A", "B"] },
        { field: "name", op: "nin", value: ["C"] },
        { field: "name", op: "isnull", value: false },
        { field: "name", op: "contains", value: "50%_\\off" },
        { field: "name", op: "startswith", value: "pre_" },
        { field: "name", op: "endswith", value: "%end" },
      ],
    });
    expect(textOps.sql).toContain("\"col_txt\" ILIKE $6 ESCAPE '\\'");
    expect(textOps.params).toEqual([
      "Bolt",
      "Nut",
      "A",
      "B",
      "C",
      "%50\\%\\_\\\\off%",
      "pre\\_%",
      "%\\%end",
    ]);

    const ordered = compileFilterAst(rt, {
      and: [
        { field: "qty", op: "gt", value: 1 },
        { field: "price", op: "gte", value: "10.50" },
        { field: "due_date", op: "lt", value: "2026-12-31" },
        { field: "published_at", op: "lte", value: "2026-11-19T10:00:00Z" },
        { field: "createdAt", op: "gte", value: "2026-01-01T00:00:00Z" },
        { field: "updatedAt", op: "lte", value: "2026-12-31T23:59:59Z" },
        { field: "active", op: "eq", value: true },
        { field: "status", op: "eq", value: "draft" },
        { field: "category", op: "isnull", value: true },
      ],
    });
    expect(ordered.params).toHaveLength(8);
  });

  it("D16: supports nested and/or/not up to depth 5 and 50 nodes, rejects depth > 5 or nodes > 50", () => {
    const rt = makeRuntime();

    // Depth 5 valid: and(1) -> or(2) -> not(3) -> and(4) -> leaf(5)
    const depth5 = compileFilterAst(rt, {
      and: [{ or: [{ not: { and: [{ field: "active", op: "eq", value: true }] } }] }],
    });
    expect(depth5.params).toEqual([true]);

    // Depth 6 invalid
    expect(() =>
      compileFilterAst(rt, {
        and: [{ or: [{ not: { and: [{ or: [{ field: "active", op: "eq", value: true }] }] } }] }],
      }),
    ).toThrowError(DataError);

    // > 50 nodes invalid
    const manyLeaves = Array.from({ length: 50 }, () => ({
      field: "active",
      op: "eq" as const,
      value: true,
    }));
    expect(() => compileFilterAst(rt, { and: manyLeaves })).toThrowError(DataError);
  });

  it("D17: rejects invalid filters (unknown field, invalid op, wrong value type, malformed JSON) with FILTER_INVALID", () => {
    const rt = makeRuntime();

    const invalidInputs = [
      "{bad json",
      JSON.stringify({ field: "unknown_col", op: "eq", value: "x" }),
      JSON.stringify({ field: "qty", op: "contains", value: "10" }),
      JSON.stringify({ field: "active", op: "gt", value: true }),
      JSON.stringify({ field: "qty", op: "eq", value: "not-an-int" }),
      JSON.stringify({ field: "name", op: "isnull", value: "yes" }),
      JSON.stringify({ field: "name", op: "in", value: [] }),
    ];

    for (const raw of invalidInputs) {
      let caught: unknown;
      try {
        parseAndCompileFilter(rt, raw);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(DataError);
      expect((caught as DataError).code).toBe("FILTER_INVALID");
      expect((caught as DataError).details?.length).toBeGreaterThan(0);
    }
  });

  it("D18: hostile inputs never appear in generated SQL text and unknown identifiers are rejected", () => {
    const rt = makeRuntime();
    const payload = "'; DROP TABLE _sys_models; --";

    const compiled = compileFilterAst(rt, {
      field: "name",
      op: "eq",
      value: payload,
    });
    expect(compiled.sql).toBe('"col_txt" = $1');
    expect(compiled.sql).not.toContain("DROP TABLE");
    expect(compiled.params).toEqual([payload]);

    expect(() =>
      compileFilterAst(rt, { field: 'name" OR 1=1 --', op: "eq", value: "x" }),
    ).toThrowError(DataError);
    expect(() => parseSort(rt, 'name"; DROP TABLE x')).toThrowError(DataError);
    expect(() => parseFieldsProjection(rt, 'name" FROM x')).toThrowError(DataError);
    expect(() => parseExpand(rt, "name;SELECT 1")).toThrowError(DataError);
  });

  it("parses sort (max 3 keys + id tie-breaker) and pagination (default 50, max 200)", () => {
    const rt = makeRuntime();

    expect(parseSort(rt, "-price,name")).toEqual([
      { physicalColumn: "col_dec", direction: "desc" },
      { physicalColumn: "col_txt", direction: "asc" },
      { physicalColumn: "id", direction: "asc" },
    ]);
    expect(() => parseSort(rt, "name,qty,price,active")).toThrowError(DataError);

    expect(parsePagination({})).toEqual({ limit: 50, offset: 0, withTotal: false });
    expect(parsePagination({ limit: "200", offset: "10", withTotal: "true" })).toEqual({
      limit: 200,
      offset: 10,
      withTotal: true,
    });
    expect(() => parsePagination({ limit: "201" })).toThrowError(DataError);
    expect(() => parsePagination({ offset: "-1" })).toThrowError(DataError);
  });
});
