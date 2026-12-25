import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M53: Add nullable `default_dashboard_id` on `_sys_apps` so an app can pin
 * an app-scoped dashboard as its main landing screen.
 *
 * Uses `ON DELETE SET NULL` so deleting the dashboard safely clears the pointer
 * and falls back to the app's first model.
 */
export const appHomeDashboardMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_apps")
      .addColumn("default_dashboard_id", "text", (col) =>
        col.references("_sys_dashboards.id").onDelete("set null"),
      )
      .execute();

    await sql`
      CREATE INDEX IF NOT EXISTS "idx_sys_apps_default_dashboard_id"
      ON "public"."_sys_apps" ("default_dashboard_id")
      WHERE "default_dashboard_id" IS NOT NULL
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP INDEX IF EXISTS "public"."idx_sys_apps_default_dashboard_id"`.execute(db);
    await db.schema.alterTable("_sys_apps").dropColumn("default_dashboard_id").execute();
  },
};
