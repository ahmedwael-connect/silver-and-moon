import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const jobsAndSchedulesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_scheduled_jobs")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("script_id", "text", (col) =>
        col.notNull().references("_sys_scripts.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("cron_expr", "text", (col) => col.notNull())
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("set null"),
      )
      .addColumn("payload", "jsonb", (col) => col.notNull().defaultTo(sql`'{}'::jsonb`))
      .addColumn("max_attempts", "integer", (col) => col.notNull().defaultTo(3))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("last_run_at", "timestamptz")
      .addColumn("next_run_at", "timestamptz", (col) => col.notNull())
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("uq_sys_scheduled_jobs_app_name", ["app_id", "name"])
      .execute();

    await db.schema
      .createTable("_sys_jobs")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("kind", "text", (col) => col.notNull())
      .addColumn("app_id", "text", (col) => col.notNull())
      .addColumn("script_id", "text")
      .addColumn("scheduled_job_id", "text", (col) =>
        col.references("_sys_scheduled_jobs.id").onDelete("set null"),
      )
      .addColumn("company_id", "uuid")
      .addColumn("actor_id", "text")
      .addColumn("payload", "jsonb", (col) => col.notNull().defaultTo(sql`'{}'::jsonb`))
      .addColumn("dedupe_key", "text")
      .addColumn("status", "text", (col) => col.notNull().defaultTo("pending"))
      .addColumn("attempts", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("max_attempts", "integer", (col) => col.notNull().defaultTo(3))
      .addColumn("run_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("locked_at", "timestamptz")
      .addColumn("locked_by", "text")
      .addColumn("completed_at", "timestamptz")
      .addColumn("last_error", "text")
      .addColumn("result", "jsonb")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("ix_sys_jobs_status_run_at")
      .on("_sys_jobs")
      .columns(["status", "run_at"])
      .execute();

    await sql`
      CREATE UNIQUE INDEX uq_sys_jobs_active_dedupe
      ON _sys_jobs (app_id, dedupe_key)
      WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running')
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_jobs").ifExists().execute();
    await db.schema.dropTable("_sys_scheduled_jobs").ifExists().execute();
  },
};
