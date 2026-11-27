import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const wizardsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_wizards")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("script_id", "text", (col) =>
        col.notNull().references("_sys_scripts.id").onDelete("restrict"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("title", "text", (col) => col.notNull())
      .addColumn("description", "text")
      .addColumn("submit_label", "text")
      .addColumn("fields", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("allowed_roles", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_wizards_app_name")
      .on("_sys_wizards")
      .columns(["app_id", "name"])
      .unique()
      .execute();

    await db.schema.alterTable("_sys_scripts").addColumn("watch_fields", "jsonb").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_scripts").dropColumn("watch_fields").execute();
    await db.schema.dropTable("_sys_wizards").ifExists().execute();
  },
};
