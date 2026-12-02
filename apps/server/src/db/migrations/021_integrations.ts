import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const integrationsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_api_keys")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("user_id", "uuid", (col) =>
        col.notNull().references("_sys_users.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("key_prefix", "text", (col) => col.notNull())
      .addColumn("key_hash", "text", (col) => col.notNull().unique())
      .addColumn("scopes", "jsonb", (col) =>
        col.notNull().defaultTo(sql`'["read","write"]'::jsonb`),
      )
      .addColumn("expires_at", "timestamptz")
      .addColumn("revoked_at", "timestamptz")
      .addColumn("last_used_at", "timestamptz")
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("ix_sys_api_keys_user_id")
      .on("_sys_api_keys")
      .column("user_id")
      .execute();

    await db.schema
      .createTable("_sys_webhooks")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) => col.references("_sys_apps.id").onDelete("cascade"))
      .addColumn("model_id", "text", (col) => col.references("_sys_models.id").onDelete("cascade"))
      .addColumn("name", "text", (col) => col.notNull().unique())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("url", "text", (col) => col.notNull())
      .addColumn("events", "jsonb", (col) => col.notNull())
      .addColumn("signing_secret", "text", (col) => col.notNull())
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_webhooks").ifExists().execute();
    await db.schema.dropTable("_sys_api_keys").ifExists().execute();
  },
};
