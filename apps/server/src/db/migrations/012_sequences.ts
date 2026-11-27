import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const sequencesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_sequences")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("prefix", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("suffix", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("padding", "integer", (col) => col.notNull().defaultTo(4))
      .addColumn("step", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("start_value", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("reset_period", "text", (col) => col.notNull().defaultTo("none"))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_sequences_app_name")
      .on("_sys_sequences")
      .columns(["app_id", "name"])
      .unique()
      .execute();

    await db.schema
      .createTable("_sys_sequence_counters")
      .addColumn("sequence_id", "text", (col) =>
        col.notNull().references("_sys_sequences.id").onDelete("cascade"),
      )
      .addColumn("company_key", "text", (col) => col.notNull())
      .addColumn("period_key", "text", (col) => col.notNull())
      .addColumn("current_value", "bigint", (col) => col.notNull())
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addPrimaryKeyConstraint("pk_sys_sequence_counters", [
        "sequence_id",
        "company_key",
        "period_key",
      ])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_sequence_counters").ifExists().execute();
    await db.schema.dropTable("_sys_sequences").ifExists().execute();
  },
};
