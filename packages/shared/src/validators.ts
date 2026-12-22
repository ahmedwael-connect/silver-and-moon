export type ValidatorResult<T> =
  { ok: true; value: T } | { ok: false; code: string; message: string };

export const INTEGER_STRING_PATTERN = /^-?\d+$/;
export const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
export const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
export const DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

export function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

import type { SelectOptionColor } from "./metadata.js";

const VALID_SELECT_COLORS = new Set<string>([
  "default",
  "success",
  "warning",
  "info",
  "destructive",
  "secondary",
]);

export function extractSelectOptions(
  config: Record<string, unknown>,
): Array<{ value: string; label: string; color?: SelectOptionColor }> {
  const rawOptions = config.options;
  const result: Array<{ value: string; label: string; color?: SelectOptionColor }> = [];
  if (!Array.isArray(rawOptions)) {
    return result;
  }
  for (const item of rawOptions) {
    if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      typeof (item as { value: unknown }).value === "string"
    ) {
      const value = (item as { value: string }).value;
      const label =
        "label" in item && typeof (item as { label: unknown }).label === "string"
          ? (item as { label: string }).label
          : value;
      const rawColor =
        "color" in item && typeof (item as { color: unknown }).color === "string"
          ? (item as { color: string }).color
          : undefined;
      const color =
        rawColor && VALID_SELECT_COLORS.has(rawColor) ? (rawColor as SelectOptionColor) : undefined;
      result.push(color ? { value, label, color } : { value, label });
    }
  }
  return result;
}

export function validateTextValue(value: unknown): ValidatorResult<string> {
  if (typeof value !== "string") {
    return { ok: false, code: "INVALID_TYPE", message: "Expected a string" };
  }
  return { ok: true, value };
}

export function validateSafeInteger(
  value: unknown,
  options?: { allowString?: boolean },
): ValidatorResult<number> {
  if (typeof value === "number") {
    if (!Number.isInteger(value)) {
      return { ok: false, code: "INVALID_TYPE", message: "Expected an integer" };
    }
    if (!Number.isSafeInteger(value)) {
      return {
        ok: false,
        code: "OUT_OF_RANGE",
        message: "Integer must be within JavaScript safe integer range",
      };
    }
    return { ok: true, value };
  }

  if (options?.allowString && typeof value === "string") {
    if (!INTEGER_STRING_PATTERN.test(value)) {
      return { ok: false, code: "INVALID_TYPE", message: "Expected an integer" };
    }
    const big = BigInt(value);
    if (big < MIN_SAFE_BIGINT || big > MAX_SAFE_BIGINT) {
      return {
        ok: false,
        code: "OUT_OF_RANGE",
        message: "Integer must be within JavaScript safe integer range",
      };
    }
    return { ok: true, value: Number(big) };
  }

  return { ok: false, code: "INVALID_TYPE", message: "Expected an integer" };
}

export function validateDecimalString(
  value: unknown,
  config?: { precision?: number; scale?: number; allowNumber?: boolean },
): ValidatorResult<string> {
  let normalized: string | null = null;
  if (typeof value === "string") {
    normalized = DECIMAL_PATTERN.test(value) ? value : null;
  } else if (config?.allowNumber && typeof value === "number" && Number.isFinite(value)) {
    const str = String(value);
    normalized = DECIMAL_PATTERN.test(str) ? str : null;
  }

  if (normalized === null) {
    return {
      ok: false,
      code: "INVALID_TYPE",
      message: "Expected a decimal string or finite number",
    };
  }

  const precision = typeof config?.precision === "number" ? config.precision : 18;
  const scale = typeof config?.scale === "number" ? config.scale : 4;

  const unsigned = normalized.replace(/^[+-]/, "");
  const [rawInt = "", rawFrac = ""] = unsigned.split(".");
  if (rawFrac.length > scale) {
    return {
      ok: false,
      code: "SCALE_EXCEEDED",
      message: `Decimal allows at most ${scale} fractional digit(s)`,
    };
  }
  const intDigits = rawInt.replace(/^0+/, "").length;
  const maxIntDigits = precision - scale;
  if (intDigits > maxIntDigits) {
    return {
      ok: false,
      code: "PRECISION_EXCEEDED",
      message: `Decimal allows at most ${maxIntDigits} integer digit(s)`,
    };
  }

  return { ok: true, value: normalized };
}

export function validateBooleanValue(value: unknown): ValidatorResult<boolean> {
  if (typeof value !== "boolean") {
    return { ok: false, code: "INVALID_TYPE", message: "Expected a boolean" };
  }
  return { ok: true, value };
}

export function validateCalendarDate(value: unknown): ValidatorResult<string> {
  if (typeof value !== "string") {
    return { ok: false, code: "INVALID_TYPE", message: "Expected a YYYY-MM-DD date string" };
  }
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    return { ok: false, code: "INVALID_FORMAT", message: "Expected date in YYYY-MM-DD format" };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!isRealCalendarDate(year, month, day)) {
    return { ok: false, code: "INVALID_DATE", message: `Invalid calendar date "${value}"` };
  }
  return { ok: true, value };
}

export function validateIsoDatetime(value: unknown): ValidatorResult<string> {
  if (typeof value !== "string") {
    return {
      ok: false,
      code: "INVALID_TYPE",
      message: "Expected an ISO 8601 datetime string with Z or offset",
    };
  }
  const match = DATETIME_PATTERN.exec(value);
  if (!match) {
    return {
      ok: false,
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
    return { ok: false, code: "INVALID_DATETIME", message: `Invalid datetime "${value}"` };
  }
  return { ok: true, value };
}

export function validateSelectOption(
  value: unknown,
  allowedValues: ReadonlySet<string>,
): ValidatorResult<string> {
  if (typeof value !== "string") {
    return { ok: false, code: "INVALID_TYPE", message: "Expected a string option value" };
  }
  if (!allowedValues.has(value)) {
    return {
      ok: false,
      code: "INVALID_OPTION",
      message: `Value "${value}" is not one of the allowed options`,
    };
  }
  return { ok: true, value };
}

export function validateUuid(value: unknown): ValidatorResult<string> {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    return { ok: false, code: "INVALID_TYPE", message: "Expected a valid UUID string" };
  }
  return { ok: true, value };
}
