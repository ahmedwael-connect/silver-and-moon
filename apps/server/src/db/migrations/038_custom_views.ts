import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M54: Add `_sys_custom_views` table to store sandboxed custom views (HTML/CSS/TS
 * + esbuild-compiled JS) scoped per app with role gating and optional full-screen
 * kiosk mode.
 */
export const customViewsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_custom_views")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("api_name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("description", "text")
      .addColumn("icon", "text")
      .addColumn("source_html", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("source_css", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("source_ts", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("compiled_js", "text", (col) => col.notNull().defaultTo(""))
      .addColumn("allowed_roles", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("full_screen", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_custom_views_app_api_name", ["app_id", "api_name"])
      .execute();

    await sql`
      CREATE INDEX IF NOT EXISTS "idx_sys_custom_views_app_id"
      ON "public"."_sys_custom_views" ("app_id")
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP INDEX IF EXISTS "public"."idx_sys_custom_views_app_id"`.execute(db);
    await db.schema.dropTable("_sys_custom_views").execute();
  },
};
