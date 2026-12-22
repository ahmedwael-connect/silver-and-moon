import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M34: Make `_sys_attachments.record_id` nullable so `image` and `file` field uploads
 * can be staged before a new record is saved, record optional `field_api_name`,
 * and allow `image` / `file` in `_sys_fields.chk_sys_fields_type`.
 */
export const fieldAttachmentsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_attachments")
      .alterColumn("record_id", (col) => col.dropNotNull())
      .execute();

    await db.schema.alterTable("_sys_attachments").addColumn("field_api_name", "text").execute();

    await sql`
      ALTER TABLE "public"."_sys_fields"
      DROP CONSTRAINT IF EXISTS "chk_sys_fields_type"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_fields"
      ADD CONSTRAINT "chk_sys_fields_type"
      CHECK ("type" IN (
        'text', 'number', 'decimal', 'boolean', 'date', 'datetime',
        'select', 'image', 'file', 'many_to_one', 'one_to_many', 'many_to_many'
      ))
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_fields"
      DROP CONSTRAINT IF EXISTS "chk_sys_fields_type"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_fields"
      ADD CONSTRAINT "chk_sys_fields_type"
      CHECK ("type" IN (
        'text', 'number', 'decimal', 'boolean', 'date', 'datetime',
        'select', 'many_to_one', 'one_to_many', 'many_to_many'
      ))
    `.execute(db);

    await db.schema.alterTable("_sys_attachments").dropColumn("field_api_name").execute();

    // Clean up any orphan pre-save uploads before restoring NOT NULL.
    await db
      .deleteFrom("_sys_attachments" as never)
      .where("record_id" as never, "is", null)
      .execute();

    await db.schema
      .alterTable("_sys_attachments")
      .alterColumn("record_id", (col) => col.setNotNull())
      .execute();
  },
};
