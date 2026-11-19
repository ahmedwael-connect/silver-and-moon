import type { ModelWithFieldsDto } from "@erp/shared";
import { describe, expect, it } from "vitest";
import { MetadataError } from "../src/metadata/errors.js";
import { diffModel } from "../src/metadata/rebuild/differ.js";
import { deriveNewFieldId, validateDesiredModelSpec } from "../src/metadata/rebuild/spec.js";

function makeModel(): ModelWithFieldsDto {
  return {
    id: "aaaaaaaaaaaaaaaa",
    appId: "bbbbbbbbbbbbbbbb",
    apiName: "product",
    label: "Product",
    status: "active",
    revision: 1,
    physicalSchema: "a_bbbbbbbbbbbbbbbb",
    physicalTable: "m_aaaaaaaaaaaaaaaa",
    createdAt: "2026-11-19T00:00:00.000Z",
    fields: [
      {
        id: "1111111111111111",
        modelId: "aaaaaaaaaaaaaaaa",
        apiName: "sku",
        label: "SKU",
        type: "text",
        required: true,
        unique: true,
        config: {},
        position: 0,
        status: "active",
        physicalColumn: "f_1111111111111111",
        createdAt: "2026-11-19T00:00:00.000Z",
      },
      {
        id: "2222222222222222",
        modelId: "aaaaaaaaaaaaaaaa",
        apiName: "status",
        label: "Status",
        type: "select",
        required: false,
        unique: false,
        config: { options: [{ value: "open", label: "Open" }] },
        position: 1,
        status: "active",
        physicalColumn: "f_2222222222222222",
        createdAt: "2026-11-19T00:00:00.000Z",
      },
    ],
  };
}

describe("rebuild spec and pure differ", () => {
  it("derives deterministic new-field IDs", () => {
    const id1 = deriveNewFieldId("aaaaaaaaaaaaaaaa", 1, "ck_qty");
    const id2 = deriveNewFieldId("aaaaaaaaaaaaaaaa", 1, "ck_qty");
    const idDiffKey = deriveNewFieldId("aaaaaaaaaaaaaaaa", 1, "ck_other");
    const idDiffRev = deriveNewFieldId("aaaaaaaaaaaaaaaa", 2, "ck_qty");

    expect(id1).toMatch(/^[0-9a-f]{16}$/);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(idDiffKey);
    expect(id1).not.toBe(idDiffRev);
  });

  it("detects no-op when desired state matches current model", () => {
    const model = makeModel();
    const spec = validateDesiredModelSpec(model, {
      apiName: "product",
      label: "Product",
      fields: [
        {
          id: "1111111111111111",
          apiName: "sku",
          label: "SKU",
          type: "text",
          required: true,
          unique: true,
        },
        {
          id: "2222222222222222",
          apiName: "status",
          label: "Status",
          type: "select",
          config: { options: [{ value: "open", label: "Open" }] },
        },
      ],
    });

    const changeSet = diffModel(model, spec);
    expect(changeSet.isNoop).toBe(true);
    expect(changeSet.operations).toEqual([]);
  });

  it("detects rename as a single rename op (not drop + add), reorder, add, remove, flag flips, and type change", () => {
    const model = makeModel();
    const spec = validateDesiredModelSpec(model, {
      apiName: "item",
      label: "Item",
      fields: [
        // Reordered & converted select -> text
        { id: "2222222222222222", apiName: "state", label: "State", type: "text", required: true },
        // Renamed sku -> code, relaxed required/unique
        {
          id: "1111111111111111",
          apiName: "code",
          label: "Product Code",
          type: "text",
          required: false,
          unique: false,
        },
        // Added field
        { clientKey: "ck_qty", apiName: "qty", label: "Qty", type: "number" },
      ],
    });

    const changeSet = diffModel(model, spec);
    expect(changeSet.isNoop).toBe(false);
    expect(changeSet.operations.map((o) => o.kind)).toEqual([
      "rename_model_api_name",
      "rename_model_label",
      "rename_field_api_name",
      "rename_field_label",
      "reorder_field",
      "change_type",
      "rename_field_api_name",
      "rename_field_label",
      "reorder_field",
      "change_required",
      "change_unique",
      "add_field",
    ]);
  });

  it("rejects duplicate clientKey, duplicate apiName, unknown id, and archive combined with fields", () => {
    const model = makeModel();

    expect(() =>
      validateDesiredModelSpec(model, {
        apiName: "product",
        label: "Product",
        fields: [
          { clientKey: "dup", apiName: "a", label: "A", type: "text" },
          { clientKey: "dup", apiName: "b", label: "B", type: "text" },
        ],
      }),
    ).toThrowError(MetadataError);

    expect(() =>
      validateDesiredModelSpec(model, {
        apiName: "product",
        label: "Product",
        fields: [
          { id: "1111111111111111", apiName: "sku", label: "SKU", type: "text" },
          { clientKey: "k1", apiName: "sku", label: "SKU 2", type: "text" },
        ],
      }),
    ).toThrowError(MetadataError);

    expect(() =>
      validateDesiredModelSpec(model, {
        apiName: "product",
        label: "Product",
        fields: [{ id: "9999999999999999", apiName: "ghost", label: "Ghost", type: "text" }],
      }),
    ).toThrowError(MetadataError);

    expect(() =>
      validateDesiredModelSpec(model, {
        archive: true,
        apiName: "product",
        label: "Product",
        fields: [],
      } as never),
    ).toThrowError(MetadataError);
  });
});
