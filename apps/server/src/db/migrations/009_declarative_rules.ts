import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const declarativeRulesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_rules")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("kind", "text", (col) => col.notNull())
      .addColumn("target_field", "text")
      .addColumn("watch_field", "text")
      .addColumn("expression", "text", (col) => col.notNull())
      .addColumn("condition_expr", "text")
      .addColumn("message", "text")
      .addColumn("ui_effect", "text")
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_rules_model_name")
      .on("_sys_rules")
      .columns(["model_id", "name"])
      .unique()
      .execute();

    await db.schema
      .createIndex("idx_sys_rules_model_kind")
      .on("_sys_rules")
      .columns(["model_id", "kind"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_rules").ifExists().execute();
  },
};
