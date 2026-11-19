import type { FieldType, FilterOperator } from "@erp/shared";
import type { RuntimeField } from "./runtime.js";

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

const COMMON_OPS: readonly FilterOperator[] = ["eq", "ne", "in", "nin", "isnull"];
const ORDERED_OPS: readonly FilterOperator[] = [...COMMON_OPS, "gt", "gte", "lt", "lte"];
const TEXT_OPS: readonly FilterOperator[] = [...COMMON_OPS, "contains", "startswith", "endswith"];

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function getDecimalScaleAndPrecision(field: RuntimeField): { precision: number; scale: number } {
  const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
  const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
  return { precision, scale };
}

function getSelectOptionValues(field: RuntimeField): Set<string> {
  const rawOptions = field.config.options;
  const values = new Set<string>();
  if (!Array.isArray(rawOptions)) {
    return values;
  }
  for (const item of rawOptions) {
    if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      typeof (item as { value: unknown }).value === "string"
    ) {
      values.add((item as { value: string }).value);
    }
  }
  return values;
}

function normalizeDecimalString(value: unknown): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return null;
    }
    const str = String(value);
    return DECIMAL_PATTERN.test(str) ? str : null;
  }
  if (typeof value === "string") {
    return DECIMAL_PATTERN.test(value) ? value : null;
  }
  return null;
}

export const FIELD_RUNTIME_REGISTRY: Record<FieldType, FieldRuntime> = {
  text: {
    type: "text",
    allowedFilterOps: TEXT_OPS,
    validateInput(value) {
      if (typeof value !== "string") {
        return { code: "INVALID_TYPE", message: "Expected a string" };
      }
      return null;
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
    allowedFilterOps: ORDERED_OPS,
    validateInput(value) {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        return { code: "INVALID_TYPE", message: "Expected an integer" };
      }
      if (!Number.isSafeInteger(value)) {
        return {
          code: "OUT_OF_RANGE",
          message: "Integer must be within JavaScript safe integer range",
        };
      }
      return null;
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
    allowedFilterOps: ORDERED_OPS,
    validateInput(value, field) {
      const normalized = normalizeDecimalString(value);
      if (normalized === null) {
        return { code: "INVALID_TYPE", message: "Expected a decimal string or finite number" };
      }
      const unsigned = normalized.replace(/^[+-]/, "");
      const [rawInt = "", rawFrac = ""] = unsigned.split(".");
      const { precision, scale } = getDecimalScaleAndPrecision(field);
      if (rawFrac.length > scale) {
        return {
          code: "SCALE_EXCEEDED",
          message: `Decimal allows at most ${scale} fractional digit(s)`,
        };
      }
      const intDigits = rawInt.replace(/^0+/, "").length;
      const maxIntDigits = precision - scale;
      if (intDigits > maxIntDigits) {
        return {
          code: "PRECISION_EXCEEDED",
          message: `Decimal allows at most ${maxIntDigits} integer digit(s)`,
        };
      }
      return null;
    },
    toDb(value) {
      return normalizeDecimalString(value);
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
    allowedFilterOps: COMMON_OPS,
    validateInput(value) {
      if (typeof value !== "boolean") {
        return { code: "INVALID_TYPE", message: "Expected a boolean" };
      }
      return null;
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
    allowedFilterOps: ORDERED_OPS,
    validateInput(value) {
      if (typeof value !== "string") {
        return { code: "INVALID_TYPE", message: "Expected a YYYY-MM-DD date string" };
      }
      const match = DATE_PATTERN.exec(value);
      if (!match) {
        return { code: "INVALID_FORMAT", message: "Expected date in YYYY-MM-DD format" };
      }
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (!isRealCalendarDate(year, month, day)) {
        return { code: "INVALID_DATE", message: `Invalid calendar date "${value}"` };
      }
      return null;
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
    allowedFilterOps: ORDERED_OPS,
    validateInput(value) {
      if (typeof value !== "string") {
        return {
          code: "INVALID_TYPE",
          message: "Expected an ISO 8601 datetime string with Z or offset",
        };
      }
      const match = DATETIME_PATTERN.exec(value);
      if (!match) {
        return {
          code: "INVALID_FORMAT",
          message: "Expected ISO 8601 datetime with Z or explicit UTC offset",
        };
      }
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      const hour = Number(match[4]);
      const minute = Number(match[5]);
      const second = Number(match[6]);
      if (
        !isRealCalendarDate(year, month, day) ||
        hour > 23 ||
        minute > 59 ||
        second > 59 ||
        Number.isNaN(Date.parse(value))
      ) {
        return { code: "INVALID_DATETIME", message: `Invalid datetime "${value}"` };
      }
      return null;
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
    allowedFilterOps: COMMON_OPS,
    validateInput(value, field) {
      if (typeof value !== "string") {
        return { code: "INVALID_TYPE", message: "Expected a string option value" };
      }
      const allowed = getSelectOptionValues(field);
      if (!allowed.has(value)) {
        return {
          code: "INVALID_OPTION",
          message: `Value "${value}" is not one of the allowed options`,
        };
      }
      return null;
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
    allowedFilterOps: COMMON_OPS,
    validateInput(value) {
      if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
        return { code: "INVALID_TYPE", message: "Expected a valid UUID string" };
      }
      return null;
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
};
