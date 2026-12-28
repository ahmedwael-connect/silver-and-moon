import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M81: First-class registry for cross-app `_inherit` model extensions.
 * Tracks which app owns which additive fields, layout patches, stat buttons,
 * scripts, and actions on a target model in another app (including locked apps).
 */
export const modelExtensionsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE TABLE IF NOT EXISTS "_sys_model_extensions" (
        "id" text PRIMARY KEY,
        "extending_app_id" text NOT NULL REFERENCES "_sys_apps"("id") ON DELETE CASCADE,
        "target_model_id" text NOT NULL REFERENCES "_sys_models"("id") ON DELETE CASCADE,
        "owned_field_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "form_layout_patches" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "stat_buttons" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "owned_script_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "owned_action_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        UNIQUE ("extending_app_id", "target_model_id")
      )
    `.execute(db);

    await sql`
      CREATE INDEX IF NOT EXISTS "idx_sys_model_extensions_extending_app"
      ON "_sys_model_extensions" ("extending_app_id")
    `.execute(db);

    await sql`
      CREATE INDEX IF NOT EXISTS "idx_sys_model_extensions_target_model"
      ON "_sys_model_extensions" ("target_model_id")
    `.execute(db);

    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          GRANT SELECT ON TABLE "public"."_sys_model_extensions" TO "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_model_extensions" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
    await sql`DROP TABLE IF EXISTS "_sys_model_extensions"`.execute(db);
  },
};
