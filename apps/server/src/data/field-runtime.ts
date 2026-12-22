import {
  extractSelectOptions,
  type FieldType,
  FILTER_OPERATORS_BY_FIELD_TYPE,
  type FilterOperator,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
  validateUuid,
  type ValidatorResult,
} from "@erp/shared";
import type { RuntimeField } from "./runtime.js";

export const SERVER_VALIDATORS = {
  validateTextValue,
  validateSafeInteger,
  validateDecimalString,
  validateBooleanValue,
  validateCalendarDate,
  validateIsoDatetime,
  validateSelectOption,
  validateUuid,
} as const;

export interface FieldValidationFailure {
  code: string;
  message: string;
}

export interface FieldRuntime {
  type: FieldType;
  allowedFilterOps: readonly FilterOperator[];
  validateInput: (value: unknown, field: RuntimeField) => FieldValidationFailure | null;
  toDb: (value: unknown, field: RuntimeField) => unknown;
  selectExpr: (physicalColumn: string) => string;
  fromDb: (raw: unknown, field: RuntimeField) => unknown;
}

function toFailure<T>(res: ValidatorResult<T>): FieldValidationFailure | null {
  return res.ok ? null : { code: res.code, message: res.message };
}

function getDecimalScaleAndPrecision(field: RuntimeField): { precision: number; scale: number } {
  const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
  const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
  return { precision, scale };
}

function getSelectOptionValues(field: RuntimeField): Set<string> {
  return new Set(extractSelectOptions(field.config).map((o) => o.value));
}

export const FIELD_RUNTIME_REGISTRY: Record<FieldType, FieldRuntime> = {
  text: {
    type: "text",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.text,
    validateInput(value) {
      return toFailure(validateTextValue(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  number: {
    type: "number",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.number,
    validateInput(value) {
      return toFailure(validateSafeInteger(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"::text as "${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : Number(raw);
    },
  },

  decimal: {
    type: "decimal",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.decimal,
    validateInput(value, field) {
      const { precision, scale } = getDecimalScaleAndPrecision(field);
      return toFailure(validateDecimalString(value, { precision, scale, allowNumber: true }));
    },
    toDb(value, field) {
      const { precision, scale } = getDecimalScaleAndPrecision(field);
      const res = validateDecimalString(value, { precision, scale, allowNumber: true });
      return res.ok ? res.value : null;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  boolean: {
    type: "boolean",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.boolean,
    validateInput(value) {
      return toFailure(validateBooleanValue(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : Boolean(raw);
    },
  },

  date: {
    type: "date",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.date,
    validateInput(value) {
      return toFailure(validateCalendarDate(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"::text as "${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  datetime: {
    type: "datetime",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.datetime,
    validateInput(value) {
      return toFailure(validateIsoDatetime(value));
    },
    toDb(value) {
      return new Date(String(value));
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      if (raw === null || raw === undefined) {
        return null;
      }
      return raw instanceof Date ? raw.toISOString() : new Date(String(raw)).toISOString();
    },
  },

  select: {
    type: "select",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.select,
    validateInput(value, field) {
      return toFailure(validateSelectOption(value, getSelectOptionValues(field)));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  image: {
    type: "image",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.image,
    validateInput(value) {
      return toFailure(validateUuid(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  file: {
    type: "file",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.file,
    validateInput(value) {
      return toFailure(validateUuid(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  many_to_one: {
    type: "many_to_one",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.many_to_one,
    validateInput(value) {
      return toFailure(validateUuid(value));
    },
    toDb(value) {
      return value;
    },
    selectExpr(col) {
      return `"${col}"`;
    },
    fromDb(raw) {
      return raw === null || raw === undefined ? null : String(raw);
    },
  },

  one_to_many: {
    type: "one_to_many",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.one_to_many,
    validateInput() {
      return null;
    },
    toDb() {
      return null;
    },
    selectExpr() {
      return "";
    },
    fromDb() {
      return null;
    },
  },

  many_to_many: {
    type: "many_to_many",
    allowedFilterOps: FILTER_OPERATORS_BY_FIELD_TYPE.many_to_many,
    validateInput() {
      return null;
    },
    toDb() {
      return null;
    },
    selectExpr() {
      return "";
    },
    fromDb() {
      return null;
    },
  },
};
