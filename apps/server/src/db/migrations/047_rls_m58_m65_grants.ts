import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

/**
 * Narrow SECURITY DEFINER helper & least-privilege sm_app_user grants for M58–M65
 * tables accessed inside RLS-scoped script/action transactions.
 *
 * - `_sys_chatter_messages` keeps ZERO direct privileges for `sm_app_user`.
 * - `_sys_portal_links` excludes `token_hash` and `decision_ip` from SELECT.
 * - Immutable/traceability tables (`_sys_record_reversals`, `_sys_doc_links`,
 *   `_sys_doc_line_links`) receive SELECT, INSERT only (no UPDATE/DELETE).
 * - Admin/background tables (`_sys_automations`, `_sys_automation_runs`,
 *   `_sys_custom_views`) are not called from `sm_app_user` and keep zero privileges.
 */
export const rlsM58M65GrantsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE OR REPLACE FUNCTION "public"."sm_hook_insert_chatter_email"(
        p_id uuid,
        p_app_id text,
        p_model_id text,
        p_record_id uuid,
        p_company_id uuid,
        p_author_id text,
        p_body text,
        p_email_meta jsonb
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
          message_kind,
          email_meta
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
          'email',
          p_email_meta
        )
        RETURNING id;
      $$
    `.execute(db);

    await sql`
      DO $$
      BEGIN
        REVOKE ALL ON FUNCTION "public"."sm_hook_insert_chatter_email"(uuid, text, text, uuid, uuid, text, text, jsonb) FROM PUBLIC;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_chatter_email"(uuid, text, text, uuid, uuid, text, text, jsonb) TO "sm_app_user";

          -- Read-only configuration/metadata tables used by SDK handlers
          GRANT SELECT ON TABLE "public"."_sys_email_templates" TO "sm_app_user";
          GRANT SELECT ON TABLE "public"."_sys_currencies" TO "sm_app_user";
          GRANT SELECT ON TABLE "public"."_sys_exchange_rates" TO "sm_app_user";
          GRANT SELECT ON TABLE "public"."_sys_doc_conversions" TO "sm_app_user";

          -- Append-only ledger & document traceability tables
          GRANT SELECT, INSERT ON TABLE "public"."_sys_record_reversals" TO "sm_app_user";
          GRANT SELECT, INSERT ON TABLE "public"."_sys_doc_links" TO "sm_app_user";
          GRANT SELECT, INSERT ON TABLE "public"."_sys_doc_line_links" TO "sm_app_user";

          -- Portal links: INSERT + column-restricted SELECT (never expose token_hash or decision_ip)
          GRANT INSERT ON TABLE "public"."_sys_portal_links" TO "sm_app_user";
          GRANT SELECT (
            "id",
            "token_prefix",
            "app_id",
            "model_id",
            "record_id",
            "company_id",
            "print_template_name",
            "lang",
            "expires_at",
            "revoked_at",
            "allow_action",
            "approve_transition",
            "reject_transition",
            "decision",
            "signer_name",
            "decision_comment",
            "decided_at",
            "view_count",
            "last_viewed_at",
            "created_by",
            "created_at"
          ) ON TABLE "public"."_sys_portal_links" TO "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_email_templates" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_currencies" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_exchange_rates" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_doc_conversions" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_record_reversals" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_doc_links" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_doc_line_links" FROM "sm_app_user";
          REVOKE ALL PRIVILEGES ON TABLE "public"."_sys_portal_links" FROM "sm_app_user";
        END IF;
      END
      $$;
    `.execute(db);
    await sql`DROP FUNCTION IF EXISTS "public"."sm_hook_insert_chatter_email"(uuid, text, text, uuid, uuid, text, text, jsonb)`.execute(
      db,
    );
  },
};
