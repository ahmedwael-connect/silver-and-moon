import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const appGalleryLifecycleMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_apps"
      ADD COLUMN "installed_state" text NOT NULL DEFAULT 'installed'
        CHECK ("installed_state" IN ('installed', 'uninstalled')),
      ADD COLUMN "source_kind" text NOT NULL DEFAULT 'manual'
        CHECK ("source_kind" IN ('manual', 'smapp_file', 'folder')),
      ADD COLUMN "source_hash" text,
      ADD COLUMN "depends_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN "uninstalled_at" timestamptz
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_apps"
      DROP COLUMN IF EXISTS "uninstalled_at",
      DROP COLUMN IF EXISTS "depends_json",
      DROP COLUMN IF EXISTS "source_hash",
      DROP COLUMN IF EXISTS "source_kind",
      DROP COLUMN IF EXISTS "installed_state"
    `.execute(db);
  },
};
