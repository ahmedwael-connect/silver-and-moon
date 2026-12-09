import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const devModeChatterActivitiesMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    // 1. _sys_role_capabilities
    await db.schema
      .createTable("_sys_role_capabilities")
      .addColumn("role", "text", (col) => col.primaryKey())
      .addColumn("can_use_dev_mode", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    // 2. _sys_actions.form_location
    await sql`
      ALTER TABLE "public"."_sys_actions"
      ADD COLUMN "form_location" text NOT NULL DEFAULT 'bar'
      CHECK ("form_location" IN ('bar', 'menu', 'both'))
    `.execute(db);

    // 3. _sys_chatter_messages
    await db.schema
      .createTable("_sys_chatter_messages")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_id", "uuid")
      .addColumn("author_id", "text")
      .addColumn("body", "text", (col) => col.notNull())
      .addColumn("mentions", "jsonb", (col) => col.notNull().defaultTo(sql`'[]'::jsonb`))
      .addColumn("created_at", "timestamptz", (col) =>
        col.notNull().defaultTo(sql`clock_timestamp()`),
      )
      .execute();

    await db.schema
      .createIndex("ix_sys_chatter_messages_model_record_created")
      .on("_sys_chatter_messages")
      .columns(["model_id", "record_id", "created_at"])
      .execute();

    // 4. _sys_activity_types
    await db.schema
      .createTable("_sys_activity_types")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("label", "text", (col) => col.notNull())
      .addColumn("icon", "text", (col) => col.notNull().defaultTo("check-square"))
      .addColumn("color", "text", (col) => col.notNull().defaultTo("slate"))
      .addColumn("default_due_days", "integer", (col) => col.notNull().defaultTo(1))
      .addColumn("script_id", "text", (col) =>
        col.references("_sys_scripts.id").onDelete("set null"),
      )
      .addColumn("is_default", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("enabled", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("position", "integer", (col) => col.notNull().defaultTo(0))
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("uq_sys_activity_types_model_name")
      .on("_sys_activity_types")
      .columns(["model_id", "name"])
      .unique()
      .execute();

    // 5. _sys_record_activities
    await db.schema
      .createTable("_sys_record_activities")
      .addColumn("id", "uuid", (col) => col.primaryKey().defaultTo(sql`gen_random_uuid()`))
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("record_id", "uuid", (col) => col.notNull())
      .addColumn("company_id", "uuid")
      .addColumn("activity_type_id", "text", (col) => col.notNull())
      .addColumn("activity_type_name", "text", (col) => col.notNull())
      .addColumn("activity_type_label", "text", (col) => col.notNull())
      .addColumn("summary", "text", (col) => col.notNull())
      .addColumn("note", "text")
      .addColumn("due_date", "date", (col) => col.notNull())
      .addColumn("assigned_to", "uuid")
      .addColumn("status", "text", (col) =>
        col
          .notNull()
          .defaultTo("open")
          .check(sql`status IN ('open', 'done', 'cancelled')`),
      )
      .addColumn("done_feedback", "text")
      .addColumn("done_at", "timestamptz")
      .addColumn("done_by", "text")
      .addColumn("created_by", "text")
      .addColumn("created_at", "timestamptz", (col) =>
        col.notNull().defaultTo(sql`clock_timestamp()`),
      )
      .execute();

    await db.schema
      .createIndex("ix_sys_record_activities_model_record_status_due")
      .on("_sys_record_activities")
      .columns(["model_id", "record_id", "status", "due_date"])
      .execute();

    await db.schema
      .createIndex("ix_sys_record_activities_company_assigned_status")
      .on("_sys_record_activities")
      .columns(["company_id", "assigned_to", "status"])
      .execute();

    // Defense-in-depth: sm_app_user must have zero direct privileges on these _sys_* tables.
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_role_capabilities" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_chatter_messages" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_activity_types" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_record_activities" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await db.schema.dropTable("_sys_record_activities").ifExists().execute();
    await db.schema.dropTable("_sys_activity_types").ifExists().execute();
    await db.schema.dropTable("_sys_chatter_messages").ifExists().execute();
    await sql`
      ALTER TABLE "public"."_sys_actions"
      DROP COLUMN IF EXISTS "form_location"
    `.execute(db);
    await db.schema.dropTable("_sys_role_capabilities").ifExists().execute();
  },
};
