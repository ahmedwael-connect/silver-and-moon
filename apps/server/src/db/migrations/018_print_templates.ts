import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const printTemplatesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_print_templates")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("paper_size", "text", (col) => col.notNull().defaultTo("A4"))
      .addColumn("orientation", "text", (col) => col.notNull().defaultTo("portrait"))
      .addColumn("direction", "text", (col) => col.notNull().defaultTo("auto"))
      .addColumn("html_body", "text", (col) => col.notNull())
      .addColumn("css", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_print_templates_model_name", ["model_id", "name"])
      .execute();

    await sql`CREATE INDEX idx_sys_print_templates_model ON _sys_print_templates (model_id, enabled)`.execute(
      db,
    );
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_print_templates").ifExists().execute();
  },
};
