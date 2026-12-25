import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M67: Custom Views v2 — add mount_mode, target_model_api_name, and
 * target_view_type columns to `_sys_custom_views` so views can mount as
 * standalone pages, model views, form widgets, or list/form view overrides.
 */
export const customViewsV2Migration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_custom_views")
      .addColumn("mount_mode", "text", (col) => col.notNull().defaultTo("page"))
      .addColumn("target_model_api_name", "text")
      .addColumn("target_view_type", "text")
      .execute();

    await sql`
      CREATE INDEX IF NOT EXISTS "idx_sys_custom_views_mount"
      ON "public"."_sys_custom_views" ("app_id", "mount_mode", "target_model_api_name")
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP INDEX IF EXISTS "public"."idx_sys_custom_views_mount"`.execute(db);
    await db.schema
      .alterTable("_sys_custom_views")
      .dropColumn("target_view_type")
      .dropColumn("target_model_api_name")
      .dropColumn("mount_mode")
      .execute();
  },
};
