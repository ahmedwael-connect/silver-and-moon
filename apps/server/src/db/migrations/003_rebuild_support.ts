import { sql } from "kysely";
import type { Migration } from "kysely/migration";

export const rebuildSupportMigration: Migration = {
  async up(db) {
    await sql`
      ALTER TABLE _sys_models
      ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 0
    `.execute(db);

    await sql`
      ALTER TABLE _sys_models
      DROP CONSTRAINT IF EXISTS uq_sys_models_app_api_name
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sys_models_app_api_name_active
      ON _sys_models (app_id, api_name)
      WHERE status = 'active'
    `.execute(db);

    await sql`
      ALTER TABLE _sys_fields
      DROP CONSTRAINT IF EXISTS uq_sys_fields_model_api_name
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sys_fields_model_api_name_active
      ON _sys_fields (model_id, api_name)
      WHERE status = 'active'
    `.execute(db);

    await db.schema
      .createTable("_sys_archives")
      .ifNotExists()
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("kind", "text", (col) => col.notNull())
      .addColumn("model_id", "text", (col) => col.notNull().references("_sys_models.id"))
      .addColumn("field_id", "text", (col) => col.references("_sys_fields.id"))
      .addColumn("physical_name", "text", (col) => col.notNull())
      .addColumn("original_type", "text")
      .addColumn("reason", "text", (col) => col.notNull())
      .addColumn("revision", "integer", (col) => col.notNull())
      .addColumn("archived_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addCheckConstraint("chk_sys_archives_kind", sql`kind in ('field', 'model')`)
      .execute();

    await db.schema
      .createTable("_sys_change_log")
      .ifNotExists()
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) => col.references("_sys_apps.id"))
      .addColumn("model_id", "text", (col) => col.references("_sys_models.id"))
      .addColumn("revision_from", "integer", (col) => col.notNull())
      .addColumn("revision_to", "integer", (col) => col.notNull())
      .addColumn("plan_hash", "text", (col) => col.notNull())
      .addColumn("highest_class", "text", (col) => col.notNull())
      .addColumn("steps", "jsonb", (col) => col.notNull())
      .addColumn("applied_by", "text")
      .addColumn("applied_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();
  },

  async down(db) {
    await db.schema.dropTable("_sys_change_log").ifExists().execute();
    await db.schema.dropTable("_sys_archives").ifExists().execute();
    await sql`DROP INDEX IF EXISTS idx_sys_fields_model_api_name_active`.execute(db);
    await sql`DROP INDEX IF EXISTS idx_sys_models_app_api_name_active`.execute(db);
    await sql`ALTER TABLE _sys_models DROP COLUMN IF EXISTS revision`.execute(db);
  },
};
