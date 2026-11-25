import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  ERROR_CODES,
  type FieldDto,
  MAX_DEFAULT_COLUMNS,
  type ModelWithFieldsDto,
} from "@erp/shared";
import { beforeEach, describe, expect, it } from "vitest";
import {
  formStateToSettingsPayload,
  getAutomaticDisplayFieldPreview,
  getEligibleDisplayFields,
  isModelSettingsDirty,
  mapApiNamesToFieldIds,
  mapFieldIdsToApiNames,
  mapModelSettingsError,
  modelSettingsToFormState,
  moveDefaultColumn,
  toggleDefaultColumn,
  validateModelSettingsForm,
} from "@/features/builder/model-settings";
import {
  clearSavedColumnIds,
  getDefaultVisibleColumnIds,
  loadVisibleColumnIds,
  saveVisibleColumnIds,
} from "@/features/records/column-preferences";
import {
  getAutomaticDisplayField,
  getDisplayField,
  getRecordDisplayLabel,
} from "@/features/records/display-field";
import { ApiError } from "@/lib/errors";
import { i18n } from "@/lib/i18n";

const t = i18n.t.bind(i18n);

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

function makeCatalogModel(
  fields: CatalogField[],
  overrides: Partial<CatalogModel> = {},
): CatalogModel {
  return {
    apiName: overrides.apiName ?? "products",
    label: overrides.label ?? "Products",
    scope: overrides.scope ?? "company",
    revision: overrides.revision ?? 1,
    displayField: overrides.displayField ?? null,
    defaultColumns: overrides.defaultColumns ?? null,
    permissions: overrides.permissions ?? {
      read: true,
      create: true,
      update: true,
      delete: true,
    },
    fields,
  };
}

function makeDtoField(
  overrides: Partial<FieldDto> & Pick<FieldDto, "id" | "apiName" | "type">,
): FieldDto {
  return {
    id: overrides.id,
    modelId: overrides.modelId ?? "m1",
    apiName: overrides.apiName,
    label: overrides.label ?? overrides.apiName,
    type: overrides.type,
    required: overrides.required ?? false,
    unique: overrides.unique ?? false,
    config: overrides.config ?? {},
    position: overrides.position ?? 1,
    status: overrides.status ?? "active",
    physicalColumn: overrides.physicalColumn ?? `f_${overrides.id}`,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...(overrides.relation ? { relation: overrides.relation } : {}),
  };
}

function makeDtoModel(
  fields: FieldDto[],
  settings?: ModelWithFieldsDto["settings"],
): ModelWithFieldsDto {
  return {
    id: "m1",
    appId: "a1",
    apiName: "products",
    label: "Products",
    scope: "company",
    status: "active",
    revision: 3,
    physicalSchema: "a_a1",
    physicalTable: "m_m1",
    ...(settings !== undefined ? { settings } : {}),
    createdAt: "2026-01-01T00:00:00.000Z",
    fields,
  };
}

const SAMPLE_RECORD: DataRecord = {
  id: "12345678-90ab-cdef-1234-567890abcdef",
  createdAt: "2026-03-15T10:30:00.000Z",
  updatedAt: "2026-03-15T10:30:00.000Z",
  createdBy: "u1",
  updatedBy: "u1",
};

describe("M4.4c Runtime & Settings Unit Gate (V27–V31)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("V27: getDisplayField and getRecordDisplayLabel respect explicit displayField and fall back to automatic precedence", () => {
    const skuField = makeField({
      apiName: "sku",
      label: "SKU",
      type: "text",
      required: true,
      position: 1,
    });
    const codeField = makeField({
      apiName: "code",
      label: "Code",
      type: "text",
      required: false,
      position: 2,
    });
    const nameField = makeField({
      apiName: "name",
      label: "Name",
      type: "text",
      required: false,
      position: 3,
    });
    const relField = makeField({
      apiName: "vendor",
      label: "Vendor",
      type: "many_to_one",
      position: 4,
      relation: { app: "core", model: "vendors", targetReadable: true },
    });

    // Automatic picks "name" ahead of required "sku"
    const autoModel = makeCatalogModel([skuField, codeField, nameField, relField]);
    expect(getAutomaticDisplayField(autoModel)?.apiName).toBe("name");
    expect(getDisplayField(autoModel)?.apiName).toBe("name");

    // Without "name", automatic picks first required text field ("sku") ahead of optional "code"
    const noNameModel = makeCatalogModel([codeField, skuField, relField]);
    expect(getAutomaticDisplayField(noNameModel)?.apiName).toBe("sku");

    // Explicit displayField overrides automatic ("code" wins over both "name" and required "sku")
    const explicitModel = makeCatalogModel([skuField, codeField, nameField, relField], {
      displayField: "code",
    });
    expect(getDisplayField(explicitModel)?.apiName).toBe("code");

    const rec: DataRecord = {
      ...SAMPLE_RECORD,
      sku: "SKU-999",
      code: "CODE-42",
      name: "Widget Alpha",
    };
    expect(getRecordDisplayLabel(rec, explicitModel)).toBe("CODE-42");

    // Empty explicit value falls back cleanly to shortened ID
    expect(getRecordDisplayLabel({ ...rec, code: "" }, explicitModel)).toBe("12345678");
    expect(getRecordDisplayLabel({ ...rec, code: null }, explicitModel)).toBe("12345678");

    // Stale/unknown displayField falls back gracefully to automatic ("name")
    const brokenRefModel = makeCatalogModel([skuField, codeField, nameField], {
      displayField: "deleted_field",
    });
    expect(getDisplayField(brokenRefModel)?.apiName).toBe("name");
    expect(getRecordDisplayLabel(rec, brokenRefModel)).toBe("Widget Alpha");
  });

  it("V28: getDefaultVisibleColumnIds and loadVisibleColumnIds honor defaultColumns, preserve exact order, drop missing fields, and only cap narrow screens for automatic mode", () => {
    const twelveFields = Array.from({ length: 12 }, (_, idx) =>
      makeField({
        apiName: `f${idx + 1}`,
        label: `Field ${idx + 1}`,
        type: "text",
        position: idx + 1,
      }),
    );

    // Automatic mode caps narrow screens at 8 columns
    const autoModel = makeCatalogModel(twelveFields);
    expect(getDefaultVisibleColumnIds(autoModel, false)).toHaveLength(12);
    expect(getDefaultVisibleColumnIds(autoModel, true)).toEqual([
      "f1",
      "f2",
      "f3",
      "f4",
      "f5",
      "f6",
      "f7",
      "f8",
    ]);

    // Explicit defaultColumns (10 active user columns in non-position order)
    const explicitCols = ["f10", "f2", "f9", "f1", "f3", "f4", "f5", "f6", "f7", "f8"];
    const explicitModel = makeCatalogModel(twelveFields, { defaultColumns: explicitCols });
    expect(getDefaultVisibleColumnIds(explicitModel, false)).toEqual(explicitCols);
    // Explicit configuration bypasses automatic 8-column narrow-screen cap
    expect(getDefaultVisibleColumnIds(explicitModel, true)).toEqual(explicitCols);

    // Unknown/removed fields and system columns in defaultColumns are silently filtered out
    const partialModel = makeCatalogModel(twelveFields, {
      defaultColumns: ["f10", "removed_col", "createdAt", "f2"],
    });
    expect(getDefaultVisibleColumnIds(partialModel, false)).toEqual(["f10", "f2"]);

    // If all configured columns are unknown/empty, falls back to automatic defaults
    const emptyFallbackModel = makeCatalogModel(twelveFields, {
      defaultColumns: ["removed_col_1", "createdAt"],
    });
    expect(getDefaultVisibleColumnIds(emptyFallbackModel, false)).toEqual(
      twelveFields.map((f) => f.apiName),
    );

    // localStorage override takes precedence until cleared, then returns explicit defaults
    const userId = "user-1";
    const appName = "inv";
    const modelName = "products";

    expect(loadVisibleColumnIds(userId, appName, modelName, explicitModel, false)).toEqual({
      visibleColumnIds: explicitCols,
      droppedMissingColumns: false,
    });

    saveVisibleColumnIds(userId, appName, modelName, ["f1", "f2"]);
    expect(loadVisibleColumnIds(userId, appName, modelName, explicitModel, false)).toEqual({
      visibleColumnIds: ["f1", "f2"],
      droppedMissingColumns: false,
    });

    clearSavedColumnIds(userId, appName, modelName);
    expect(loadVisibleColumnIds(userId, appName, modelName, explicitModel, false)).toEqual({
      visibleColumnIds: explicitCols,
      droppedMissingColumns: false,
    });
  });

  it("V29: Settings form logic enforces active text-only display fields, preview text, max 12 columns, reordering, and Reset to automatic", () => {
    const sku = makeDtoField({
      id: "f1",
      apiName: "sku",
      label: "SKU",
      type: "text",
      required: true,
      position: 1,
    });
    const name = makeDtoField({
      id: "f2",
      apiName: "name",
      label: "Name",
      type: "text",
      position: 2,
    });
    const price = makeDtoField({
      id: "f3",
      apiName: "price",
      label: "Price",
      type: "decimal",
      config: { precision: 12, scale: 2 },
      position: 3,
    });
    const archivedTxt = makeDtoField({
      id: "f4",
      apiName: "old_label",
      label: "Old Label",
      type: "text",
      status: "archived",
      position: 4,
    });
    const vendorRel = makeDtoField({
      id: "f5",
      apiName: "vendor",
      label: "Vendor",
      type: "many_to_one",
      position: 5,
    });

    const allFields = [sku, name, price, archivedTxt, vendorRel];

    // Automatic preview follows heuristic over active fields only
    expect(getAutomaticDisplayFieldPreview(allFields)?.apiName).toBe("name");
    expect(getAutomaticDisplayFieldPreview([sku, price])?.apiName).toBe("sku");
    expect(getAutomaticDisplayFieldPreview([price, vendorRel])).toBeNull();
    expect(
      t("builder.settings.automaticOption", {
        field: getAutomaticDisplayFieldPreview(allFields)?.label,
      }),
    ).toBe("Automatic (currently: Name)");

    // Eligible display fields include only active text fields
    expect(getEligibleDisplayFields(allFields).map((f) => f.id)).toEqual(["f1", "f2"]);

    // Column toggle, max 12 cap, and move up/down
    const thirteenFields = Array.from({ length: MAX_DEFAULT_COLUMNS + 1 }, (_, i) =>
      makeDtoField({ id: `c${i + 1}`, apiName: `col_${i + 1}`, type: "text", position: i + 1 }),
    );
    let cols: string[] | null = null;
    for (let i = 0; i < MAX_DEFAULT_COLUMNS; i += 1) {
      const target = thirteenFields[i];
      if (!target) continue;
      const res = toggleDefaultColumn(cols, target.id);
      expect(res.limitExceeded).toBe(false);
      cols = res.next;
    }
    expect(cols).toHaveLength(MAX_DEFAULT_COLUMNS);

    // 13th column refused
    const refused = toggleDefaultColumn(cols, "c13");
    expect(refused.limitExceeded).toBe(true);
    expect(refused.next).toHaveLength(MAX_DEFAULT_COLUMNS);

    // Move up / down reorders deterministically and bounds safely
    expect(moveDefaultColumn(["f1", "f2", "f3"], "f3", "up")).toEqual(["f1", "f3", "f2"]);
    expect(moveDefaultColumn(["f1", "f2", "f3"], "f1", "up")).toEqual(["f1", "f2", "f3"]);
    expect(moveDefaultColumn(["f1", "f2", "f3"], "f1", "down")).toEqual(["f2", "f1", "f3"]);
    expect(moveDefaultColumn(["f1", "f2", "f3"], "f3", "down")).toEqual(["f1", "f2", "f3"]);

    // Validation catches empty column array, >12 columns, and non-text displayFieldId
    expect(
      validateModelSettingsForm({ displayFieldId: "f3", defaultColumnIds: null }, allFields, t),
    ).toMatchObject({ valid: false });
    expect(
      validateModelSettingsForm({ displayFieldId: null, defaultColumnIds: [] }, allFields, t),
    ).toMatchObject({ valid: false });
    expect(
      validateModelSettingsForm(
        { displayFieldId: null, defaultColumnIds: thirteenFields.map((f) => f.id) },
        thirteenFields,
        t,
      ),
    ).toMatchObject({ valid: false });

    // Reset to automatic produces null payload
    const resetPayload = formStateToSettingsPayload(3, {
      displayFieldId: null,
      defaultColumnIds: null,
    });
    expect(resetPayload).toEqual({
      baseRevision: 3,
      displayFieldId: null,
      defaultColumnIds: null,
    });
  });

  it("V30: Payload mapping maps API names to IDs and back, detects pristine vs dirty state cleanly", () => {
    const f1 = makeDtoField({ id: "id-1", apiName: "sku", type: "text", position: 1 });
    const f2 = makeDtoField({ id: "id-2", apiName: "name", type: "text", position: 2 });
    const f3 = makeDtoField({ id: "id-3", apiName: "price", type: "decimal", position: 3 });
    const fields = [f1, f2, f3];

    expect(mapFieldIdsToApiNames(["id-3", "missing", "id-1"], fields)).toEqual(["price", "sku"]);
    expect(mapApiNamesToFieldIds(["price", "missing", "sku"], fields)).toEqual(["id-3", "id-1"]);

    const model = makeDtoModel(fields, {
      displayFieldId: "id-1",
      defaultColumnIds: ["id-3", "id-2"],
    });
    const initial = modelSettingsToFormState(model);
    expect(initial).toEqual({
      displayFieldId: "id-1",
      defaultColumnIds: ["id-3", "id-2"],
    });

    // Pristine check
    expect(
      isModelSettingsDirty(initial, { displayFieldId: "id-1", defaultColumnIds: ["id-3", "id-2"] }),
    ).toBe(false);
    // Dirty checks: displayField change, reorder, null transition
    expect(
      isModelSettingsDirty(initial, { displayFieldId: "id-2", defaultColumnIds: ["id-3", "id-2"] }),
    ).toBe(true);
    expect(
      isModelSettingsDirty(initial, { displayFieldId: "id-1", defaultColumnIds: ["id-2", "id-3"] }),
    ).toBe(true);
    expect(isModelSettingsDirty(initial, { displayFieldId: "id-1", defaultColumnIds: null })).toBe(
      true,
    );
    expect(
      isModelSettingsDirty(
        { displayFieldId: null, defaultColumnIds: null },
        { displayFieldId: null, defaultColumnIds: null },
      ),
    ).toBe(false);

    expect(formStateToSettingsPayload(model.revision, initial)).toEqual({
      baseRevision: 3,
      displayFieldId: "id-1",
      defaultColumnIds: ["id-3", "id-2"],
    });
  });

  it("V31: Error mapping maps SETTINGS_INVALID field details and PLAN_STALE to right controls, and W07 completeness holds", () => {
    // PLAN_STALE -> stale banner flag + message
    const staleErr = new ApiError(409, "PLAN_STALE", "Model changed to revision 4");
    const staleMapped = mapModelSettingsError(staleErr, t);
    expect(staleMapped.isStale).toBe(true);
    expect(staleMapped.bannerError).toBeTruthy();

    // SETTINGS_INVALID with displayFieldId detail
    const dfErr = new ApiError(400, "SETTINGS_INVALID", "Invalid display field", [
      { field: "displayFieldId", code: "SETTINGS_INVALID", message: "Display field must be text" },
    ]);
    expect(mapModelSettingsError(dfErr, t)).toEqual({
      isStale: false,
      displayFieldError: "Display field must be text",
    });

    // SETTINGS_INVALID with defaultColumnIds detail
    const dcErr = new ApiError(400, "SETTINGS_INVALID", "Too many columns", [
      {
        field: "defaultColumnIds",
        code: "SETTINGS_INVALID",
        message: "defaultColumnIds cannot exceed 12 fields",
      },
    ]);
    expect(mapModelSettingsError(dcErr, t)).toEqual({
      isStale: false,
      defaultColumnsError: "defaultColumnIds cannot exceed 12 fields",
    });

    // W07 completeness invariant: every shared ERROR_CODE has an English message including SETTINGS_INVALID
    expect(ERROR_CODES).toContain("SETTINGS_INVALID");
    for (const code of ERROR_CODES) {
      expect(i18n.exists(`errors.${code}`)).toBe(true);
      expect(t(`errors.${code}`).length).toBeGreaterThan(0);
    }
  });
});
