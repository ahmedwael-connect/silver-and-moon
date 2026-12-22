import type { FieldType, PreflightResult, SelectOption, StepClass } from "@erp/shared";
import { type RawBuilder, sql } from "kysely";
import { MetadataError } from "../errors.js";
import type { DbExecutor } from "../repository.js";
import {
  checkDatetimeToDateTruncation,
  checkDecimalToBigint,
  checkValidBigintText,
  checkValidBooleanText,
  checkValidIsoDateText,
  checkValidIsoDatetimeText,
  checkValidNumeric,
  checkValuesInAllowedSet,
  type TableRef,
} from "./preflight.js";

export interface ConversionContext {
  fromConfig: Record<string, unknown>;
  toConfig: Record<string, unknown>;
}

export interface ConversionEntry {
  classify: (ctx: ConversionContext) => StepClass;
  castExpression: (oldColIdent: RawBuilder<unknown>, ctx: ConversionContext) => RawBuilder<unknown>;
  runPreflight?: (
    db: DbExecutor,
    ref: TableRef,
    oldColName: string,
    ctx: ConversionContext,
  ) => Promise<PreflightResult>;
}

type ConversionKey = `${FieldType}->${FieldType}`;

function decimalParams(config: Record<string, unknown>): { precision: number; scale: number } {
  return {
    precision: Number(config.precision),
    scale: Number(config.scale),
  };
}

function selectValues(config: Record<string, unknown>): string[] {
  const opts = config.options;
  return Array.isArray(opts) ? (opts as SelectOption[]).map((o) => o.value) : [];
}

function isDecimalStrictlyWidening(
  from: { precision: number; scale: number },
  to: { precision: number; scale: number },
): boolean {
  const fromIntDigits = from.precision - from.scale;
  const toIntDigits = to.precision - to.scale;
  return to.precision >= from.precision && to.scale >= from.scale && toIntDigits >= fromIntDigits;
}

const CONVERSION_REGISTRY: Partial<Record<ConversionKey, ConversionEntry>> = {
  "text->number": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`trim(${col})::bigint`,
    runPreflight: (db, ref, col) => checkValidBigintText(db, ref, col),
  },

  "text->decimal": {
    classify: () => "needs_confirmation",
    castExpression: (col, ctx) => {
      const { precision, scale } = decimalParams(ctx.toConfig);
      return sql`trim(${col})::numeric(${sql.raw(String(precision))}, ${sql.raw(String(scale))})`;
    },
    runPreflight: (db, ref, col, ctx) => {
      const { precision, scale } = decimalParams(ctx.toConfig);
      return checkValidNumeric(db, ref, col, "text", precision, scale);
    },
  },

  "text->boolean": {
    classify: () => "needs_confirmation",
    castExpression: (col) =>
      sql`CASE WHEN lower(trim(${col})) IN ('true', 't', '1', 'yes') THEN true WHEN lower(trim(${col})) IN ('false', 'f', '0', 'no') THEN false END`,
    runPreflight: (db, ref, col) => checkValidBooleanText(db, ref, col),
  },

  "text->date": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`trim(${col})::date`,
    runPreflight: (db, ref, col) => checkValidIsoDateText(db, ref, col),
  },

  "text->datetime": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`trim(${col})::timestamptz`,
    runPreflight: (db, ref, col) => checkValidIsoDatetimeText(db, ref, col),
  },

  "text->select": {
    classify: () => "needs_confirmation",
    castExpression: (col) => col,
    runPreflight: (db, ref, col, ctx) =>
      checkValuesInAllowedSet(db, ref, col, selectValues(ctx.toConfig)),
  },

  "number->text": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`${col}::text`,
  },

  "number->decimal": {
    classify: () => "needs_confirmation",
    castExpression: (col, ctx) => {
      const { precision, scale } = decimalParams(ctx.toConfig);
      return sql`${col}::numeric(${sql.raw(String(precision))}, ${sql.raw(String(scale))})`;
    },
    runPreflight: (db, ref, col, ctx) => {
      const { precision, scale } = decimalParams(ctx.toConfig);
      return checkValidNumeric(db, ref, col, "number", precision, scale);
    },
  },

  "decimal->text": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`${col}::text`,
  },

  "decimal->number": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`round(${col})::bigint`,
    runPreflight: (db, ref, col) => checkDecimalToBigint(db, ref, col),
  },

  "decimal->decimal": {
    classify: (ctx) => {
      const from = decimalParams(ctx.fromConfig);
      const to = decimalParams(ctx.toConfig);
      return isDecimalStrictlyWidening(from, to) ? "safe" : "needs_confirmation";
    },
    castExpression: (col, ctx) => {
      const { precision, scale } = decimalParams(ctx.toConfig);
      return sql`${col}::numeric(${sql.raw(String(precision))}, ${sql.raw(String(scale))})`;
    },
    runPreflight: async (db, ref, col, ctx) => {
      const from = decimalParams(ctx.fromConfig);
      const to = decimalParams(ctx.toConfig);
      if (isDecimalStrictlyWidening(from, to)) {
        return {
          check: "decimal_widening",
          passed: true,
          affectedRows: 0,
          sampleRecordIds: [],
        };
      }
      return checkValidNumeric(db, ref, col, "decimal", to.precision, to.scale);
    },
  },

  "boolean->text": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`${col}::text`,
  },

  "date->text": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`${col}::text`,
  },

  "select->text": {
    classify: () => "needs_confirmation",
    castExpression: (col) => col,
  },

  "date->datetime": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`${col}::timestamptz`,
  },

  "datetime->date": {
    classify: () => "needs_confirmation",
    castExpression: (col) => sql`(${col} AT TIME ZONE 'UTC')::date`,
    runPreflight: (db, ref, col) => checkDatetimeToDateTruncation(db, ref, col),
  },
};

export function getConversionOrThrow(fromType: FieldType, toType: FieldType): ConversionEntry {
  const key: ConversionKey = `${fromType}->${toType}`;
  const entry = CONVERSION_REGISTRY[key];
  if (!entry) {
    throw new MetadataError(
      "UNSUPPORTED_CONVERSION",
      `Unsupported field type conversion from "${fromType}" to "${toType}"; drop and re-add instead`,
    );
  }
  return entry;
}

export function findConversion(fromType: FieldType, toType: FieldType): ConversionEntry | null {
  const key: ConversionKey = `${fromType}->${toType}`;
  return CONVERSION_REGISTRY[key] ?? null;
}

export function getRegisteredConversionPairs(): Record<FieldType, FieldType[]> {
  const out: Record<FieldType, FieldType[]> = {
    text: [],
    number: [],
    decimal: [],
    boolean: [],
    date: [],
    datetime: [],
    select: [],
    image: [],
    file: [],
    many_to_one: [],
    one_to_many: [],
    many_to_many: [],
  };
  for (const key of Object.keys(CONVERSION_REGISTRY) as ConversionKey[]) {
    const [from, to] = key.split("->") as [FieldType, FieldType];
    out[from].push(to);
  }
  return out;
}
