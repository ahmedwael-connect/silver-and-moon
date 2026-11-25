import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const modelSettingsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE _sys_models
      ADD COLUMN IF NOT EXISTS settings jsonb NOT NULL DEFAULT '{}'::jsonb
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE _sys_models
      DROP COLUMN IF EXISTS settings
    `.execute(db);
  },
};
