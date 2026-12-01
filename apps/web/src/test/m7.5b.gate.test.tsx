import type {
  CatalogField,
  CatalogModel,
  ModelWithFieldsDto,
  RecordHistoryEntry,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  formStateToSettingsPayload,
  isModelSettingsDirty,
  modelSettingsToFormState,
} from "@/features/builder/model-settings";
import {
  formatHistoryEntries,
  isRecordArchived,
  isRecordFormReadOnly,
} from "@/features/records/history-helpers";
import {
  DEFAULT_LIST_URL_STATE,
  decodeListUrlState,
  encodeListUrlState,
} from "@/features/records/list-state";
import arMessages from "@/lib/i18n/ar.json";
import enMessages from "@/lib/i18n/en.json";

const SAMPLE_FIELDS: CatalogField[] = [
  {
    apiName: "title",
    label: "Title",
    type: "text",
    required: true,
    unique: false,
    position: 0,
    config: {},
  },
  {
    apiName: "amount",
    label: "Amount",
    type: "decimal",
    required: false,
    unique: false,
    position: 1,
    config: { precision: 10, scale: 2 },
  },
  {
    apiName: "approved",
    label: "Approved",
    type: "boolean",
    required: false,
    unique: false,
    position: 2,
    config: {},
  },
  {
    apiName: "status",
    label: "Status",
    type: "select",
    required: false,
    unique: false,
    position: 3,
    config: {
      options: [
        { value: "draft", label: "Draft" },
        { value: "posted", label: "Posted" },
      ],
    },
  },
];

const SAMPLE_MODEL: CatalogModel = {
  apiName: "invoice",
  label: "Invoice",
  scope: "company",
  revision: 1,
  softDelete: true,
  permissions: { read: true, create: true, update: true, delete: true },
  fields: SAMPLE_FIELDS,
};

describe("M7.5b Web Unit Gate (V65-V68)", () => {
  it("V65: history formatting helpers & isRecordArchived / isRecordFormReadOnly logic", () => {
    expect(isRecordArchived(null)).toBe(false);
    expect(isRecordArchived({ archivedAt: null })).toBe(false);
    expect(isRecordArchived({ archivedAt: "2026-12-01T10:00:00.000Z" })).toBe(true);

    expect(isRecordFormReadOnly({ isCreateMode: true, canUpdate: false, archived: true })).toBe(
      false,
    );
    expect(isRecordFormReadOnly({ isCreateMode: false, canUpdate: true, archived: false })).toBe(
      false,
    );
    expect(isRecordFormReadOnly({ isCreateMode: false, canUpdate: true, archived: true })).toBe(
      true,
    );
    expect(isRecordFormReadOnly({ isCreateMode: false, canUpdate: false, archived: false })).toBe(
      true,
    );

    const entries: RecordHistoryEntry[] = [
      {
        id: "h1",
        action: "update",
        actorId: "user-1",
        createdAt: "2026-12-01T10:00:00.000Z",
        changes: {
          title: { old: "Inv 1", new: "Inv 1A" },
          amount: { old: null, new: "1234.50" },
          approved: { old: false, new: true },
          status: { old: "draft", new: "posted" },
        },
      },
    ];

    const formatted = formatHistoryEntries(entries, SAMPLE_FIELDS, "(empty)", {
      trueLabel: "Yes",
      falseLabel: "No",
    });
    expect(formatted).toHaveLength(1);
    expect(formatted[0]?.diffs).toEqual([
      { fieldName: "title", fieldLabel: "Title", oldText: "Inv 1", newText: "Inv 1A" },
      { fieldName: "amount", fieldLabel: "Amount", oldText: "(empty)", newText: "1,234.50" },
      { fieldName: "approved", fieldLabel: "Approved", oldText: "No", newText: "Yes" },
      { fieldName: "status", fieldLabel: "Status", oldText: "Draft", newText: "Posted" },
    ]);
  });

  it("V66: list-state.ts URL parsing/serialization for archived filter (active omitted, all, only)", () => {
    const activeParams = encodeListUrlState({ ...DEFAULT_LIST_URL_STATE, archived: "active" });
    expect(activeParams.has("archived")).toBe(false);

    const allParams = encodeListUrlState({ ...DEFAULT_LIST_URL_STATE, archived: "all" });
    expect(allParams.get("archived")).toBe("all");
    expect(decodeListUrlState(allParams, SAMPLE_MODEL).archived).toBe("all");

    const onlyParams = encodeListUrlState({ ...DEFAULT_LIST_URL_STATE, archived: "only" });
    expect(onlyParams.get("archived")).toBe("only");
    expect(decodeListUrlState(onlyParams, SAMPLE_MODEL).archived).toBe("only");

    const invalid = decodeListUrlState(new URLSearchParams("archived=bogus"), SAMPLE_MODEL);
    expect(invalid.archived).toBeUndefined();
    expect(invalid.hadInvalidUrlState).toBe(true);
  });

  it("V67: model-settings.ts softDelete state, dirty tracking, and payload serialization", () => {
    const model: Pick<ModelWithFieldsDto, "fields" | "settings"> = {
      fields: [],
      settings: { softDelete: false },
    };
    const initial = modelSettingsToFormState(model);
    expect(initial.softDelete).toBe(false);
    expect(isModelSettingsDirty(initial, { ...initial })).toBe(false);

    const modified = { ...initial, softDelete: true };
    expect(isModelSettingsDirty(initial, modified)).toBe(true);
    expect(formStateToSettingsPayload(3, modified)).toEqual({
      baseRevision: 3,
      displayFieldId: null,
      defaultColumnIds: null,
      softDelete: true,
    });
  });

  it("V68: en.json and ar.json have 100% key parity for M7.5b history and soft-delete keys", () => {
    expect(Object.keys(arMessages.records)).toEqual(Object.keys(enMessages.records));
    expect(Object.keys(arMessages.records.archivedFilter)).toEqual(
      Object.keys(enMessages.records.archivedFilter),
    );
    expect(Object.keys(arMessages.records.archiveDialog)).toEqual(
      Object.keys(enMessages.records.archiveDialog),
    );
    expect(Object.keys(arMessages.records.history)).toEqual(
      Object.keys(enMessages.records.history),
    );
    expect(Object.keys(arMessages.records.history.actions)).toEqual(
      Object.keys(enMessages.records.history.actions),
    );
    expect(arMessages.builder.settings.softDeleteLabel.length).toBeGreaterThan(0);
    expect(arMessages.builder.settings.softDeleteHelp.length).toBeGreaterThan(0);
    expect(arMessages.errors.RECORD_ARCHIVED.length).toBeGreaterThan(0);
    expect(arMessages.errors.RECORD_NOT_ARCHIVED.length).toBeGreaterThan(0);
    expect(arMessages.errors.SOFT_DELETE_NOT_ENABLED.length).toBeGreaterThan(0);
  });
});
