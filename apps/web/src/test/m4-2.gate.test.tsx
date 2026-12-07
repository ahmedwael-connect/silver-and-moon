import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  FIELD_TYPES,
  FILTER_OPERATORS_BY_FIELD_TYPE,
  UI_FILTER_OPERATORS_BY_FIELD_TYPE,
  uiOperatorToApiOperator,
} from "@erp/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CELL_RENDERERS } from "@/features/records/cell-renderers";
import { getDisplayField, getRecordDisplayLabel } from "@/features/records/display-field";
import {
  formatCalendarDate,
  formatDateTime,
  formatDecimalString,
  shortenId,
} from "@/features/records/format";
import {
  buildCombinedFilterAst,
  buildQuickSearchAst,
  buildUiFilterAst,
  decodeListUrlState,
  encodeListUrlState,
  getAllowedUiOperatorsForTarget,
  type ListUrlState,
  type UiFilterCondition,
} from "@/features/records/list-state";
import "@/lib/i18n";

function makeField(
  overrides: Partial<CatalogField> & Pick<CatalogField, "apiName" | "type">,
): CatalogField {
  return {
    apiName: overrides.apiName,
    label: overrides.label ?? overrides.apiName,
    type: overrides.type,
    required: overrides.required ?? false,
    unique: overrides.unique ?? false,
    position: overrides.position ?? 1,
    config: overrides.config ?? {},
    ...(overrides.relation ? { relation: overrides.relation } : {}),
  };
}

const DUMMY_RECORD: DataRecord = {
  id: "12345678-90ab-cdef-1234-567890abcdef",
  createdAt: "2026-03-15T10:30:00.000Z",
  updatedAt: "2026-03-15T10:30:00.000Z",
  createdBy: "u1",
  updatedBy: "u1",
};

describe("M4.2 Unit Gate (V01–V06)", () => {
  it("V01: decimal formatting preserves exact strings without float conversion", () => {
    expect(formatDecimalString("12345.670")).toBe("12,345.670");
    expect(formatDecimalString("0.10")).toBe("0.10");
    expect(formatDecimalString("-12345.670")).toBe("-12,345.670");
    expect(formatDecimalString("-0.10")).toBe("-0.10");
    expect(formatDecimalString("-0.000")).toBe("0.000");

    // 38-digit decimal value (exceeding IEEE-754 double precision)
    const thirtyEightDigits = "1234567890123456789012345678901234.5678";
    expect(formatDecimalString(thirtyEightDigits)).toBe(
      "1,234,567,890,123,456,789,012,345,678,901,234.5678",
    );

    // Classic 0.1 + 0.2 / 0.30000000000000004 trap: exact string input "0.30" stays "0.30"
    expect(formatDecimalString("0.1")).toBe("0.1");
    expect(formatDecimalString("0.2")).toBe("0.2");
    expect(formatDecimalString("0.30")).toBe("0.30");

    // Verify decimal cell renderer renders right-aligned exact string
    const decField = makeField({ apiName: "price", type: "decimal" });
    const { container } = render(
      CELL_RENDERERS.decimal({
        value: "12345.670",
        field: decField,
        record: DUMMY_RECORD,
        t: (k) => k,
      }),
    );
    expect(container.textContent).toBe("12,345.670");
    expect(container.firstElementChild?.className).toContain("text-end");
  });

  it("V02: date never shifts a day across timezones and UTC datetime displays local time with UTC tooltip", () => {
    // In-test proof that web unit tests run under TZ=Pacific/Auckland
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Pacific/Auckland");

    // Calendar date YYYY-MM-DD never shifts a day
    expect(formatCalendarDate("2026-03-15")).toBe("Mar 15, 2026");
    expect(formatCalendarDate("2026-01-01")).toBe("Jan 01, 2026");
    expect(formatCalendarDate("2026-12-31")).toBe("Dec 31, 2026");

    // UTC datetime at 2026-03-15T22:30:00.000Z:
    // In Pacific/Auckland (UTC+13 in March NZDT), local date is Mar 16, 2026, 11:30
    // In America/Los_Angeles (UTC-7 in March PDT), local date is Mar 15, 2026, 15:30
    const isoUtc = "2026-03-15T22:30:00.000Z";
    const aucklandDt = formatDateTime(isoUtc);
    expect(aucklandDt.utcTooltip).toBe("2026-03-15T22:30:00.000Z");
    expect(aucklandDt.localText).toContain("Mar 16, 2026");
    expect(aucklandDt.localText).toContain("11:30");

    const laDt = formatDateTime(isoUtc, "America/Los_Angeles");
    expect(laDt.utcTooltip).toBe("2026-03-15T22:30:00.000Z");
    expect(laDt.localText).toContain("Mar 15, 2026");
    expect(laDt.localText).toContain("15:30");

    // Datetime cell renderer carries UTC ISO value in title tooltip
    const dtField = makeField({ apiName: "checked_at", type: "datetime" });
    render(
      CELL_RENDERERS.datetime({
        value: isoUtc,
        field: dtField,
        record: DUMMY_RECORD,
        t: (k) => k,
      }),
    );
    const el = screen.getByTitle("2026-03-15T22:30:00.000Z");
    expect(el).toBeInTheDocument();
    expect(el.textContent).toContain("Mar 16, 2026");
  });

  it("V03: display field heuristic follows the four rules deterministically with shortened id fallback", () => {
    // Rule 1: text field with apiName "name" wins even if at higher position or optional
    const modelRule1: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "sku", type: "text", required: true, position: 1 }),
        makeField({ apiName: "name", type: "text", required: false, position: 5 }),
      ],
    };
    expect(getDisplayField(modelRule1)?.apiName).toBe("name");

    // Rule 2: if no text field named "name" (or "name" is not a text field), first required text field by position wins
    const modelRule2: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "name", type: "number", required: true, position: 1 }),
        makeField({ apiName: "notes", type: "text", required: false, position: 2 }),
        makeField({ apiName: "title", type: "text", required: true, position: 4 }),
        makeField({ apiName: "code", type: "text", required: true, position: 3 }),
      ],
    };
    expect(getDisplayField(modelRule2)?.apiName).toBe("code");

    // Rule 3: if no required text field exists, first text field by position wins (tie-broken by apiName)
    const modelRule3: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "amount", type: "decimal", required: true, position: 1 }),
        makeField({ apiName: "summary", type: "text", required: false, position: 2 }),
        makeField({ apiName: "alias", type: "text", required: false, position: 2 }),
      ],
    };
    expect(getDisplayField(modelRule3)?.apiName).toBe("alias");

    // Rule 4: if no text field exists at all, returns null and record label falls back to shortened id
    const modelRule4: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "amount", type: "decimal", required: true, position: 1 }),
        makeField({ apiName: "active", type: "boolean", required: false, position: 2 }),
      ],
    };
    expect(getDisplayField(modelRule4)).toBeNull();
    expect(
      getRecordDisplayLabel(
        { id: "abcdef12-3456-7890-abcd-ef1234567890", amount: "99.50" },
        modelRule4,
      ),
    ).toBe(shortenId("abcdef12-3456-7890-abcd-ef1234567890"));
    expect(shortenId("abcdef12-3456-7890-abcd-ef1234567890")).toBe("abcdef12");
  });

  it("V04: operators per type match shared contract and UI conditions build exact API AST", () => {
    const sampleModel: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "name", type: "text", position: 1 }),
        makeField({ apiName: "qty", type: "number", position: 2 }),
        makeField({ apiName: "price", type: "decimal", position: 3 }),
        makeField({ apiName: "active", type: "boolean", position: 4 }),
        makeField({ apiName: "release_date", type: "date", position: 5 }),
        makeField({ apiName: "checked_at", type: "datetime", position: 6 }),
        makeField({
          apiName: "status",
          type: "select",
          position: 7,
          config: { options: [{ value: "draft", label: "Draft" }] },
        }),
        makeField({
          apiName: "category_id",
          type: "many_to_one",
          position: 8,
          relation: { app: "inventory", model: "category", targetReadable: true },
        }),
      ],
    };

    // Every field type's UI operators equal UI_FILTER_OPERATORS_BY_FIELD_TYPE and map to FILTER_OPERATORS_BY_FIELD_TYPE
    for (const f of sampleModel.fields) {
      const target = getAllowedUiOperatorsForTarget(sampleModel, f.apiName);
      expect(target?.allowedOps).toEqual(UI_FILTER_OPERATORS_BY_FIELD_TYPE[f.type]);
      for (const uiOp of UI_FILTER_OPERATORS_BY_FIELD_TYPE[f.type]) {
        expect(FILTER_OPERATORS_BY_FIELD_TYPE[f.type]).toContain(uiOperatorToApiOperator(uiOp));
      }
    }
    expect(FIELD_TYPES).toHaveLength(10);

    // Every UI condition produces the exact API AST leaf
    const conditions: UiFilterCondition[] = [
      { field: "name", op: "contains", value: "Bolt" },
      { field: "qty", op: "gte", value: 10 },
      { field: "price", op: "lte", value: "99.950" },
      { field: "active", op: "eq", value: true },
      { field: "release_date", op: "lt", value: "2026-03-15" },
      { field: "checked_at", op: "gt", value: "2026-03-15T10:00:00.000Z" },
      { field: "status", op: "ne", value: "draft" },
      { field: "category_id", op: "is_empty" },
      { field: "name", op: "is_not_empty" },
    ];

    const allAst = buildUiFilterAst({ match: "all", conditions });
    expect(allAst).toEqual({
      and: [
        { field: "name", op: "contains", value: "Bolt" },
        { field: "qty", op: "gte", value: 10 },
        { field: "price", op: "lte", value: "99.950" },
        { field: "active", op: "eq", value: true },
        { field: "release_date", op: "lt", value: "2026-03-15" },
        { field: "checked_at", op: "gt", value: "2026-03-15T10:00:00.000Z" },
        { field: "status", op: "ne", value: "draft" },
        { field: "category_id", op: "isnull", value: true },
        { field: "name", op: "isnull", value: false },
      ],
    });

    const anyAst = buildUiFilterAst({ match: "any", conditions: conditions.slice(0, 2) });
    expect(anyAst).toEqual({
      or: [
        { field: "name", op: "contains", value: "Bolt" },
        { field: "qty", op: "gte", value: 10 },
      ],
    });
  });

  it("V05: URL state codec round-trips valid state and safely rejects hostile or oversized input", () => {
    const model: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "name", type: "text", position: 1 }),
        makeField({ apiName: "price", type: "decimal", position: 2 }),
        makeField({ apiName: "qty", type: "number", position: 3 }),
        makeField({ apiName: "active", type: "boolean", position: 4 }),
        makeField({
          apiName: "category_id",
          type: "many_to_one",
          position: 5,
          relation: { app: "inventory", model: "category", targetReadable: true },
        }),
      ],
    };

    const validState: ListUrlState = {
      q: "steel",
      filter: {
        match: "any",
        conditions: [
          { field: "name", op: "startswith", value: "M8" },
          { field: "price", op: "gte", value: "12.500" },
          { field: "qty", op: "is_not_empty" },
        ],
      },
      sort: [
        { field: "price", direction: "desc" },
        { field: "name", direction: "asc" },
      ],
      page: 3,
      size: 25,
    };

    const encoded = encodeListUrlState(validState);
    expect(encoded.get("sort")).toBe("-price,name");
    expect(encoded.get("page")).toBe("3");
    expect(encoded.get("size")).toBe("25");
    expect(encoded.get("q")).toBe("steel");

    const decoded = decodeListUrlState(encoded, model);
    expect(decoded.hadInvalidUrlState).toBe(false);
    expect(decoded).toEqual({
      ...validState,
      hadInvalidUrlState: false,
    });

    // Hostile / malformed URL inputs must fall back to defaults with hadInvalidUrlState = true
    const hostileCases: Array<[string, Record<string, string>]> = [
      ["malformed JSON in f", { f: "{not-json" }],
      [
        "unknown field in f",
        {
          f: JSON.stringify({
            match: "all",
            conditions: [{ field: "non_existent", op: "eq", value: "x" }],
          }),
        },
      ],
      [
        "wrong operator for field type (contains on boolean)",
        {
          f: JSON.stringify({
            match: "all",
            conditions: [{ field: "active", op: "contains", value: "true" }],
          }),
        },
      ],
      [
        "wrong value type (string on number)",
        {
          f: JSON.stringify({
            match: "all",
            conditions: [{ field: "qty", op: "eq", value: "not-a-number" }],
          }),
        },
      ],
      [
        "5 KB oversized f (> 4,000 chars)",
        {
          f: JSON.stringify({
            match: "all",
            conditions: [{ field: "name", op: "eq", value: "a".repeat(4500) }],
          }),
        },
      ],
      [
        "50 conditions (> 20 limit)",
        {
          f: JSON.stringify({
            match: "all",
            conditions: Array.from({ length: 50 }, () => ({
              field: "name",
              op: "eq",
              value: "x",
            })),
          }),
        },
      ],
      ["sort on relation column", { sort: "category_id" }],
      ["more than 3 sort keys", { sort: "name,-price,qty,createdAt" }],
      ["invalid page size", { size: "999" }],
      ["non-positive page", { page: "0" }],
    ];

    for (const [label, rawParams] of hostileCases) {
      const sp = new URLSearchParams(rawParams);
      const res = decodeListUrlState(sp, model);
      expect(res.hadInvalidUrlState, `Expected invalid URL notice for ${label}`).toBe(true);
      expect(res.filter.conditions).toEqual([]);
      expect(res.sort).toEqual([]);
      expect(res.page).toBe(1);
      expect(res.size).toBe(50);
    }
  });

  it("V06: quick search builds an OR of contains over at most first 5 text fields and combines with filters via AND", () => {
    const modelWith7TextFields: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "num_col", type: "number", position: 1 }),
        makeField({ apiName: "t6", type: "text", position: 7 }),
        makeField({ apiName: "t2", type: "text", position: 3 }),
        makeField({ apiName: "t1", type: "text", position: 2 }),
        makeField({ apiName: "t4", type: "text", position: 5 }),
        makeField({ apiName: "t3", type: "text", position: 4 }),
        makeField({ apiName: "t5", type: "text", position: 6 }),
        makeField({ apiName: "t7", type: "text", position: 8 }),
      ],
    };

    const quickAst = buildQuickSearchAst("  widget  ", modelWith7TextFields);
    expect(quickAst).toEqual({
      or: [
        { field: "t1", op: "contains", value: "widget" },
        { field: "t2", op: "contains", value: "widget" },
        { field: "t3", op: "contains", value: "widget" },
        { field: "t4", op: "contains", value: "widget" },
        { field: "t5", op: "contains", value: "widget" },
      ],
    });

    // Combined with UI filter via AND
    const combined = buildCombinedFilterAst(
      {
        match: "all",
        conditions: [{ field: "num_col", op: "gt", value: 5 }],
      },
      "widget",
      modelWith7TextFields,
    );
    expect(combined).toEqual({
      and: [
        { and: [{ field: "num_col", op: "gt", value: 5 }] },
        {
          or: [
            { field: "t1", op: "contains", value: "widget" },
            { field: "t2", op: "contains", value: "widget" },
            { field: "t3", op: "contains", value: "widget" },
            { field: "t4", op: "contains", value: "widget" },
            { field: "t5", op: "contains", value: "widget" },
          ],
        },
      ],
    });

    // Model with no text fields returns null for quick search
    const modelWithoutText: Pick<CatalogModel, "fields"> = {
      fields: [
        makeField({ apiName: "qty", type: "number", position: 1 }),
        makeField({ apiName: "active", type: "boolean", position: 2 }),
      ],
    };
    expect(buildQuickSearchAst("widget", modelWithoutText)).toBeNull();
  });
});
