import { randomUUID } from "node:crypto";
import {
  ConvertCurrencyInputSchema,
  type ConvertCurrencyResult,
  convertAmountWithRates,
  CreateCurrencyInputSchema,
  CurrencyCodeSchema,
  type CurrencyDto,
  type CurrencySymbolPosition,
  ExchangeRateDateSchema,
  type ExchangeRateDto,
  formatCurrencyAmount,
  type LatestExchangeRateDto,
  type RuntimeCurrenciesResponse,
  UpdateCurrencyInputSchema,
  UpsertExchangeRateInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { CurrencyError } from "./errors.js";

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function formatDateOnly(value: string | Date): string {
  if (typeof value === "string") {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
}

function todayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function toCurrencyDto(row: {
  code: string;
  name: string;
  symbol: string;
  symbol_position: CurrencySymbolPosition;
  decimal_places: number;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}): CurrencyDto {
  return {
    code: row.code,
    name: row.name,
    symbol: row.symbol,
    symbolPosition: row.symbol_position,
    decimalPlaces: Number(row.decimal_places),
    isActive: row.is_active,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function toExchangeRateDto(row: {
  id: string;
  company_id: string;
  currency_code: string;
  effective_date: string | Date;
  rate: string;
  created_by: string | null;
  created_at: Date;
}): ExchangeRateDto {
  return {
    id: row.id,
    companyId: row.company_id,
    currencyCode: row.currency_code,
    effectiveDate: formatDateOnly(row.effective_date),
    rate: String(row.rate),
    createdBy: row.created_by,
    createdAt: row.created_at.toISOString(),
  };
}

export class CurrencyService {
  constructor(private readonly db: DbClient) {}

  async listCurrencies(onlyActive = false): Promise<CurrencyDto[]> {
    let query = this.db
      .selectFrom("_sys_currencies")
      .select([
        "code",
        "name",
        "symbol",
        "symbol_position",
        "decimal_places",
        "is_active",
        "created_at",
        "updated_at",
      ]);

    if (onlyActive) {
      query = query.where("is_active", "=", true);
    }

    const rows = await query.orderBy("code", "asc").execute();
    return rows.map(toCurrencyDto);
  }

  async createCurrency(rawInput: unknown): Promise<CurrencyDto> {
    const input = CreateCurrencyInputSchema.parse(rawInput);

    try {
      const created = await this.db
        .insertInto("_sys_currencies")
        .values({
          code: input.code,
          name: input.name,
          symbol: input.symbol,
          symbol_position: input.symbolPosition,
          decimal_places: input.decimalPlaces,
          is_active: input.isActive,
        })
        .returning([
          "code",
          "name",
          "symbol",
          "symbol_position",
          "decimal_places",
          "is_active",
          "created_at",
          "updated_at",
        ])
        .executeTakeFirstOrThrow();

      return toCurrencyDto(created);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new CurrencyError(
          "CURRENCY_CODE_TAKEN",
          `Currency code "${input.code}" already exists`,
          409,
        );
      }
      throw err;
    }
  }

  async updateCurrency(rawCode: string, rawInput: unknown): Promise<CurrencyDto> {
    const code = CurrencyCodeSchema.parse(rawCode);
    const input = UpdateCurrencyInputSchema.parse(rawInput);

    return this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("_sys_currencies")
        .select(["code", "is_active"])
        .where("code", "=", code)
        .forUpdate()
        .executeTakeFirst();

      if (!existing) {
        throw new CurrencyError("CURRENCY_NOT_FOUND", `Currency "${code}" not found`, 404);
      }

      if (input.isActive === false && existing.is_active) {
        const companyUsingBase = await trx
          .selectFrom("_sys_companies")
          .select(["id", "code"])
          .where("base_currency_code", "=", code)
          .executeTakeFirst();

        if (companyUsingBase) {
          throw new CurrencyError(
            "CURRENCY_IN_USE",
            `Cannot deactivate currency "${code}" because it is the base currency of company "${companyUsingBase.code}"`,
            409,
          );
        }
      }

      const updated = await trx
        .updateTable("_sys_currencies")
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.symbol !== undefined ? { symbol: input.symbol } : {}),
          ...(input.symbolPosition !== undefined ? { symbol_position: input.symbolPosition } : {}),
          ...(input.decimalPlaces !== undefined ? { decimal_places: input.decimalPlaces } : {}),
          ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
          updated_at: sql<Date>`now()`,
        })
        .where("code", "=", code)
        .returning([
          "code",
          "name",
          "symbol",
          "symbol_position",
          "decimal_places",
          "is_active",
          "created_at",
          "updated_at",
        ])
        .executeTakeFirstOrThrow();

      return toCurrencyDto(updated);
    });
  }

  async listExchangeRates(companyId: string, rawCurrencyCode?: string): Promise<ExchangeRateDto[]> {
    let query = this.db
      .selectFrom("_sys_exchange_rates")
      .select([
        "id",
        "company_id",
        "currency_code",
        "effective_date",
        "rate",
        "created_by",
        "created_at",
      ])
      .where("company_id", "=", companyId);

    if (rawCurrencyCode !== undefined && rawCurrencyCode.trim().length > 0) {
      const code = CurrencyCodeSchema.parse(rawCurrencyCode);
      query = query.where("currency_code", "=", code);
    }

    const rows = await query
      .orderBy("currency_code", "asc")
      .orderBy("effective_date", "desc")
      .orderBy("created_at", "desc")
      .execute();

    return rows.map(toExchangeRateDto);
  }

  async upsertExchangeRate(
    companyId: string,
    rawInput: unknown,
    actorId: string | null,
  ): Promise<ExchangeRateDto> {
    const input = UpsertExchangeRateInputSchema.parse(rawInput);

    const currency = await this.db
      .selectFrom("_sys_currencies")
      .select(["code", "is_active"])
      .where("code", "=", input.currencyCode)
      .executeTakeFirst();

    if (!currency) {
      throw new CurrencyError(
        "CURRENCY_NOT_FOUND",
        `Currency "${input.currencyCode}" not found`,
        404,
      );
    }

    const id = randomUUID();
    const row = await this.db
      .insertInto("_sys_exchange_rates")
      .values({
        id,
        company_id: companyId,
        currency_code: input.currencyCode,
        effective_date: input.effectiveDate,
        rate: input.rate,
        created_by: actorId,
      })
      .onConflict((oc) =>
        oc.columns(["company_id", "currency_code", "effective_date"]).doUpdateSet({
          rate: input.rate,
          created_by: actorId,
        }),
      )
      .returning([
        "id",
        "company_id",
        "currency_code",
        "effective_date",
        "rate",
        "created_by",
        "created_at",
      ])
      .executeTakeFirstOrThrow();

    return toExchangeRateDto(row);
  }

  async deleteExchangeRate(companyId: string, rateId: string): Promise<void> {
    const deleted = await this.db
      .deleteFrom("_sys_exchange_rates")
      .where("id", "=", rateId)
      .where("company_id", "=", companyId)
      .returning("id")
      .executeTakeFirst();

    if (!deleted) {
      throw new CurrencyError("EXCHANGE_RATE_NOT_FOUND", "Exchange rate not found", 404);
    }
  }

  async getCompanyBaseCurrency(companyId: string): Promise<string> {
    const company = await this.db
      .selectFrom("_sys_companies")
      .select("base_currency_code")
      .where("id", "=", companyId)
      .executeTakeFirst();

    if (!company) {
      throw new CurrencyError("COMPANY_NOT_FOUND", "Company not found", 404);
    }

    return company.base_currency_code;
  }

  async resolveRateToBase(
    companyId: string,
    rawCurrencyCode: string,
    rawAsOfDate?: string,
  ): Promise<string> {
    const currencyCode = CurrencyCodeSchema.parse(rawCurrencyCode);
    const asOfDate = rawAsOfDate ? ExchangeRateDateSchema.parse(rawAsOfDate) : todayUtcDate();
    const baseCurrencyCode = await this.getCompanyBaseCurrency(companyId);

    if (currencyCode === baseCurrencyCode) {
      return "1.00000000";
    }

    const currency = await this.db
      .selectFrom("_sys_currencies")
      .select("code")
      .where("code", "=", currencyCode)
      .executeTakeFirst();

    if (!currency) {
      throw new CurrencyError("CURRENCY_NOT_FOUND", `Currency "${currencyCode}" not found`, 404);
    }

    const row = await this.db
      .selectFrom("_sys_exchange_rates")
      .select("rate")
      .where("company_id", "=", companyId)
      .where("currency_code", "=", currencyCode)
      .where("effective_date", "<=", asOfDate)
      .orderBy("effective_date", "desc")
      .orderBy("created_at", "desc")
      .limit(1)
      .executeTakeFirst();

    if (!row) {
      throw new CurrencyError(
        "EXCHANGE_RATE_NOT_FOUND",
        `No exchange rate found for "${currencyCode}" on or before ${asOfDate}`,
        404,
      );
    }

    return String(row.rate);
  }

  async getRuntimeCurrencies(companyId: string): Promise<RuntimeCurrenciesResponse> {
    const baseCurrencyCode = await this.getCompanyBaseCurrency(companyId);
    const currencies = await this.listCurrencies(true);
    const today = todayUtcDate();

    const latestRows = await sql<{
      currency_code: string;
      effective_date: string | Date;
      rate: string;
    }>`
      SELECT DISTINCT ON (currency_code) currency_code, effective_date, rate
      FROM _sys_exchange_rates
      WHERE company_id = ${companyId}::uuid
        AND effective_date <= ${today}::date
      ORDER BY currency_code ASC, effective_date DESC, created_at DESC
    `.execute(this.db);

    const latestRates: LatestExchangeRateDto[] = latestRows.rows.map((r) => ({
      currencyCode: r.currency_code,
      effectiveDate: formatDateOnly(r.effective_date),
      rate: String(r.rate),
    }));

    return {
      baseCurrencyCode,
      currencies,
      latestRates,
    };
  }

  async convert(companyId: string, rawInput: unknown): Promise<ConvertCurrencyResult> {
    const input = ConvertCurrencyInputSchema.parse(rawInput);
    const baseCurrencyCode = await this.getCompanyBaseCurrency(companyId);
    const fromCode = input.from;
    const toCode = input.to ?? baseCurrencyCode;
    const date = input.date ?? todayUtcDate();

    const currencyRows = await this.db
      .selectFrom("_sys_currencies")
      .select(["code", "symbol", "symbol_position", "decimal_places"])
      .where("code", "in", fromCode === toCode ? [fromCode] : [fromCode, toCode])
      .execute();

    const fromCurrency = currencyRows.find((c) => c.code === fromCode);
    if (!fromCurrency) {
      throw new CurrencyError("CURRENCY_NOT_FOUND", `Currency "${fromCode}" not found`, 404);
    }

    const toCurrency = currencyRows.find((c) => c.code === toCode);
    if (!toCurrency) {
      throw new CurrencyError("CURRENCY_NOT_FOUND", `Currency "${toCode}" not found`, 404);
    }

    const rateFromToBase =
      fromCode === baseCurrencyCode
        ? "1.00000000"
        : await this.resolveRateToBase(companyId, fromCode, date);
    const rateToToBase =
      toCode === baseCurrencyCode
        ? "1.00000000"
        : await this.resolveRateToBase(companyId, toCode, date);

    const convertedAmount = convertAmountWithRates(
      input.amount,
      rateFromToBase,
      rateToToBase,
      Number(toCurrency.decimal_places),
    );

    const formatted = formatCurrencyAmount(convertedAmount, {
      code: toCurrency.code,
      symbol: toCurrency.symbol,
      symbolPosition: toCurrency.symbol_position,
      decimalPlaces: Number(toCurrency.decimal_places),
    });

    return {
      amount: input.amount,
      from: fromCode,
      to: toCode,
      date,
      rateFromToBase,
      rateToToBase,
      convertedAmount,
      formatted,
    };
  }
}
