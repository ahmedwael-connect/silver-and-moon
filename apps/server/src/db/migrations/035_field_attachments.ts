import type { Kysely } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M34: Make `_sys_attachments.record_id` nullable so `image` and `file` field uploads
 * can be staged before a new record is saved, and record optional `field_api_name`.
 */
export const fieldAttachmentsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_attachments")
      .alterColumn("record_id", (col) => col.dropNotNull())
      .execute();

    await db.schema.alterTable("_sys_attachments").addColumn("field_api_name", "text").execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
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
