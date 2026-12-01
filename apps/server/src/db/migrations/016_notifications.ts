import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const notificationsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_notifications")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("user_id", "text", (col) => col.notNull())
      .addColumn("company_id", "uuid")
      .addColumn("title", "text", (col) => col.notNull())
      .addColumn("body", "text", (col) => col.notNull())
      .addColumn("variant", "text", (col) => col.notNull().defaultTo("info"))
      .addColumn("link_path", "text")
      .addColumn("read_at", "timestamptz")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await sql`CREATE INDEX idx_sys_notifications_user_unread ON _sys_notifications (user_id, read_at, created_at DESC)`.execute(
      db,
    );
    await sql`CREATE INDEX idx_sys_notifications_user_created ON _sys_notifications (user_id, created_at DESC)`.execute(
      db,
    );
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_notifications").ifExists().execute();
  },
};
