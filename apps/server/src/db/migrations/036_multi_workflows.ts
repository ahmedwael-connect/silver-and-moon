import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M51: Enable multiple state workflow tracks per model and statusbar-only
 * state fields by default.
 *
 * - Replaces UNIQUE(model_id) with UNIQUE(model_id, field_id).
 * - Adds `label`, `is_primary`, `show_in_form` (default false), and `position` (default 0).
 * - Backfills all existing single-workflow rows as `is_primary = true`.
 */
export const multiWorkflowsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_workflows"
      DROP CONSTRAINT IF EXISTS "_sys_workflows_model_id_key"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_workflows"
      ADD CONSTRAINT "uq_sys_workflows_model_field"
      UNIQUE ("model_id", "field_id")
    `.execute(db);

    await db.schema.alterTable("_sys_workflows").addColumn("label", "text").execute();

    await db.schema
      .alterTable("_sys_workflows")
      .addColumn("is_primary", "boolean", (col) => col.notNull().defaultTo(false))
      .execute();

    await db.schema
      .alterTable("_sys_workflows")
      .addColumn("show_in_form", "boolean", (col) => col.notNull().defaultTo(false))
      .execute();

    await db.schema
      .alterTable("_sys_workflows")
      .addColumn("position", "integer", (col) => col.notNull().defaultTo(0))
      .execute();

    // Every pre-existing workflow was the sole workflow on its model, so mark it primary.
    await sql`
      UPDATE "public"."_sys_workflows"
      SET "is_primary" = true
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    // Keep only the primary (or earliest) workflow per model before restoring UNIQUE(model_id).
    await sql`
      DELETE FROM "public"."_sys_workflows" a
      USING "public"."_sys_workflows" b
      WHERE a."model_id" = b."model_id"
        AND (
          (b."is_primary" = true AND a."is_primary" = false)
          OR (a."is_primary" = b."is_primary" AND a."position" > b."position")
          OR (a."is_primary" = b."is_primary" AND a."position" = b."position" AND a."created_at" > b."created_at")
          OR (a."is_primary" = b."is_primary" AND a."position" = b."position" AND a."created_at" = b."created_at" AND a."id" > b."id")
        )
    `.execute(db);

    await db.schema.alterTable("_sys_workflows").dropColumn("position").execute();
    await db.schema.alterTable("_sys_workflows").dropColumn("show_in_form").execute();
    await db.schema.alterTable("_sys_workflows").dropColumn("is_primary").execute();
    await db.schema.alterTable("_sys_workflows").dropColumn("label").execute();

    await sql`
      ALTER TABLE "public"."_sys_workflows"
      DROP CONSTRAINT IF EXISTS "uq_sys_workflows_model_field"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_workflows"
      ADD CONSTRAINT "_sys_workflows_model_id_key"
      UNIQUE ("model_id")
    `.execute(db);
  },
};
