import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Narrow SECURITY DEFINER helper for inserting `message_kind = 'system'` rows
 * into `_sys_chatter_messages` from RLS-scoped script/action transactions
 * (immutable ledger reversals and document conversions).
 *
 * `_sys_chatter_messages` keeps ZERO direct privileges for `sm_app_user`.
 */
export const rlsChatterSystemHelperMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_insert_chatter_system"(
        p_id uuid,
        p_app_id text,
        p_model_id text,
        p_record_id uuid,
        p_company_id uuid,
        p_author_id text,
        p_body text
      ) RETURNS uuid
      LANGUAGE sql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $$
        INSERT INTO "public"."_sys_chatter_messages" (
          id,
          app_id,
          model_id,
          record_id,
          company_id,
          author_id,
          body,
          mentions,
          message_kind
        )
        VALUES (
          p_id,
          p_app_id,
          p_model_id,
          p_record_id,
          p_company_id,
          p_author_id,
          p_body,
          '[]'::jsonb,
          'system'
        )
        RETURNING id;
      $$
    `.execute(db);

    await sql`
      DO $$
      BEGIN
        REVOKE ALL ON FUNCTION "public"."sm_hook_insert_chatter_system"(uuid, text, text, uuid, uuid, text, text) FROM PUBLIC;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_chatter_system"(uuid, text, text, uuid, uuid, text, text) TO "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_insert_chatter_system"(uuid, text, text, uuid, uuid, text, text)`.execute(
      db,
    );
  },
};
