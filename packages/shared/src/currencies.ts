import { z } from "zod";
import { Decimal } from "./decimal.js";

export const CURRENCY_SYMBOL_POSITIONS = ["before", "after"] as const;
export const CurrencySymbolPositionSchema = z.enum(CURRENCY_SYMBOL_POSITIONS);
export type CurrencySymbolPosition = z.infer<typeof CurrencySymbolPositionSchema>;

export const CURRENCY_CODE_PATTERN = /^[A-Z]{3}$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const POSITIVE_DECIMAL_PATTERN = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

export const CurrencyCodeSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(
    z.string().regex(CURRENCY_CODE_PATTERN, "Currency code must be a 3-letter ISO code (e.g. EGP)"),
  );
export type CurrencyCode = z.infer<typeof CurrencyCodeSchema>;

export const ExchangeRateDateSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_PATTERN, "Date must be in YYYY-MM-DD format")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date");

export const PositiveDecimalStringSchema = z
  .union([z.string(), z.number()])
  .transform((value) => {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return "";
      }
      return String(value);
    }
    return value.trim();
  })
  .pipe(
    z
      .string()
      .regex(POSITIVE_DECIMAL_PATTERN, "Must be a valid positive decimal number")
      .refine((s) => {
        try {
          return new Decimal(s).gt(0);
        } catch {
          return false;
        }
      }, "Value must be greater than 0"),
  );

export const DecimalStringSchema = z
  .union([z.string(), z.number()])
  .transform((value) => {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        return "";
      }
      return String(value);
    }
    return value.trim();
  })
  .pipe(
    z.string().refine((s) => {
      if (s.length === 0) return false;
      try {
        new Decimal(s);
        return true;
      } catch {
        return false;
      }
    }, "Must be a valid decimal number"),
  );

export const CurrencyDtoSchema = z.object({
  code: z.string(),
  name: z.string(),
  symbol: z.string(),
  symbolPosition: CurrencySymbolPositionSchema,
  decimalPlaces: z.number().int().min(0).max(6),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CurrencyDto = z.infer<typeof CurrencyDtoSchema>;

export const CreateCurrencyInputSchema = z
  .object({
    code: CurrencyCodeSchema,
    name: z.string().trim().min(1, "Currency name is required").max(80),
    symbol: z.string().trim().min(1, "Currency symbol is required").max(12),
    symbolPosition: CurrencySymbolPositionSchema.default("before"),
    decimalPlaces: z.number().int().min(0).max(6).default(2),
    isActive: z.boolean().default(true),
  })
  .strict();
export type CreateCurrencyInput = z.input<typeof CreateCurrencyInputSchema>;
export type ParsedCreateCurrencyInput = z.infer<typeof CreateCurrencyInputSchema>;

export const UpdateCurrencyInputSchema = z
  .object({
    name: z.string().trim().min(1, "Currency name is required").max(80).optional(),
    symbol: z.string().trim().min(1, "Currency symbol is required").max(12).optional(),
    symbolPosition: CurrencySymbolPositionSchema.optional(),
    decimalPlaces: z.number().int().min(0).max(6).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.name !== undefined ||
      v.symbol !== undefined ||
      v.symbolPosition !== undefined ||
      v.decimalPlaces !== undefined ||
      v.isActive !== undefined,
    { message: "At least one field must be provided to update a currency" },
  );
export type UpdateCurrencyInput = z.infer<typeof UpdateCurrencyInputSchema>;

export const ExchangeRateDtoSchema = z.object({
  id: z.string(),
  companyId: z.string(),
  currencyCode: z.string(),
  effectiveDate: z.string().regex(ISO_DATE_PATTERN),
  rate: z.string(),
  createdBy: z.string().nullable(),
  createdAt: z.string(),
});
export type ExchangeRateDto = z.infer<typeof ExchangeRateDtoSchema>;

export const UpsertExchangeRateInputSchema = z
  .object({
    currencyCode: CurrencyCodeSchema,
    effectiveDate: ExchangeRateDateSchema,
    rate: PositiveDecimalStringSchema,
  })
  .strict();
export type UpsertExchangeRateInput = z.input<typeof UpsertExchangeRateInputSchema>;
export type ParsedUpsertExchangeRateInput = z.infer<typeof UpsertExchangeRateInputSchema>;

export const ConvertCurrencyInputSchema = z
  .object({
    amount: DecimalStringSchema,
    from: CurrencyCodeSchema,
    to: CurrencyCodeSchema.optional(),
    date: ExchangeRateDateSchema.optional(),
  })
  .strict();
export type ConvertCurrencyInput = z.input<typeof ConvertCurrencyInputSchema>;
export type ParsedConvertCurrencyInput = z.infer<typeof ConvertCurrencyInputSchema>;

export const ConvertCurrencyResultSchema = z.object({
  amount: z.string(),
  from: z.string(),
  to: z.string(),
  date: z.string().regex(ISO_DATE_PATTERN),
  rateFromToBase: z.string(),
  rateToToBase: z.string(),
  convertedAmount: z.string(),
  formatted: z.string(),
});
export type ConvertCurrencyResult = z.infer<typeof ConvertCurrencyResultSchema>;

export const LatestExchangeRateDtoSchema = z.object({
  currencyCode: z.string(),
  effectiveDate: z.string().regex(ISO_DATE_PATTERN),
  rate: z.string(),
});
export type LatestExchangeRateDto = z.infer<typeof LatestExchangeRateDtoSchema>;

export const RuntimeCurrenciesResponseSchema = z.object({
  baseCurrencyCode: z.string(),
  currencies: z.array(CurrencyDtoSchema),
  latestRates: z.array(LatestExchangeRateDtoSchema),
});
export type RuntimeCurrenciesResponse = z.infer<typeof RuntimeCurrenciesResponseSchema>;

export interface CurrencyFormatDescriptor {
  code: string;
  symbol: string;
  symbolPosition: CurrencySymbolPosition;
  decimalPlaces: number;
}

function addThousandsSeparators(integerPart: string): string {
  return integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Formats a numeric/decimal amount using exact BigInt Decimal rounding (HALF_UP)
 * and the currency's symbol, symbol position, and decimal precision.
 */
export function formatCurrencyAmount(
  amount: string | number | null | undefined,
  currency: CurrencyFormatDescriptor,
): string {
  if (amount === null || amount === undefined) {
    return "";
  }
  if (typeof amount === "string" && amount.trim().length === 0) {
    return "";
  }

  let dec: Decimal;
  try {
    dec = new Decimal(amount);
  } catch {
    return "";
  }

  const decimals = Math.max(0, Math.min(6, Math.trunc(currency.decimalPlaces)));
  const fixed = dec.toFixed(decimals, "HALF_UP");
  const isNegative = fixed.startsWith("-");
  const unsigned = isNegative ? fixed.slice(1) : fixed;
  const dotIdx = unsigned.indexOf(".");
  const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : unsigned.slice(dotIdx);
  const grouped = `${isNegative ? "-" : ""}${addThousandsSeparators(intPart)}${fracPart}`;

  if (currency.symbolPosition === "before") {
    return `${currency.symbol}${grouped}`;
  }
  return `${grouped} ${currency.symbol}`;
}

/**
 * Converts an amount using exact BigInt scaled Decimal arithmetic:
 * `amount * fromRateToBase / toRateToBase`, rounded HALF_UP to `targetDecimalPlaces`.
 * Never uses IEEE-754 floating-point math.
 */
export function convertAmountWithRates(
  amount: string,
  fromRateToBase: string,
  toRateToBase: string,
  targetDecimalPlaces: number,
): string {
  if (
    !Number.isInteger(targetDecimalPlaces) ||
    targetDecimalPlaces < 0 ||
    targetDecimalPlaces > 6
  ) {
    throw new Error(`Invalid target decimal places: ${targetDecimalPlaces}`);
  }
  const amt = new Decimal(amount);
  const fromRate = new Decimal(fromRateToBase);
  const toRate = new Decimal(toRateToBase);
  if (fromRate.lte(0)) {
    throw new Error("Source exchange rate must be greater than 0");
  }
  if (toRate.lte(0)) {
    throw new Error("Target exchange rate must be greater than 0");
  }
  return amt
    .mul(fromRate)
    .div(toRate, targetDecimalPlaces, "HALF_UP")
    .toFixed(targetDecimalPlaces, "HALF_UP");
}
