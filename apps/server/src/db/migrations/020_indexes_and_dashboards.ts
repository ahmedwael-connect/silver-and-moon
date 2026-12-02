import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const indexesAndDashboardsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_indexes")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("physical_name", "text", (col) => col.notNull().unique())
      .addColumn("field_ids", "jsonb", (col) => col.notNull())
      .addColumn("is_unique", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_indexes_model_name", ["model_id", "name"])
      .execute();

    await db.schema
      .createIndex("ix_sys_indexes_model")
      .on("_sys_indexes")
      .column("model_id")
      .execute();

    await db.schema
      .createTable("_sys_dashboards")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) => col.references("_sys_apps.id").onDelete("cascade"))
      .addColumn("name", "text", (col) => col.notNull().unique())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("description", "text")
      .addColumn("widgets", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("allowed_roles", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_dashboards").ifExists().execute();
    await db.schema.dropTable("_sys_indexes").ifExists().execute();
  },
};
