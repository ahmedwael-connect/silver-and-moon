import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const actionsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_actions")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("script_id", "text", (col) =>
        col.notNull().references("_sys_scripts.id").onDelete("restrict"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("placement", "text", (col) => col.notNull().defaultTo("form"))
      .addColumn("variant", "text", (col) => col.notNull().defaultTo("default"))
      .addColumn("required_permission", "text", (col) => col.notNull().defaultTo("update"))
      .addColumn("allowed_roles", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("visibility_expr", "text")
      .addColumn("confirm_title", "text")
      .addColumn("confirm_message", "text")
      .addColumn("position", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_actions_model_name")
      .on("_sys_actions")
      .columns(["model_id", "name"])
      .unique()
      .execute();

    await db.schema
      .createIndex("idx_sys_actions_model_pos")
      .on("_sys_actions")
      .columns(["model_id", "position", "name"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_actions").ifExists().execute();
  },
};
