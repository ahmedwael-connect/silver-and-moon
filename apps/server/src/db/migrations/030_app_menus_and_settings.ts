import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const appMenusAndSettingsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    // 1. _sys_app_menus
    await sql`
      CREATE TABLE "public"."_sys_app_menus" (
        "id" text PRIMARY KEY,
        "app_id" text NOT NULL REFERENCES "public"."_sys_apps"("id") ON DELETE CASCADE,
        "parent_id" text REFERENCES "public"."_sys_app_menus"("id") ON DELETE CASCADE,
        "kind" text NOT NULL CHECK ("kind" IN ('folder', 'model', 'dashboard', 'link')),
        "label" text NOT NULL,
        "label_ar" text,
        "icon" text,
        "model_id" text REFERENCES "public"."_sys_models"("id") ON DELETE CASCADE,
        "dashboard_id" text,
        "target_url" text,
        "sequence" integer NOT NULL DEFAULT 0,
        "package_managed" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `.execute(db);

    await db.schema
      .createIndex("ix_sys_app_menus_app_parent_seq")
      .on("_sys_app_menus")
      .columns(["app_id", "parent_id", "sequence"])
      .execute();

    // 2. _sys_setting_definitions
    await sql`
      CREATE TABLE "public"."_sys_setting_definitions" (
        "id" text PRIMARY KEY,
        "app_id" text NOT NULL REFERENCES "public"."_sys_apps"("id") ON DELETE CASCADE,
        "model_id" text REFERENCES "public"."_sys_models"("id") ON DELETE CASCADE,
        "key" text NOT NULL,
        "label" text NOT NULL,
        "label_ar" text,
        "description" text,
        "field_type" text NOT NULL CHECK ("field_type" IN ('boolean', 'number', 'text', 'select', 'json')),
        "options_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "default_value_json" jsonb,
        "group_name" text,
        "sequence" integer NOT NULL DEFAULT 0,
        "package_managed" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX "uq_sys_setting_definitions_app_model_key"
      ON "public"."_sys_setting_definitions" ("app_id", COALESCE("model_id", ''), "key")
    `.execute(db);

    // 3. _sys_setting_values
    await sql`
      CREATE TABLE "public"."_sys_setting_values" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "definition_id" text NOT NULL REFERENCES "public"."_sys_setting_definitions"("id") ON DELETE CASCADE,
        "company_id" uuid REFERENCES "public"."_sys_companies"("id") ON DELETE CASCADE,
        "value_json" jsonb,
        "updated_by" text,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX "uq_sys_setting_values_def_company"
      ON "public"."_sys_setting_values" ("definition_id", COALESCE("company_id", '00000000-0000-0000-0000-000000000000'::uuid))
    `.execute(db);

    // Defense-in-depth: sm_app_user must have zero direct privileges on these _sys_* tables.
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_app_menus" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_setting_definitions" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_setting_values" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_setting_values").ifExists().execute();
    await db.schema.dropTable("_sys_setting_definitions").ifExists().execute();
    await db.schema.dropTable("_sys_app_menus").ifExists().execute();
  },
};
