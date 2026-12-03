import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

const PACKAGE_MANAGED_TABLES = [
  "_sys_models",
  "_sys_fields",
  "_sys_indexes",
  "_sys_sequences",
  "_sys_workflows",
  "_sys_rules",
  "_sys_scripts",
  "_sys_actions",
  "_sys_wizards",
  "_sys_print_templates",
  "_sys_dashboards",
  "_sys_scheduled_jobs",
] as const;

export const signedLockedPackagesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .alterTable("_sys_apps")
      .addColumn("is_locked", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("publisher_key_id", "text")
      .addColumn("publisher_name", "text")
      .addColumn("requires_license", "boolean", (col) => col.notNull().defaultTo(false))
      .execute();

    for (const table of PACKAGE_MANAGED_TABLES) {
      await db.schema
        .alterTable(table)
        .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
        .execute();
    }

    await db.schema
      .alterTable("_sys_scripts")
      .addColumn("sealed", "boolean", (col) => col.notNull().defaultTo(false))
      .execute();

    await db.schema
      .createTable("_sys_app_licenses")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().unique().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("app_api_name", "text", (col) => col.notNull())
      .addColumn("key_id", "text", (col) => col.notNull())
      .addColumn("licensee", "text", (col) => col.notNull())
      .addColumn("expires_at", "timestamptz")
      .addColumn("max_companies", "integer")
      .addColumn("token_json", "jsonb", (col) => col.notNull())
      .addColumn("installed_by", "text")
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_app_licenses").ifExists().execute();

    await db.schema.alterTable("_sys_scripts").dropColumn("sealed").execute();

    for (const table of [...PACKAGE_MANAGED_TABLES].reverse()) {
      await db.schema.alterTable(table).dropColumn("package_managed").execute();
    }

    await db.schema
      .alterTable("_sys_apps")
      .dropColumn("requires_license")
      .dropColumn("publisher_name")
      .dropColumn("publisher_key_id")
      .dropColumn("is_locked")
      .execute();
  },
};
