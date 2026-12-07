import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const appIconsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_apps").addColumn("icon_config", "jsonb").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_apps").dropColumn("icon_config").execute();
  },
};
