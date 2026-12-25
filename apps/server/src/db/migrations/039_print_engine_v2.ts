import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M57: Print Engine v2 — add optional repeating header/footer HTML and
 * Chromium page-number toggle to `_sys_print_templates`.
 */
export const printEngineV2Migration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_print_templates")
      .addColumn("header_html", "text", (col) => col.notNull().defaultTo(""))
      .execute();
    await db.schema
      .alterTable("_sys_print_templates")
      .addColumn("footer_html", "text", (col) => col.notNull().defaultTo(""))
      .execute();
    await db.schema
      .alterTable("_sys_print_templates")
      .addColumn("show_page_numbers", "boolean", (col) => col.notNull().defaultTo(false))
      .execute();
    // Ensure existing rows have clean defaults (idempotent safety check).
    await sql`UPDATE "_sys_print_templates" SET "header_html" = '' WHERE "header_html" IS NULL`.execute(
      db,
    );
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.alterTable("_sys_print_templates").dropColumn("show_page_numbers").execute();
    await db.schema.alterTable("_sys_print_templates").dropColumn("footer_html").execute();
    await db.schema.alterTable("_sys_print_templates").dropColumn("header_html").execute();
  },
};
