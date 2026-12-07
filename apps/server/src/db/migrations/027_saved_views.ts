import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const savedViewsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_saved_views")
      .addColumn("id", "text", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("owner_user_id", "uuid", (col) =>
        col.notNull().references("_sys_users.id").onDelete("cascade"),
      )
      .addColumn("scope", "text", (col) => col.notNull())
      .addColumn("target_role", "text")
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("is_default", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("config", "jsonb", (col) => col.notNull())
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("ix_sys_saved_views_company_model_scope")
      .on("_sys_saved_views")
      .columns(["company_id", "model_id", "scope"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_saved_views").ifExists().execute();
  },
};
