import { type CatalogModel, computeSequencePeriodKey, formatSequenceValue } from "@erp/shared";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import {
  createEmptyDraftField,
  draftFieldToConfig,
  parseDraftDefaultValue,
  validateDraftField,
} from "@/features/builder/draft";
import { buildFormSchema, recordToFormValues } from "@/features/records/form-schema";
import arMessages from "@/lib/i18n/ar.json";
import enMessages from "@/lib/i18n/en.json";

const passthroughT = ((key: string) => key) as unknown as TFunction;

describe("M7.5a pure web helpers & i18n parity", () => {
  it("V61: formatSequenceValue & computeSequencePeriodKey format tokens, padding, and periods in UTC", () => {
    const dt = new Date("2026-03-09T23:45:00Z");
    expect(
      formatSequenceValue({ prefix: "INV-{YYYY}-{MM}-", suffix: "-{YY}", padding: 4 }, 7, dt),
    ).toBe("INV-2026-03-0007-26");
    expect(formatSequenceValue({ prefix: "", suffix: "", padding: 3 }, 1234, dt)).toBe("1234");

    expect(computeSequencePeriodKey("none", dt)).toBe("global");
    expect(computeSequencePeriodKey("yearly", dt)).toBe("2026");
    expect(computeSequencePeriodKey("monthly", dt)).toBe("2026-03");
  });

  it("V62: builder field draft validation and config serialization enforce defaultValue & sequenceId rules", () => {
    const numField = {
      ...createEmptyDraftField("k1", "number"),
      label: "Quantity",
      apiName: "qty",
      defaultValue: "10",
    };
    expect(parseDraftDefaultValue(numField)).toEqual({ ok: true, value: 10 });
    expect(draftFieldToConfig(numField)).toEqual({ defaultValue: 10 });

    const badNumField = { ...numField, defaultValue: "abc" };
    expect(parseDraftDefaultValue(badNumField).ok).toBe(false);
    expect(
      validateDraftField(badNumField, {
        modelScope: "shared",
        existingApiNames: [],
        t: passthroughT,
      }).defaultValue,
    ).toBeDefined();

    const conflictText = {
      ...createEmptyDraftField("k2", "text"),
      label: "Code",
      apiName: "code",
      defaultValue: "ABC",
      sequenceId: "seq-1",
    };
    expect(
      validateDraftField(conflictText, {
        modelScope: "shared",
        existingApiNames: [],
        t: passthroughT,
      }).defaultValue,
    ).toBe("builder.fieldEditor.errors.defaultAndSequenceConflict");

    const seqText = { ...conflictText, defaultValue: undefined };
    expect(draftFieldToConfig(seqText)).toEqual({ sequenceId: "seq-1" });
  });

  it("V63: recordToFormValues & buildFormSchema pre-fill defaultValue and allow blank autoSequence on create", () => {
    const model: Pick<CatalogModel, "fields"> = {
      fields: [
        {
          apiName: "code",
          label: "Code",
          type: "text",
          required: true,
          unique: true,
          position: 0,
          config: {},
          autoSequence: true,
        },
        {
          apiName: "title",
          label: "Title",
          type: "text",
          required: true,
          unique: false,
          position: 1,
          config: {},
          defaultValue: "Untitled",
        },
        {
          apiName: "active",
          label: "Active",
          type: "boolean",
          required: true,
          unique: false,
          position: 2,
          config: {},
          defaultValue: true,
        },
      ],
    };

    const initial = recordToFormValues(model, null);
    expect(initial).toEqual({
      code: "",
      title: "Untitled",
      active: "true",
    });

    const createSchema = buildFormSchema(model, { mode: "create", t: passthroughT });
    expect(createSchema.safeParse({ code: "", title: "Hello", active: "true" }).success).toBe(true);
    expect(createSchema.safeParse({ code: "", title: "   ", active: "true" }).success).toBe(false);

    const editSchema = buildFormSchema(model, { mode: "edit", t: passthroughT });
    expect(editSchema.safeParse({ code: "", title: "Hello", active: "true" }).success).toBe(false);
  });

  it("V64: en.json and ar.json have 100% key parity for M7.5a sequence and field-default keys", () => {
    const enSeqKeys = Object.keys(enMessages.builder.sequences);
    const arSeqKeys = Object.keys(arMessages.builder.sequences);
    expect(arSeqKeys).toEqual(enSeqKeys);

    expect(Object.keys(arMessages.builder.fieldEditor.defaults)).toEqual(
      Object.keys(enMessages.builder.fieldEditor.defaults),
    );
    expect(arMessages.form.autoSequencePlaceholder.length).toBeGreaterThan(0);
    expect(enMessages.form.autoSequencePlaceholder.length).toBeGreaterThan(0);
  });
});
