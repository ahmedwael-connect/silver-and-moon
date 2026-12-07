import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const scriptingV2AndSecretsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_scripts"
      DROP CONSTRAINT IF EXISTS "ck_sys_scripts_trigger"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_scripts"
      ADD CONSTRAINT "ck_sys_scripts_trigger"
      CHECK ("trigger" IN (
        'before_create',
        'after_create',
        'before_update',
        'after_update',
        'before_delete',
        'after_delete',
        'field_change',
        'action',
        'scheduled',
        'library',
        'on_load'
      ))
    `.execute(db);

    await db.schema
      .createTable("_sys_app_secrets")
      .addColumn("id", "text", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("ciphertext", "text", (col) => col.notNull())
      .addColumn("iv", "text", (col) => col.notNull())
      .addColumn("auth_tag", "text", (col) => col.notNull())
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_app_secrets_app_name")
      .on("_sys_app_secrets")
      .columns(["app_id", "name"])
      .unique()
      .execute();

    // Defense-in-depth: sm_app_user must never read or write encrypted app secrets.
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_app_secrets" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);

    await db.schema
      .createTable("_sys_app_http_allowlist")
      .addColumn("id", "text", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()::text`))
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("hostname", "text", (col) => col.notNull())
      .addColumn("description", "text")
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_app_http_allowlist_app_hostname")
      .on("_sys_app_http_allowlist")
      .columns(["app_id", "hostname"])
      .unique()
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_app_http_allowlist").ifExists().execute();
    await db.schema.dropTable("_sys_app_secrets").ifExists().execute();
    await sql`
      ALTER TABLE "public"."_sys_scripts"
      DROP CONSTRAINT IF EXISTS "ck_sys_scripts_trigger"
    `.execute(db);
  },
};
