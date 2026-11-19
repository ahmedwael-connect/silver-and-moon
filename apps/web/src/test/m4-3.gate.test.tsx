import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
  validateUuid,
} from "@erp/shared";
import i18n from "i18next";
import { describe, expect, it } from "vitest";
import { localInputToUtcIso, utcIsoToLocalInput } from "@/features/records/datetime";
import { mapServerErrorToForm } from "@/features/records/form-errors";
import {
  buildFormSchema,
  formValuesToCreatePayload,
  formValuesToPatchPayload,
  recordToFormValues,
} from "@/features/records/form-schema";
import { ApiError } from "@/lib/errors";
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

const ALL_TYPES_MODEL: CatalogModel = {
  apiName: "product",
  label: "Product",
  scope: "company",
  revision: 1,
  permissions: { read: true, create: true, update: true, delete: true },
  fields: [
    makeField({ apiName: "name", label: "Name", type: "text", required: true, position: 1 }),
    makeField({ apiName: "notes", label: "Notes", type: "text", required: false, position: 2 }),
    makeField({ apiName: "qty", label: "Qty", type: "number", required: false, position: 3 }),
    makeField({
      apiName: "price",
      label: "Price",
      type: "decimal",
      required: false,
      position: 4,
      config: { precision: 7, scale: 2 },
    }),
    makeField({ apiName: "active", label: "Active", type: "boolean", required: true, position: 5 }),
    makeField({
      apiName: "release_date",
      label: "Release Date",
      type: "date",
      required: false,
      position: 6,
    }),
    makeField({
      apiName: "checked_at",
      label: "Checked At",
      type: "datetime",
      required: false,
      position: 7,
    }),
    makeField({
      apiName: "status",
      label: "Status",
      type: "select",
      required: false,
      position: 8,
      config: {
        options: [
          { value: "draft", label: "Draft" },
          { value: "published", label: "Published" },
        ],
      },
    }),
    makeField({
      apiName: "category_id",
      label: "Category",
      type: "many_to_one",
      required: false,
      position: 9,
      relation: { app: "inventory", model: "category", targetReadable: true },
    }),
  ],
};

describe("M4.3 Unit Gate (V07–V13)", () => {
  it("V07: shared validators enforce identical boundary rules", () => {
    // Decimal(5, 2) boundary table: 999.99 ok; 1000.00 and 1.234 rejected
    expect(validateDecimalString("999.99", { precision: 5, scale: 2 })).toEqual({
      ok: true,
      value: "999.99",
    });
    expect(validateDecimalString("-999.99", { precision: 5, scale: 2 })).toEqual({
      ok: true,
      value: "-999.99",
    });
    expect(validateDecimalString("1000.00", { precision: 5, scale: 2 }).ok).toBe(false);
    expect(validateDecimalString("1.234", { precision: 5, scale: 2 }).ok).toBe(false);

    // Safe integer edges (BigInt checked before Number)
    expect(validateSafeInteger(String(Number.MAX_SAFE_INTEGER), { allowString: true })).toEqual({
      ok: true,
      value: Number.MAX_SAFE_INTEGER,
    });
    expect(validateSafeInteger(String(Number.MIN_SAFE_INTEGER), { allowString: true })).toEqual({
      ok: true,
      value: Number.MIN_SAFE_INTEGER,
    });
    expect(validateSafeInteger("9007199254740992", { allowString: true }).ok).toBe(false);
    expect(validateSafeInteger("-9007199254740992", { allowString: true }).ok).toBe(false);
    expect(validateSafeInteger("1.5", { allowString: true }).ok).toBe(false);
    expect(validateSafeInteger("1e3", { allowString: true }).ok).toBe(false);
    expect(validateSafeInteger("+5", { allowString: true }).ok).toBe(false);
    expect(validateSafeInteger(" 5", { allowString: true }).ok).toBe(false);

    // Leap day calendar validation
    expect(validateCalendarDate("2024-02-29").ok).toBe(true);
    expect(validateCalendarDate("2025-02-29").ok).toBe(false);
    expect(validateCalendarDate("2026-04-31").ok).toBe(false);

    // ISO datetime must have Z or explicit offset
    expect(validateIsoDatetime("2026-03-15T10:30:00.000Z").ok).toBe(true);
    expect(validateIsoDatetime("2026-03-15T10:30:00+13:00").ok).toBe(true);
    expect(validateIsoDatetime("2026-03-15T10:30:00").ok).toBe(false);

    // Text & Boolean
    expect(validateTextValue("hello").ok).toBe(true);
    expect(validateTextValue(123).ok).toBe(false);
    expect(validateBooleanValue(true).ok).toBe(true);
    expect(validateBooleanValue("true").ok).toBe(false);

    // Select membership & UUID
    expect(validateSelectOption("open", new Set(["open", "closed"])).ok).toBe(true);
    expect(validateSelectOption("archived", new Set(["open", "closed"])).ok).toBe(false);
    expect(validateUuid("12345678-90ab-cdef-1234-567890abcdef").ok).toBe(true);
    expect(validateUuid("not-a-uuid").ok).toBe(false);
  });

  it("V08: recordToFormValues and formValuesToPayload handle create, patch, nulling, and blank required text", () => {
    const emptyForm = recordToFormValues(ALL_TYPES_MODEL, null);
    expect(emptyForm.active).toBe("false");
    expect(emptyForm.name).toBe("");
    expect(emptyForm.notes).toBe("");

    // Create omits empty optionals
    const createPayload = formValuesToCreatePayload(ALL_TYPES_MODEL, {
      ...emptyForm,
      name: "  Widget A  ",
      qty: "42",
      price: "19.95",
      active: "true",
    });
    expect(createPayload).toEqual({
      name: "  Widget A  ",
      qty: 42,
      price: "19.95",
      active: true,
    });
    expect("notes" in createPayload).toBe(false);
    expect("release_date" in createPayload).toBe(false);

    // Blank required text is blocked by UI schema
    const schema = buildFormSchema(ALL_TYPES_MODEL, { t: i18n.t.bind(i18n) });
    const blankCheck = schema.safeParse({ ...emptyForm, name: "   " });
    expect(blankCheck.success).toBe(false);

    // Record -> FormValues -> Patch (only dirty fields, clearing sends null)
    const loaded: DataRecord = {
      id: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-03-15T10:00:00.000Z",
      updatedAt: "2026-03-15T10:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u1",
      name: "Widget A",
      notes: "Optional note",
      qty: 10,
      price: "12.50",
      active: true,
      release_date: "2026-03-15",
      checked_at: "2026-03-15T10:30:00.000Z",
      status: "draft",
      category_id: { id: "22222222-2222-4222-8222-222222222222", name: "Hardware" },
    };

    const initial = recordToFormValues(ALL_TYPES_MODEL, loaded);
    expect(initial.category_id).toBe("22222222-2222-4222-8222-222222222222");
    expect(initial.active).toBe("true");
    expect(initial.checked_at).toBe("2026-03-15T23:30:00");

    // Edit price and clear notes -> patch contains only price and notes: null
    const patch = formValuesToPatchPayload(
      ALL_TYPES_MODEL,
      { ...initial, price: "15.00", notes: "" },
      initial,
    );
    expect(patch.dirtyFields).toEqual(["notes", "price"]);
    expect(patch.payload).toEqual({ notes: null, price: "15.00" });
  });

  it("V09: datetime helpers round-trip in Auckland, detect nonexistent DST time, and resolve ambiguous DST time to first occurrence", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Pacific/Auckland");

    // Stable round-trip (dropping milliseconds)
    const utcIso = "2026-03-15T10:30:45.123Z";
    const localStr = utcIsoToLocalInput(utcIso);
    expect(localStr).toBe("2026-03-15T23:30:45");
    expect(localInputToUtcIso(localStr)).toEqual({
      ok: true,
      value: "2026-03-15T10:30:45.000Z",
    });

    // Nonexistent local time when NZ DST springs forward (2026-09-27 02:00 -> 03:00)
    expect(localInputToUtcIso("2026-09-27T02:30:00")).toEqual({
      ok: false,
      code: "NONEXISTENT_LOCAL_TIME",
    });

    // Ambiguous local time when NZ DST falls back (2026-04-05 02:30 happens twice:
    // 1st in NZDT UTC+13 = 2026-04-04T13:30:00.000Z, 2nd in NZST UTC+12 = 2026-04-04T14:30:00.000Z)
    expect(localInputToUtcIso("2026-04-05T02:30:00")).toEqual({
      ok: true,
      value: "2026-04-04T13:30:00.000Z",
    });
  });

  it("V10: number and decimal parsing reject floats/exponents/plus/spaces and enforce precision/scale without float conversion", () => {
    const schema = buildFormSchema(ALL_TYPES_MODEL, { t: i18n.t.bind(i18n) });
    const base = recordToFormValues(ALL_TYPES_MODEL, null);
    base.name = "Item";

    for (const badInt of ["1.5", "1e3", "+5", " 5", "9007199254740992", "-9007199254740992"]) {
      const res = schema.safeParse({ ...base, qty: badInt });
      expect(res.success, `Expected qty="${badInt}" to fail`).toBe(false);
    }

    // Decimal(7, 2): max 5 integer digits, max 2 scale digits
    expect(schema.safeParse({ ...base, price: "99999.99" }).success).toBe(true);
    expect(schema.safeParse({ ...base, price: "100000.00" }).success).toBe(false);
    expect(schema.safeParse({ ...base, price: "12.345" }).success).toBe(false);
    expect(schema.safeParse({ ...base, price: "abc" }).success).toBe(false);
  });

  it("V11: error mapper routes every server error code to field errors, banners, or special dialogs", () => {
    const t = i18n.t.bind(i18n);

    // VALIDATION_FAILED -> field + unknown field -> banner
    const valMapped = mapServerErrorToForm(
      new ApiError(400, "VALIDATION_FAILED", "Validation failed", [
        { field: "name", code: "REQUIRED_FIELD", message: "Name is required" },
        { field: "ghost_field", code: "INVALID_TYPE", message: "Bad ghost" },
      ]),
      ALL_TYPES_MODEL,
      t,
    );
    expect(valMapped.kind).toBe("field_validation");
    expect(valMapped.fieldErrors).toEqual({ name: "Name is required" });
    expect(valMapped.bannerError).toBe("Bad ghost");

    // UNIQUE_VIOLATION -> named field
    const uqMapped = mapServerErrorToForm(
      new ApiError(409, "UNIQUE_VIOLATION", "Duplicate", [
        { field: "name", code: "UNIQUE_VIOLATION", message: "Must be unique" },
      ]),
      ALL_TYPES_MODEL,
      t,
    );
    expect(uqMapped.fieldErrors.name).toBeTruthy();

    // INVALID_REFERENCE -> relation field
    const refMapped = mapServerErrorToForm(
      new ApiError(400, "INVALID_REFERENCE", "Bad ref", [
        { field: "category_id", code: "INVALID_REFERENCE", message: "Not found" },
      ]),
      ALL_TYPES_MODEL,
      t,
    );
    expect(refMapped.fieldErrors.category_id).toBeTruthy();

    // RECORD_NOT_FOUND, RECORD_REFERENCED, RECORD_CHANGED, MODEL_CHANGED, PERMISSION_DENIED, generic
    expect(
      mapServerErrorToForm(new ApiError(404, "RECORD_NOT_FOUND", "x"), ALL_TYPES_MODEL, t).kind,
    ).toBe("not_found");
    expect(
      mapServerErrorToForm(new ApiError(409, "RECORD_REFERENCED", "x"), ALL_TYPES_MODEL, t).kind,
    ).toBe("referenced");
    expect(
      mapServerErrorToForm(new ApiError(412, "RECORD_CHANGED", "x"), ALL_TYPES_MODEL, t).kind,
    ).toBe("conflict");
    expect(
      mapServerErrorToForm(new ApiError(409, "MODEL_CHANGED", "x"), ALL_TYPES_MODEL, t).kind,
    ).toBe("stale_catalog");
    expect(
      mapServerErrorToForm(new ApiError(403, "PERMISSION_DENIED", "x"), ALL_TYPES_MODEL, t).kind,
    ).toBe("permission_denied");

    const generic = mapServerErrorToForm(
      new ApiError(500, "INTERNAL_ERROR", "SELECT * FROM pg_catalog"),
      ALL_TYPES_MODEL,
      t,
    );
    expect(generic.kind).toBe("generic");
    expect(generic.bannerError).not.toContain("pg_catalog");
  });

  it("V12: form schema validates config limits and keeps stored-but-removed select options valid until edited", () => {
    const t = i18n.t.bind(i18n);
    const loadedWithRemovedOption: DataRecord = {
      id: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-03-15T10:00:00.000Z",
      updatedAt: "2026-03-15T10:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u1",
      name: "Legacy Item",
      active: true,
      status: "legacy_removed_opt",
    };

    const initialValues = recordToFormValues(ALL_TYPES_MODEL, loadedWithRemovedOption);
    const schema = buildFormSchema(ALL_TYPES_MODEL, { initialValues, t });

    // Unchanged removed option stays valid
    expect(schema.safeParse(initialValues).success).toBe(true);

    // Editing to another invalid/removed option is rejected
    expect(schema.safeParse({ ...initialValues, status: "another_bad_opt" }).success).toBe(false);

    // Editing to a current option is accepted
    expect(schema.safeParse({ ...initialValues, status: "published" }).success).toBe(true);
  });

  it("V13: dirty tracking reports only changed fields and clears dirtiness when reverted", () => {
    const initial = recordToFormValues(ALL_TYPES_MODEL, {
      id: "11111111-1111-4111-8111-111111111111",
      createdAt: "2026-03-15T10:00:00.000Z",
      updatedAt: "2026-03-15T10:00:00.000Z",
      createdBy: "u1",
      updatedBy: "u1",
      name: "Original",
      qty: 5,
      active: false,
    });

    const edited = { ...initial, name: "Changed", qty: "8" };
    expect(formValuesToPatchPayload(ALL_TYPES_MODEL, edited, initial).dirtyFields).toEqual([
      "name",
      "qty",
    ]);

    // Reverting qty back to "5" leaves only "name" dirty
    const partialRevert = { ...edited, qty: "5" };
    expect(formValuesToPatchPayload(ALL_TYPES_MODEL, partialRevert, initial).dirtyFields).toEqual([
      "name",
    ]);

    // Reverting name back to "Original" makes form completely pristine
    const fullRevert = { ...partialRevert, name: "Original" };
    expect(formValuesToPatchPayload(ALL_TYPES_MODEL, fullRevert, initial)).toEqual({
      dirtyFields: [],
      payload: {},
    });
  });
});
