import { z } from "zod";
import { Decimal } from "./decimal.js";

const LEDGER_API_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const LedgerApiNameSchema = z
  .string()
  .regex(
    LEDGER_API_NAME_PATTERN,
    "Must start with a lowercase letter, contain only [a-z0-9_], and be 1-40 characters",
  );

export const ISO_DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const IsoDateOnlySchema = z
  .string()
  .regex(ISO_DATE_ONLY_PATTERN, "Date must be in YYYY-MM-DD format");

export const LEDGER_MODES = ["always", "when_posted"] as const;
export const LedgerModeSchema = z.enum(LEDGER_MODES);
export type LedgerMode = z.infer<typeof LedgerModeSchema>;

export const LedgerSwapPairSchema = z
  .object({
    fieldA: LedgerApiNameSchema,
    fieldB: LedgerApiNameSchema,
  })
  .strict();
export type LedgerSwapPair = z.infer<typeof LedgerSwapPairSchema>;

export const LedgerBalanceCheckSchema = z
  .object({
    o2mField: LedgerApiNameSchema,
    debitField: LedgerApiNameSchema,
    creditField: LedgerApiNameSchema,
  })
  .strict();
export type LedgerBalanceCheck = z.infer<typeof LedgerBalanceCheckSchema>;

export const ModelLedgerConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    mode: LedgerModeSchema.default("when_posted"),
    stateField: LedgerApiNameSchema.optional(),
    postedStates: z.array(z.string().min(1)).default(["posted"]),
    dateField: LedgerApiNameSchema.optional(),
    negateFields: z.array(LedgerApiNameSchema).default([]),
    lineO2mField: LedgerApiNameSchema.optional(),
    lineNegateFields: z.array(LedgerApiNameSchema).default([]),
    lineSwapPairs: z.array(LedgerSwapPairSchema).default([]),
    balanceCheck: LedgerBalanceCheckSchema.optional(),
  })
  .strict();
export type ModelLedgerConfig = z.infer<typeof ModelLedgerConfigSchema>;

export const ReverseRecordInputSchema = z
  .object({
    reversalDate: IsoDateOnlySchema.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();
export type ReverseRecordInput = z.infer<typeof ReverseRecordInputSchema>;

export const RecordReversalDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  companyId: z.string().uuid().nullable(),
  originalRecordId: z.string().uuid(),
  reversalRecordId: z.string().uuid(),
  reason: z.string(),
  reversalDate: z.string(),
  reversedBy: z.string().nullable(),
  createdAt: z.string(),
});
export type RecordReversalDto = z.infer<typeof RecordReversalDtoSchema>;

export const RecordReversalStatusResponseSchema = z.object({
  isImmutable: z.boolean(),
  reversedBy: RecordReversalDtoSchema.nullable(),
  reversalOf: RecordReversalDtoSchema.nullable(),
});
export type RecordReversalStatusResponse = z.infer<typeof RecordReversalStatusResponseSchema>;

export interface DoubleEntryBalanceResult {
  balanced: boolean;
  totalDebit: string;
  totalCredit: string;
  difference: string;
}

/**
 * Negates a numeric/decimal value using exact BigInt-backed Decimal math.
 * Returns null for null, undefined, or blank strings.
 */
export function negateDecimalValue(
  val: string | number | null | undefined,
): string | number | null {
  if (val === null || val === undefined) {
    return null;
  }
  if (typeof val === "string" && val.trim() === "") {
    return null;
  }
  return new Decimal(val).neg().toString();
}

function toExactDecimal(raw: unknown): Decimal {
  if (raw === null || raw === undefined) {
    return new Decimal(0);
  }
  if (raw instanceof Decimal) {
    return raw;
  }
  if (typeof raw === "bigint") {
    return new Decimal(raw);
  }
  if (typeof raw === "number") {
    return new Decimal(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return new Decimal(0);
    }
    return new Decimal(trimmed);
  }
  throw new Error(`Invalid decimal value for double-entry balance check: ${typeof raw}`);
}

/**
 * Checks whether sum(debitField) === sum(creditField) across lines using exact Decimal math.
 */
export function checkDoubleEntryBalance(
  lines: ReadonlyArray<Record<string, unknown>>,
  debitField: string,
  creditField: string,
): DoubleEntryBalanceResult {
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);

  for (const line of lines) {
    totalDebit = totalDebit.add(toExactDecimal(line[debitField]));
    totalCredit = totalCredit.add(toExactDecimal(line[creditField]));
  }

  const difference = totalDebit.sub(totalCredit);
  return {
    balanced: difference.isZero(),
    totalDebit: totalDebit.toString(),
    totalCredit: totalCredit.toString(),
    difference: difference.toString(),
  };
}

/**
 * Returns true if the given record is immutable according to the model's ledgerConfig.
 */
export function isRecordImmutableByLedgerConfig(
  config: ModelLedgerConfig | null | undefined,
  record: Record<string, unknown>,
): boolean {
  if (!config || !config.enabled) {
    return false;
  }
  if (config.mode === "always") {
    return true;
  }
  if (!config.stateField) {
    return false;
  }
  const stateValue = record[config.stateField];
  if (typeof stateValue !== "string") {
    return false;
  }
  return config.postedStates.includes(stateValue);
}
