import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M82: Visual Print/Report Designer — persist structured `design_json`
 * (`PrintDesignDocument`) alongside compiled `html_body`/`css`.
 */
export const printTemplateDesignMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_print_templates").addColumn("design_json", "jsonb").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_print_templates").dropColumn("design_json").execute();
  },
};
