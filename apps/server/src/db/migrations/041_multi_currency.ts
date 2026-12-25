import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

const SEED_CURRENCIES: ReadonlyArray<{
  code: string;
  name: string;
  symbol: string;
  symbol_position: "before" | "after";
  decimal_places: number;
}> = [
  {
    code: "EGP",
    name: "Egyptian Pound",
    symbol: "E£",
    symbol_position: "after",
    decimal_places: 2,
  },
  { code: "SAR", name: "Saudi Riyal", symbol: "﷼", symbol_position: "after", decimal_places: 2 },
  { code: "AED", name: "UAE Dirham", symbol: "د.إ", symbol_position: "after", decimal_places: 2 },
  { code: "USD", name: "US Dollar", symbol: "$", symbol_position: "before", decimal_places: 2 },
  { code: "EUR", name: "Euro", symbol: "€", symbol_position: "before", decimal_places: 2 },
  { code: "GBP", name: "British Pound", symbol: "£", symbol_position: "before", decimal_places: 2 },
  { code: "KWD", name: "Kuwaiti Dinar", symbol: "KD", symbol_position: "after", decimal_places: 3 },
  { code: "QAR", name: "Qatari Riyal", symbol: "QR", symbol_position: "after", decimal_places: 2 },
  {
    code: "BHD",
    name: "Bahraini Dinar",
    symbol: "BD",
    symbol_position: "after",
    decimal_places: 3,
  },
  { code: "OMR", name: "Omani Rial", symbol: "OMR", symbol_position: "after", decimal_places: 3 },
  {
    code: "JOD",
    name: "Jordanian Dinar",
    symbol: "JD",
    symbol_position: "after",
    decimal_places: 3,
  },
  { code: "TRY", name: "Turkish Lira", symbol: "₺", symbol_position: "after", decimal_places: 2 },
];

/**
 * M59: Multi-Currency & Exchange Rates Engine.
 * - Creates `_sys_currencies` and seeds 12 ISO currencies idempotently.
 * - Creates `_sys_exchange_rates` (per-company dated rates relative to company base currency).
 * - Adds `base_currency_code` (default `'EGP'`) to `_sys_companies`.
 */
export const multiCurrencyMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_currencies")
      .addColumn("code", "text", (col) => col.primaryKey())
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("symbol", "text", (col) => col.notNull())
      .addColumn("symbol_position", "text", (col) =>
        col
          .notNull()
          .defaultTo("before")
          .check(sql`symbol_position in ('before', 'after')`),
      )
      .addColumn("decimal_places", "integer", (col) =>
        col
          .notNull()
          .defaultTo(2)
          .check(sql`decimal_places >= 0 and decimal_places <= 6`),
      )
      .addColumn("is_active", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    for (const currency of SEED_CURRENCIES) {
      await sql`
        INSERT INTO _sys_currencies (code, name, symbol, symbol_position, decimal_places, is_active)
        VALUES (${currency.code}, ${currency.name}, ${currency.symbol}, ${currency.symbol_position}, ${currency.decimal_places}, true)
        ON CONFLICT (code) DO NOTHING
      `.execute(db);
    }

    await db.schema
      .createTable("_sys_exchange_rates")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("company_id", "uuid", (col) =>
        col.notNull().references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("currency_code", "text", (col) =>
        col.notNull().references("_sys_currencies.code").onDelete("cascade"),
      )
      .addColumn("effective_date", "date", (col) => col.notNull())
      .addColumn("rate", sql`numeric(18, 8)`, (col) => col.notNull().check(sql`rate > 0`))
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_exchange_rates_company_currency_date_uidx")
      .on("_sys_exchange_rates")
      .columns(["company_id", "currency_code", "effective_date"])
      .unique()
      .execute();

    await db.schema
      .createIndex("_sys_exchange_rates_company_currency_idx")
      .on("_sys_exchange_rates")
      .columns(["company_id", "currency_code"])
      .execute();

    await db.schema
      .alterTable("_sys_companies")
      .addColumn("base_currency_code", "text", (col) =>
        col.notNull().defaultTo("EGP").references("_sys_currencies.code"),
      )
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_companies").dropColumn("base_currency_code").execute();
    await db.schema.dropTable("_sys_exchange_rates").ifExists().execute();
    await db.schema.dropTable("_sys_currencies").ifExists().execute();
  },
};
