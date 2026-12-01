import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const attachmentsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_attachments")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("app_id", "text", (col) => col.notNull())
      .addColumn("model_id", "text", (col) => col.notNull())
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_id", "uuid")
      .addColumn("filename", "text", (col) => col.notNull())
      .addColumn("mime_type", "text", (col) => col.notNull())
      .addColumn("size_bytes", "integer", (col) => col.notNull())
      .addColumn("sha256", "text", (col) => col.notNull())
      .addColumn("storage_driver", "text", (col) => col.notNull())
      .addColumn("storage_key", "text", (col) => col.notNull())
      .addColumn("uploaded_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await sql`CREATE INDEX idx_sys_attachments_record ON _sys_attachments (model_id, record_id, created_at DESC)`.execute(
      db,
    );
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_attachments").ifExists().execute();
  },
};
