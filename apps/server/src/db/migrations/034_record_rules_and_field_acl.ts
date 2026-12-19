import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const recordRulesAndFieldAclMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await db.schema
      .createTable("_sys_record_rules")
      .addColumn("id", "text", (col) => col.primaryKey())
      .addColumn("app_id", "text", (col) =>
        col.notNull().references("_sys_apps.id").onDelete("cascade"),
      )
      .addColumn("model_id", "text", (col) =>
        col.notNull().references("_sys_models.id").onDelete("cascade"),
      )
      .addColumn("name", "text", (col) => col.notNull())
      .addColumn("description", "text")
      .addColumn("role", "text")
      .addColumn("domain_json", "jsonb", (col) => col.notNull())
      .addColumn("perm_read", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("perm_update", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("perm_delete", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("active", "boolean", (col) => col.notNull().defaultTo(true))
      .addColumn("package_managed", "boolean", (col) => col.notNull().defaultTo(false))
      .addColumn("created_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .addColumn("updated_at", "timestamptz", (col) => col.notNull().defaultTo(sql`now()`))
      .execute();

    await db.schema
      .createIndex("idx_sys_record_rules_model_active")
      .on("_sys_record_rules")
      .columns(["model_id", "active"])
      .execute();

    await db.schema
      .alterTable("_sys_fields")
      .addColumn("readable_roles", "jsonb")
      .addColumn("writable_roles", "jsonb")
      .execute();

    // Narrow SECURITY DEFINER helper so RLS-scoped sm_app_user sessions can read
    // active record rules without granting direct privileges on _sys_record_rules.
    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_list_record_rules"(
        p_model_id text
      ) RETURNS TABLE(
        id text,
        role text,
        domain_json jsonb,
        perm_read boolean,
        perm_update boolean,
        perm_delete boolean,
        active boolean
      )
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        SELECT r.id, r.role, r.domain_json, r.perm_read, r.perm_update, r.perm_delete, r.active
        FROM "public"."_sys_record_rules" r
        WHERE r.model_id = p_model_id
          AND r.active = true
        ORDER BY r.created_at ASC, r.id ASC;
      $$
    `.execute(db);

    await sql`
      DO $$
      BEGIN
        REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_record_rules" FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_list_record_rules"(text) FROM PUBLIC;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_record_rules" FROM "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_list_record_rules"(text) TO "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_list_record_rules"(text)`.execute(db);
    await db.schema
      .alterTable("_sys_fields")
      .dropColumn("readable_roles")
      .dropColumn("writable_roles")
      .execute();
    await db.schema.dropIndex("idx_sys_record_rules_model_active").ifExists().execute();
    await db.schema.dropTable("_sys_record_rules").ifExists().execute();
  },
};
