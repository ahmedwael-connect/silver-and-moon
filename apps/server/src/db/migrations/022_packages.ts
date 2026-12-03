import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const packagesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_package_installs")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("app_api_name", "text", (col) => col.notNull())
      .addColumn("package_version", "text", (col) => col.notNull())
      .addColumn("previous_version", "text")
      .addColumn("mode", "text", (col) => col.notNull())
      .addColumn("checksum_sha256", "text", (col) => col.notNull())
      .addColumn("summary_json", "jsonb", (col) => col.notNull().defaultTo(sql`'{}'::jsonb`))
      .addColumn("installed_by", "text")
      .addColumn("installed_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await sql`CREATE INDEX ix_sys_package_installs_app_installed_at ON "_sys_package_installs" ("app_id", "installed_at" DESC)`.execute(
      db,
    );
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_package_installs").ifExists().execute();
  },
};
