import {
  FIELD_CONVERSIONS,
  FIELD_TYPES,
  type ModelWithFieldsDto,
  PLAN_BLOCKED_CODES,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { createEmptyDraftField } from "@/features/builder/draft";
import {
  applyOperations,
  draftToDesiredSpec,
  type EditOperation,
  getAllowedConversionTargets,
  summarizeOperations,
  validateBackfillValue,
  validateExistingSelectOptions,
} from "@/features/builder/edit-operations";
import { rebaseOperations } from "@/features/builder/rebase";
import { BLOCKED_REMEDIES } from "@/features/builder/remedies";
import { i18n } from "@/lib/i18n";

const t = i18n.t.bind(i18n);

const BASE_MODEL: ModelWithFieldsDto = {
  id: "m1",
  appId: "a1",
  apiName: "invoice",
  label: "Invoice",
  scope: "company",
  status: "active",
  revision: 2,
  physicalSchema: "a_a1",
  physicalTable: "m_m1",
  createdAt: "2026-01-01T00:00:00.000Z",
  fields: [
    {
      id: "f1",
      modelId: "m1",
      apiName: "code",
      label: "Code",
      type: "text",
      required: true,
      unique: true,
      config: {},
      position: 0,
      status: "active",
      physicalColumn: "f_f1",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "f2",
      modelId: "m1",
      apiName: "status",
      label: "Status",
      type: "select",
      required: false,
      unique: false,
      config: {
        options: [
          { value: "draft", label: "Draft" },
          { value: "paid", label: "Paid" },
        ],
      },
      position: 1,
      status: "active",
      physicalColumn: "f_f2",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  ],
};

describe("M4.4b Pure Edit Logic Unit Gate (V20–V26)", () => {
  it("V20: getAllowedConversionTargets matches FIELD_CONVERSIONS and excludes relations both ways", () => {
    for (const ft of FIELD_TYPES) {
      expect(getAllowedConversionTargets(ft)).toEqual(FIELD_CONVERSIONS[ft]);
      expect(getAllowedConversionTargets(ft)).not.toContain("many_to_one");
    }
    expect(getAllowedConversionTargets("many_to_one")).toEqual([]);
  });

  it("V21: applyOperations and draftToDesiredSpec produce identity on empty ops and follow add/edit/remove/reorder", () => {
    const identitySpec = draftToDesiredSpec(BASE_MODEL, []);
    expect(identitySpec).toEqual({
      apiName: "invoice",
      label: "Invoice",
      scope: "company",
      fields: [
        {
          id: "f1",
          apiName: "code",
          label: "Code",
          type: "text",
          required: true,
          unique: true,
          config: {},
        },
        {
          id: "f2",
          apiName: "status",
          label: "Status",
          type: "select",
          required: false,
          unique: false,
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "paid", label: "Paid" },
            ],
          },
        },
      ],
    });

    const newField = { ...createEmptyDraftField("c_new", "number"), label: "Qty", apiName: "qty" };
    const ops: EditOperation[] = [
      { id: "op1", kind: "add_field", clientKey: "c_new", field: newField },
      { id: "op2", kind: "edit_field", fieldId: "f1", patch: { label: "Invoice Code" } },
      { id: "op3", kind: "remove_field", fieldId: "f2" },
      { id: "op4", kind: "reorder", order: ["c_new", "f1", "f2"] },
    ];

    const draft = applyOperations(BASE_MODEL, ops);
    expect(draft.fields.map((f) => f.key)).toEqual(["c_new", "f1", "f2"]);
    expect(draft.removedFieldIds.has("f2")).toBe(true);

    const spec = draftToDesiredSpec(BASE_MODEL, ops);
    if ("fields" in spec) {
      expect(spec.fields.map((f) => f.apiName)).toEqual(["qty", "code"]);
      expect(spec.fields[1]?.label).toBe("Invoice Code");
    }
  });

  it("V22: summarizeOperations computes accurate counts and change items for add/edit/remove/reorder", () => {
    const newField = {
      ...createEmptyDraftField("c_new", "text"),
      label: "Notes",
      apiName: "notes",
    };
    const summary = summarizeOperations(BASE_MODEL, [
      { id: "op1", kind: "add_field", clientKey: "c_new", field: newField },
      { id: "op2", kind: "edit_field", fieldId: "f1", patch: { label: "Ref" } },
      { id: "op3", kind: "remove_field", fieldId: "f2" },
      { id: "op4", kind: "reorder", order: ["f2", "f1", "c_new"] },
    ]);

    expect(summary.addedCount).toBe(1);
    expect(summary.changedCount).toBe(1);
    expect(summary.removedCount).toBe(1);
    expect(summary.reordered).toBe(true);
    expect(summary.items).toHaveLength(4);
    expect(summary.items[1]?.changedProps).toEqual(["label"]);
  });

  it("V23: validateBackfillValue delegates to shared validators for decimal precision and TZ=Pacific/Auckland datetime", () => {
    const decField = {
      ...createEmptyDraftField("c_dec", "decimal"),
      decimalPrecision: 6,
      decimalScale: 2,
    };
    expect(validateBackfillValue(decField, "1234.56", t)).toEqual({ ok: true, value: "1234.56" });
    expect(validateBackfillValue(decField, "12345.67", t).ok).toBe(false);

    const dtField = createEmptyDraftField("c_dt", "datetime");
    const dtOk = validateBackfillValue(dtField, "2026-07-15T14:30:45", t);
    expect(dtOk).toEqual({ ok: true, value: "2026-07-15T02:30:45.000Z" });
    expect(validateBackfillValue(dtField, "not-a-date", t).ok).toBe(false);
  });

  it("V24: BLOCKED_REMEDIES covers every PlanBlockedCode and backfill placement attaches backfillValue to spec", () => {
    for (const code of PLAN_BLOCKED_CODES) {
      expect(BLOCKED_REMEDIES[code]).toBeDefined();
    }
    const newReq = {
      ...createEmptyDraftField("c_req", "number"),
      label: "Count",
      apiName: "count",
      required: true,
    };
    const spec = draftToDesiredSpec(
      BASE_MODEL,
      [{ id: "op1", kind: "add_field", clientKey: "c_req", field: newReq }],
      new Map([["c_req", 7]]),
    );
    if ("fields" in spec) {
      const added = spec.fields.find((f) => f.clientKey === "c_req");
      expect(added?.backfillValue).toBe(7);
    }
  });

  it("V25: rebaseOperations handles clean replay, add conflict, removed field, property conflict, remove no-op, and dropped reorder", () => {
    const firstField = BASE_MODEL.fields[0];
    if (!firstField) throw new Error("Missing base field");
    const newBase: ModelWithFieldsDto = {
      ...BASE_MODEL,
      revision: 3,
      fields: [
        { ...firstField, label: "Server Code" },
        {
          id: "f3",
          modelId: "m1",
          apiName: "taken_by_other",
          label: "Taken",
          type: "text",
          required: false,
          unique: false,
          config: {},
          position: 1,
          status: "active",
          physicalColumn: "f_f3",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    };

    const ops: EditOperation[] = [
      {
        id: "op1",
        kind: "add_field",
        clientKey: "c1",
        field: {
          ...createEmptyDraftField("c1", "text"),
          label: "Other",
          apiName: "taken_by_other",
        },
      },
      {
        id: "op2",
        kind: "add_field",
        clientKey: "c2",
        field: { ...createEmptyDraftField("c2", "text"), label: "Clean Add", apiName: "clean_add" },
      },
      {
        id: "op3",
        kind: "edit_field",
        fieldId: "f1",
        patch: { label: "My Code" },
      },
      {
        id: "op4",
        kind: "edit_field",
        fieldId: "f2",
        patch: { label: "Edited Removed" },
      },
      {
        id: "op5",
        kind: "remove_field",
        fieldId: "f2",
      },
      {
        id: "op6",
        kind: "reorder",
        order: ["c2", "f1"],
      },
    ];

    const res = rebaseOperations(BASE_MODEL, newBase, ops);
    expect(res.droppedReorder).toBe(true);
    expect(res.rebasedOperations.map((o) => o.id)).toEqual(["op2"]);
    expect(res.conflicts.map((c) => `${c.operationId}:${c.kind}`)).toEqual([
      "op1:add_name_taken",
      "op3:property_conflict",
      "op4:field_removed",
    ]);
  });

  it("V26: validateExistingSelectOptions locks existing values, detects removals, and enforces uniqueness", () => {
    const orig = [
      { value: "draft", label: "Draft" },
      { value: "paid", label: "Paid" },
    ];
    const okEdited = validateExistingSelectOptions(
      orig,
      [
        { value: "draft", label: "Draft Updated" },
        { value: "paid", label: "Paid" },
        { value: "void", label: "Void" },
      ],
      t,
    );
    expect(okEdited.error).toBeUndefined();
    expect(okEdited.lockedValues.has("draft")).toBe(true);
    expect(okEdited.removedValues).toEqual([]);

    const removed = validateExistingSelectOptions(orig, [{ value: "draft", label: "Draft" }], t);
    expect(removed.error).toBeUndefined();
    expect(removed.removedValues).toEqual(["paid"]);

    const dup = validateExistingSelectOptions(
      orig,
      [
        { value: "draft", label: "Draft" },
        { value: "draft", label: "Dup" },
      ],
      t,
    );
    expect(dup.error).toBeDefined();
  });
});
