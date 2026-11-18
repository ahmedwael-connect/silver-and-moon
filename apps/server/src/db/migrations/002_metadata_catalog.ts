import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const metadataCatalogMigration: Migration = {
  async up(db) {
    await db.schema
      .createTable("_sys_apps")
      .ifNotExists()
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("api_name", "text", (col) => col.notNull().unique())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("version", "text", (col) => col.notNull().defaultTo("0.1.0"))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createTable("_sys_models")
      .ifNotExists()
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) => col.notNull().references("_sys_apps.id"))
      .addColumn("api_name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("status", "text", (col) => col.notNull().defaultTo("active"))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_models_app_api_name", ["app_id", "api_name"])
      .execute();

    await db.schema
      .createTable("_sys_fields")
      .ifNotExists()
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("model_id", "text", (col) => col.notNull().references("_sys_models.id"))
      .addColumn("api_name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("type", "text", (col) => col.notNull())
      .addColumn("required", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("is_unique", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("config", "jsonb", (col) => col.notNull().defaultTo(sql`'{}'::jsonb`))
      .addColumn("position", "integer", (col) => col.notNull())
      .addColumn("status", "text", (col) => col.notNull().defaultTo("active"))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_fields_model_api_name", ["model_id", "api_name"])
      .addCheckConstraint(
        "chk_sys_fields_type",
        sql`type in ('text', 'number', 'decimal', 'boolean', 'date', 'datetime', 'select', 'many_to_one')`,
      )
      .execute();

    await db.schema
      .createTable("_sys_relations")
      .ifNotExists()
      .addColumn("field_id", "text", (col) => col.primaryKey().references("_sys_fields.id"))
      .addColumn("target_model_id", "text", (col) => col.notNull().references("_sys_models.id"))
      .addColumn("on_delete", "text", (col) => col.notNull())
      .addCheckConstraint("chk_sys_relations_on_delete", sql`on_delete in ('restrict', 'set_null')`)
      .execute();
  },

  async down(db) {
    await db.schema.dropTable("_sys_relations").ifExists().execute();
    await db.schema.dropTable("_sys_fields").ifExists().execute();
    await db.schema.dropTable("_sys_models").ifExists().execute();
    await db.schema.dropTable("_sys_apps").ifExists().execute();
  },
};
