import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M60: Append-Only Immutable Ledger, Reversal Engine & Fiscal Period Locks.
 * - Creates `_sys_record_reversals` to track immutable record reversals (1:1 original -> reversal).
 * - Adds nullable `fiscal_lock_date` (`date`) to `_sys_companies`.
 */
export const immutableLedgerMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_record_reversals")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("original_record_id", "uuid", (col) => col.notNull())
      .addColumn("reversal_record_id", "uuid", (col) => col.notNull())
      .addColumn("reason", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("reversal_date", "date", (col) => col.notNull())
      .addColumn("reversed_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_record_reversals_model_original_uidx")
      .on("_sys_record_reversals")
      .columns(["model_id", "original_record_id"])
      .unique()
      .execute();

    await db.schema
      .createIndex("_sys_record_reversals_model_reversal_idx")
      .on("_sys_record_reversals")
      .columns(["model_id", "reversal_record_id"])
      .execute();

    await db.schema.alterTable("_sys_companies").addColumn("fiscal_lock_date", "date").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_companies").dropColumn("fiscal_lock_date").execute();
    await db.schema.dropTable("_sys_record_reversals").ifExists().execute();
  },
};
