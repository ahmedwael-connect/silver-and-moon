import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const historyAndArchivesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_record_history")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("app_id", "text", (col) => col.notNull())
      .addColumn("model_id", "text", (col) => col.notNull())
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_id", "uuid")
      .addColumn("action", "text", (col) => col.notNull())
      .addColumn("actor_id", "text")
      .addColumn("changes", "jsonb", (col) => col.notNull().defaultTo(sql`'{}'::jsonb`))
      .addColumn("created_at", "timestamptz", (col) =>
        col.notNull().defaultTo(sql`clock_timestamp()`),
      )
      .execute();

    await sql`
      CREATE INDEX "ix_sys_record_history_model_record_created"
      ON "_sys_record_history" ("model_id", "record_id", "created_at" DESC)
    `.execute(db);

    await sql`
      CREATE INDEX "ix_sys_record_history_model_company_created"
      ON "_sys_record_history" ("model_id", "company_id", "created_at" DESC)
    `.execute(db);

    await db.schema
      .createTable("_sys_record_archives")
      .addColumn("model_id", "text", (col) => col.notNull())
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_key", "text", (col) => col.notNull())
      .addColumn("archived_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("archived_by", "text")
      .addPrimaryKeyConstraint("pk_sys_record_archives", ["model_id", "record_id"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_record_archives").ifExists().execute();
    await db.schema.dropTable("_sys_record_history").ifExists().execute();
  },
};
