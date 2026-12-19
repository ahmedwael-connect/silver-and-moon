import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const rlsHookHelpersMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_get_setting_value"(
        p_app_id text,
        p_company_id uuid,
        p_key text,
        p_model_slug text
      ) RETURNS jsonb
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
      DECLARE
        v_model_id text := NULL;
        v_def_id text;
        v_default jsonb;
        v_val jsonb;
      BEGIN
        IF p_model_slug IS NOT NULL AND p_model_slug <> '' THEN
          SELECT m.id INTO v_model_id
          FROM "public"."_sys_models" m
          WHERE m.app_id = p_app_id
            AND m.api_name = p_model_slug
            AND m.status <> 'archived'
          LIMIT 1;
          IF v_model_id IS NULL THEN
            RETURN NULL;
          END IF;
        END IF;

        SELECT d.id, d.default_value_json INTO v_def_id, v_default
        FROM "public"."_sys_setting_definitions" d
        WHERE d.app_id = p_app_id
          AND d.key = p_key
          AND ((v_model_id IS NULL AND d.model_id IS NULL) OR d.model_id = v_model_id)
        LIMIT 1;

        IF v_def_id IS NULL THEN
          RETURN NULL;
        END IF;

        IF p_company_id IS NOT NULL THEN
          SELECT v.value_json INTO v_val
          FROM "public"."_sys_setting_values" v
          WHERE v.definition_id = v_def_id AND v.company_id = p_company_id
          LIMIT 1;
          IF FOUND THEN
            RETURN v_val;
          END IF;
        END IF;

        SELECT v.value_json INTO v_val
        FROM "public"."_sys_setting_values" v
        WHERE v.definition_id = v_def_id AND v.company_id IS NULL
        LIMIT 1;
        IF FOUND THEN
          RETURN v_val;
        END IF;

        RETURN v_default;
      END;
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_resolve_user_labels"(
        p_user_ids uuid[],
        p_company_id uuid
      ) RETURNS TABLE(id uuid, display_name text, email text)
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        SELECT u.id, u.display_name, u.email
        FROM "public"."_sys_users" u
        WHERE u.id = ANY(p_user_ids)
          AND u.is_active = true
          AND (
            p_company_id IS NULL
            OR EXISTS (
              SELECT 1
              FROM "public"."_sys_user_companies" uc
              WHERE uc.user_id = u.id AND uc.company_id = p_company_id
            )
          );
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_insert_chatter_note"(
        p_app_id text,
        p_model_id text,
        p_record_id uuid,
        p_company_id uuid,
        p_author_id text,
        p_body text,
        p_mentions jsonb
      ) RETURNS TABLE(
        id uuid,
        app_id text,
        model_id text,
        record_id uuid,
        company_id uuid,
        author_id text,
        body text,
        mentions jsonb,
        created_at timestamptz
      )
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        INSERT INTO "public"."_sys_chatter_messages" (
          app_id,
          model_id,
          record_id,
          company_id,
          author_id,
          body,
          mentions
        )
        VALUES (
          p_app_id,
          p_model_id,
          p_record_id,
          p_company_id,
          p_author_id,
          p_body,
          COALESCE(p_mentions, '[]'::jsonb)
        )
        RETURNING id, app_id, model_id, record_id, company_id, author_id, body, mentions, created_at;
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_list_activity_types"(
        p_model_id text
      ) RETURNS SETOF "public"."_sys_activity_types"
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        SELECT *
        FROM "public"."_sys_activity_types"
        WHERE model_id = p_model_id
        ORDER BY position ASC, created_at ASC;
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_insert_record_activity"(
        p_app_id text,
        p_model_id text,
        p_record_id uuid,
        p_company_id uuid,
        p_activity_type_id text,
        p_activity_type_name text,
        p_activity_type_label text,
        p_summary text,
        p_note text,
        p_due_date date,
        p_assigned_to uuid,
        p_created_by text
      ) RETURNS SETOF "public"."_sys_record_activities"
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        INSERT INTO "public"."_sys_record_activities" (
          app_id,
          model_id,
          record_id,
          company_id,
          activity_type_id,
          activity_type_name,
          activity_type_label,
          summary,
          note,
          due_date,
          assigned_to,
          status,
          created_by
        )
        VALUES (
          p_app_id,
          p_model_id,
          p_record_id,
          p_company_id,
          p_activity_type_id,
          p_activity_type_name,
          p_activity_type_label,
          p_summary,
          p_note,
          p_due_date,
          p_assigned_to,
          'open',
          p_created_by
        )
        RETURNING *;
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_get_record_activity"(
        p_activity_id uuid,
        p_model_id text,
        p_record_id uuid,
        p_company_id uuid
      ) RETURNS SETOF "public"."_sys_record_activities"
      LANGUAGE sql
      STABLE
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        SELECT *
        FROM "public"."_sys_record_activities"
        WHERE id = p_activity_id
          AND model_id = p_model_id
          AND record_id = p_record_id
          AND (p_company_id IS NULL OR company_id = p_company_id);
      $$
    `.execute(db);

    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_complete_record_activity"(
        p_activity_id uuid,
        p_feedback text,
        p_done_at timestamptz,
        p_done_by text
      ) RETURNS SETOF "public"."_sys_record_activities"
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        UPDATE "public"."_sys_record_activities"
        SET status = 'done',
            done_feedback = p_feedback,
            done_at = p_done_at,
            done_by = p_done_by
        WHERE id = p_activity_id
        RETURNING *;
      $$
    `.execute(db);

    await sql`
      DO $$
      BEGIN
        REVOKE ALL ON FUNCTION "public"."sm_hook_get_setting_value"(text, uuid, text, text) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_resolve_user_labels"(uuid[], uuid) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_insert_chatter_note"(text, text, uuid, uuid, text, text, jsonb) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_list_activity_types"(text) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_insert_record_activity"(text, text, uuid, uuid, text, text, text, text, text, date, uuid, text) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_get_record_activity"(uuid, text, uuid, uuid) FROM PUBLIC;
        REVOKE ALL ON FUNCTION "public"."sm_hook_complete_record_activity"(uuid, text, timestamptz, text) FROM PUBLIC;

        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_get_setting_value"(text, uuid, text, text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_resolve_user_labels"(uuid[], uuid) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_chatter_note"(text, text, uuid, uuid, text, text, jsonb) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_list_activity_types"(text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_record_activity"(text, text, uuid, uuid, text, text, text, text, text, date, uuid, text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_get_record_activity"(uuid, text, uuid, uuid) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_complete_record_activity"(uuid, text, timestamptz, text) TO "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_complete_record_activity"(uuid, text, timestamptz, text)`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_get_record_activity"(uuid, text, uuid, uuid)`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_insert_record_activity"(text, text, uuid, uuid, text, text, text, text, text, date, uuid, text)`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_list_activity_types"(text)`.execute(db);
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_insert_chatter_note"(text, text, uuid, uuid, text, text, jsonb)`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_resolve_user_labels"(uuid[], uuid)`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_get_setting_value"(text, uuid, text, text)`.execute(
      db,
    );
  },
};
