import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const versionCompatibilityMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_apps"
      ADD COLUMN "sdk_version" text NOT NULL DEFAULT '2.0',
      ADD COLUMN "source_format_version" integer NOT NULL DEFAULT 2,
      ADD COLUMN "compat_migrations_json" jsonb NOT NULL DEFAULT '[]'::jsonb
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_scripts"
      ADD COLUMN "sdk_version" text
    `.execute(db);

    await sql`
      CREATE TABLE "public"."_sys_compat_notices" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "app_id" text NOT NULL REFERENCES "public"."_sys_apps"("id") ON DELETE CASCADE,
        "script_id" text REFERENCES "public"."_sys_scripts"("id") ON DELETE CASCADE,
        "code" text NOT NULL,
        "message" text NOT NULL,
        "severity" text NOT NULL DEFAULT 'info' CHECK ("severity" IN ('info', 'warning')),
        "hit_count" integer NOT NULL DEFAULT 1,
        "last_seen_at" timestamptz NOT NULL DEFAULT now()
      )
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX "uq_sys_compat_notices_app_script_code"
      ON "public"."_sys_compat_notices" ("app_id", COALESCE("script_id", ''), "code")
    `.execute(db);

    // Defense-in-depth: sm_app_user must have zero direct privileges on _sys_compat_notices.
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_compat_notices" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_compat_notices").ifExists().execute();
    await sql`
      ALTER TABLE "public"."_sys_scripts"
      DROP COLUMN IF EXISTS "sdk_version"
    `.execute(db);
    await sql`
      ALTER TABLE "public"."_sys_apps"
      DROP COLUMN IF EXISTS "compat_migrations_json",
      DROP COLUMN IF EXISTS "source_format_version",
      DROP COLUMN IF EXISTS "sdk_version"
    `.execute(db);
  },
};
