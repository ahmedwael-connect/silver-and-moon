import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const scriptingMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_scripts")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) => col.references("_sys_models.id").onDelete("cascade"))
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("trigger", "text", (col) => col.notNull())
      .addColumn("source_ts", "text", (col) => col.notNull())
      .addColumn("compiled_js", "text", (col) => col.notNull())
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_scripts_app_name")
      .on("_sys_scripts")
      .columns(["app_id", "name"])
      .unique()
      .execute();

    await db.schema
      .createIndex("idx_sys_scripts_model_trigger")
      .on("_sys_scripts")
      .columns(["model_id", "trigger"])
      .execute();

    await db.schema
      .createTable("_sys_script_versions")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("script_id", "text", (col) =>
        col.notNull().references("_sys_scripts.id").onDelete("cascade"),
      )
      .addColumn("revision", "integer", (col) => col.notNull())
      .addColumn("source_ts", "text", (col) => col.notNull())
      .addColumn("compiled_js", "text", (col) => col.notNull())
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_script_versions_rev")
      .on("_sys_script_versions")
      .columns(["script_id", "revision"])
      .unique()
      .execute();

    await db.schema
      .createTable("_sys_script_logs")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("script_id", "text", (col) =>
        col.references("_sys_scripts.id").onDelete("set null"),
      )
      .addColumn("script_name", "text", (col) => col.notNull())
      .addColumn("revision", "integer", (col) => col.notNull())
      .addColumn("trigger", "text", (col) => col.notNull())
      .addColumn("status", "text", (col) => col.notNull())
      .addColumn("duration_ms", "integer", (col) => col.notNull())
      .addColumn("user_id", "text")
      .addColumn("company_id", "uuid")
      .addColumn("correlation_id", "text")
      .addColumn("error_code", "text")
      .addColumn("error_message", "text")
      .addColumn("logs", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("idx_sys_script_logs_script_created")
      .on("_sys_script_logs")
      .columns(["script_id", "created_at"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_script_logs").ifExists().execute();
    await db.schema.dropTable("_sys_script_versions").ifExists().execute();
    await db.schema.dropTable("_sys_scripts").ifExists().execute();
  },
};
