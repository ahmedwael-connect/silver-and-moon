import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * M63: No-Code Automated Actions Engine (Odoo `base.automation`).
 * - Creates `_sys_automations` for admin-defined trigger/condition/action rules.
 * - Creates `_sys_automation_runs` for execution & recursion-guard audit logs.
 */
export const automationsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_automations")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("trigger", "text", (col) => col.notNull())
      .addColumn("watch_fields", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("target_state", "text")
      .addColumn("condition_filter", "jsonb")
      .addColumn("actions", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("revision", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("created_by", "text")
      .addColumn("updated_by", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addUniqueConstraint("_sys_automations_model_name_uniq", ["model_id", "name"])
      .execute();

    await db.schema
      .createTable("_sys_automation_runs")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("automation_id", "text", (col) =>
        col.notNull().references("_sys_automations.id").onDelete("cascade"),
      )
      .addColumn("company_id", "uuid", (col) =>
        col.references("_sys_companies.id").onDelete("cascade"),
      )
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("trigger", "text", (col) => col.notNull())
      .addColumn("status", "text", (col) => col.notNull())
      .addColumn("steps_executed", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("duration_ms", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("error", "text")
      .addColumn("actor_id", "text")
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("_sys_automation_runs_automation_created_idx")
      .on("_sys_automation_runs")
      .columns(["automation_id", "created_at desc"])
      .execute();
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_automation_runs").ifExists().execute();
    await db.schema.dropTable("_sys_automations").ifExists().execute();
  },
};
