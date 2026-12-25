import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

const READ_ONLY_SYS_TABLES = [
  "_sys_apps",
  "_sys_models",
  "_sys_fields",
  "_sys_relations",
  "_sys_permissions",
  "_sys_companies",
  "_sys_user_companies",
  "_sys_user_roles",
  "_sys_rules",
  "_sys_scripts",
  "_sys_script_versions",
  "_sys_workflows",
  "_sys_actions",
  "_sys_wizards",
  "_sys_print_templates",
  "_sys_indexes",
  "_sys_sequences",
] as const;

export async function ensureAppUserGrants<DB>(db: Kysely<DB>): Promise<void> {
  // Serialize cluster-global role creation/alteration across parallel test DBs.
  await sql`SELECT pg_advisory_lock(7357024)`.execute(db);
  try {
    // 1. Create least-privilege runtime role idempotently (safe for Testcontainers template DBs).
    await sql`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sm_app_user') THEN
        CREATE ROLE "sm_app_user" NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOLOGIN;
      ELSIF EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'sm_app_user'
          AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolbypassrls)
      ) THEN
        ALTER ROLE "sm_app_user" WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      END IF;
    END
    $$;
  `.execute(db);

    await sql`GRANT "sm_app_user" TO CURRENT_USER`.execute(db);

    // 2. Grant least-privilege schema and _sys_* table permissions.
    await sql`GRANT USAGE ON SCHEMA "public" TO "sm_app_user"`.execute(db);

    for (const table of READ_ONLY_SYS_TABLES) {
      await sql`GRANT SELECT ON TABLE ${sql.id("public")}.${sql.id(table)} TO "sm_app_user"`.execute(
        db,
      );
    }

    // Column-restricted SELECT on _sys_users (never expose password_hash) and _sys_webhooks (never expose signing_secret).
    await sql`GRANT SELECT ("id", "is_active") ON TABLE "public"."_sys_users" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT ("id", "app_id", "model_id", "events", "enabled") ON TABLE "public"."_sys_webhooks" TO "sm_app_user"`.execute(
      db,
    );

    // Runtime write tables touched inside data-engine / scripting / sequence / notification / job transactions.
    await sql`GRANT SELECT, INSERT, DELETE ON TABLE "public"."_sys_record_archives" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT, INSERT ON TABLE "public"."_sys_record_history" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT, INSERT, UPDATE ON TABLE "public"."_sys_sequence_counters" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT, INSERT ON TABLE "public"."_sys_script_logs" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT, INSERT ON TABLE "public"."_sys_notifications" TO "sm_app_user"`.execute(
      db,
    );
    await sql`GRANT SELECT, INSERT ON TABLE "public"."_sys_jobs" TO "sm_app_user"`.execute(db);
    await sql`GRANT SELECT, UPDATE ON TABLE "public"."_sys_attachments" TO "sm_app_user"`.execute(
      db,
    );

    // 3. Grant USAGE on existing a_* schemas and DML on existing m_* tables.
    const appRows = await sql<{ id: string }>`
    SELECT a.id
    FROM public._sys_apps a
    INNER JOIN information_schema.schemata s
      ON s.schema_name = ('a_' || a.id)
  `.execute(db);

    for (const app of appRows.rows) {
      const schemaIdent = sql.id(`a_${app.id}`);
      await sql`GRANT USAGE ON SCHEMA ${schemaIdent} TO "sm_app_user"`.execute(db);
    }

    const modelRows = await sql<{
      id: string;
      app_id: string;
    }>`
    SELECT m.id, m.app_id
    FROM public._sys_models m
    INNER JOIN pg_tables t
      ON t.schemaname = ('a_' || m.app_id)
     AND t.tablename = ('m_' || m.id)
  `.execute(db);

    for (const model of modelRows.rows) {
      const qualified = sql`${sql.id(`a_${model.app_id}`)}.${sql.id(`m_${model.id}`)}`;
      await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${qualified} TO "sm_app_user"`.execute(
        db,
      );
    }

    // 4. Grant DML on existing j_* junction tables in a_* schemas.
    const junctionRows = await sql<{
      schemaname: string;
      tablename: string;
    }>`
    SELECT t.schemaname, t.tablename
    FROM pg_tables t
    INNER JOIN public._sys_apps a
      ON t.schemaname = ('a_' || a.id)
    WHERE t.tablename LIKE 'j\\_%' ESCAPE '\\'
  `.execute(db);

    for (const junc of junctionRows.rows) {
      const qualified = sql`${sql.id(junc.schemaname)}.${sql.id(junc.tablename)}`;
      await sql`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${qualified} TO "sm_app_user"`.execute(
        db,
      );
    }

    // 5. Re-ensure EXECUTE on narrow SECURITY DEFINER hook helpers if migration 033 has run.
    await sql`
      DO $$
      BEGIN
        IF to_regprocedure('public.sm_hook_get_setting_value(text,uuid,text,text)') IS NOT NULL THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_get_setting_value"(text, uuid, text, text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_resolve_user_labels"(uuid[], uuid) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_chatter_note"(text, text, uuid, uuid, text, text, jsonb) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_list_activity_types"(text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_record_activity"(text, text, uuid, uuid, text, text, text, text, text, date, uuid, text) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_get_record_activity"(uuid, text, uuid, uuid) TO "sm_app_user";
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_complete_record_activity"(uuid, text, timestamptz, text) TO "sm_app_user";
        END IF;
        IF to_regprocedure('public.sm_hook_list_record_rules(text)') IS NOT NULL THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_list_record_rules"(text) TO "sm_app_user";
        END IF;
        IF to_regprocedure('public.sm_hook_insert_chatter_email(uuid,text,text,uuid,uuid,text,text,jsonb)') IS NOT NULL THEN
          GRANT EXECUTE ON FUNCTION "public"."sm_hook_insert_chatter_email"(uuid, text, text, uuid, uuid, text, text, jsonb) TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_email_templates') IS NOT NULL THEN
          GRANT SELECT ON TABLE "public"."_sys_email_templates" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_currencies') IS NOT NULL THEN
          GRANT SELECT ON TABLE "public"."_sys_currencies" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_exchange_rates') IS NOT NULL THEN
          GRANT SELECT ON TABLE "public"."_sys_exchange_rates" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_doc_conversions') IS NOT NULL THEN
          GRANT SELECT ON TABLE "public"."_sys_doc_conversions" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_record_reversals') IS NOT NULL THEN
          GRANT SELECT, INSERT ON TABLE "public"."_sys_record_reversals" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_doc_links') IS NOT NULL THEN
          GRANT SELECT, INSERT ON TABLE "public"."_sys_doc_links" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_doc_line_links') IS NOT NULL THEN
          GRANT SELECT, INSERT ON TABLE "public"."_sys_doc_line_links" TO "sm_app_user";
        END IF;
        IF to_regclass('public._sys_portal_links') IS NOT NULL THEN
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
  } finally {
    await sql`SELECT pg_advisory_unlock(7357024)`.execute(db);
  }
}

export const rlsAndCompositeFksMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await ensureAppUserGrants(db);

    const modelRows = await sql<{
      id: string;
      app_id: string;
      scope: string;
    }>`
      SELECT m.id, m.app_id, m.scope
      FROM public._sys_models m
      INNER JOIN pg_tables t
        ON t.schemaname = ('a_' || m.app_id)
       AND t.tablename = ('m_' || m.id)
    `.execute(db);

    for (const model of modelRows.rows) {
      const schemaName = `a_${model.app_id}`;
      const tableName = `m_${model.id}`;
      const qualified = sql`${sql.id(schemaName)}.${sql.id(tableName)}`;

      if (model.scope === "company") {
        const uqCidName = `uq_cid_${model.id}`;
        await sql`
          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1
              FROM pg_constraint c
              INNER JOIN pg_class rel ON rel.oid = c.conrelid
              INNER JOIN pg_namespace ns ON ns.oid = rel.relnamespace
              WHERE ns.nspname = ${schemaName}
                AND rel.relname = ${tableName}
                AND c.conname = ${uqCidName}
            ) THEN
              EXECUTE format(
                'ALTER TABLE %I.%I ADD CONSTRAINT %I UNIQUE ("company_id", "id")',
                ${schemaName},
                ${tableName},
                ${uqCidName}
              );
            END IF;
          END
          $$;
        `.execute(db);

        await sql`ALTER TABLE ${qualified} ENABLE ROW LEVEL SECURITY`.execute(db);
        await sql`ALTER TABLE ${qualified} FORCE ROW LEVEL SECURITY`.execute(db);

        await sql`
          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1
              FROM pg_policies
              WHERE schemaname = ${schemaName}
                AND tablename = ${tableName}
                AND policyname = 'sm_company_isolation'
            ) THEN
              EXECUTE format(
                'CREATE POLICY "sm_company_isolation" ON %I.%I USING ("company_id" = NULLIF(current_setting(''app.current_company_id'', true), '''')::uuid) WITH CHECK ("company_id" = NULLIF(current_setting(''app.current_company_id'', true), '''')::uuid)',
                ${schemaName},
                ${tableName}
              );
            END IF;
          END
          $$;
        `.execute(db);
      }
    }

    // 4. Backfill composite FKs for existing company -> company many_to_one relations.
    const relationRows = await sql<{
      field_id: string;
      source_app_id: string;
      source_model_id: string;
      target_app_id: string;
      target_model_id: string;
      on_delete: string;
    }>`
      SELECT
        r.field_id,
        sm.app_id AS source_app_id,
        sm.id AS source_model_id,
        tm.app_id AS target_app_id,
        tm.id AS target_model_id,
        r.on_delete
      FROM public._sys_relations r
      INNER JOIN public._sys_fields f ON f.id = r.field_id
      INNER JOIN public._sys_models sm ON sm.id = f.model_id
      INNER JOIN public._sys_models tm ON tm.id = r.target_model_id
      INNER JOIN pg_tables st
        ON st.schemaname = ('a_' || sm.app_id)
       AND st.tablename = ('m_' || sm.id)
      INNER JOIN pg_tables tt
        ON tt.schemaname = ('a_' || tm.app_id)
       AND tt.tablename = ('m_' || tm.id)
      WHERE sm.scope = 'company'
        AND tm.scope = 'company'
        AND f.status = 'active'
    `.execute(db);

    for (const rel of relationRows.rows) {
      const sourceQualified = sql`${sql.id(`a_${rel.source_app_id}`)}.${sql.id(`m_${rel.source_model_id}`)}`;
      const targetQualified = sql`${sql.id(`a_${rel.target_app_id}`)}.${sql.id(`m_${rel.target_model_id}`)}`;
      const fkName = `fk_${rel.field_id}`;
      const colName = `f_${rel.field_id}`;

      await sql`ALTER TABLE ${sourceQualified} DROP CONSTRAINT IF EXISTS ${sql.id(fkName)}`.execute(
        db,
      );

      if (rel.on_delete === "set_null") {
        await sql`
          ALTER TABLE ${sourceQualified}
          ADD CONSTRAINT ${sql.id(fkName)}
          FOREIGN KEY (${sql.id("company_id")}, ${sql.id(colName)})
          REFERENCES ${targetQualified} (${sql.id("company_id")}, ${sql.id("id")})
          ON DELETE SET NULL (${sql.id(colName)})
        `.execute(db);
      } else {
        await sql`
          ALTER TABLE ${sourceQualified}
          ADD CONSTRAINT ${sql.id(fkName)}
          FOREIGN KEY (${sql.id("company_id")}, ${sql.id(colName)})
          REFERENCES ${targetQualified} (${sql.id("company_id")}, ${sql.id("id")})
          ON DELETE RESTRICT
        `.execute(db);
      }
    }
  },

  async down(db: Kysely<unknown>): Promise<void> {
    const modelRows = await sql<{
      id: string;
      app_id: string;
      scope: string;
    }>`
      SELECT m.id, m.app_id, m.scope
      FROM public._sys_models m
      INNER JOIN pg_tables t
        ON t.schemaname = ('a_' || m.app_id)
       AND t.tablename = ('m_' || m.id)
    `.execute(db);

    for (const model of modelRows.rows) {
      const qualified = sql`${sql.id(`a_${model.app_id}`)}.${sql.id(`m_${model.id}`)}`;
      if (model.scope === "company") {
        await sql`DROP POLICY IF EXISTS "sm_company_isolation" ON ${qualified}`.execute(db);
        await sql`ALTER TABLE ${qualified} NO FORCE ROW LEVEL SECURITY`.execute(db);
        await sql`ALTER TABLE ${qualified} DISABLE ROW LEVEL SECURITY`.execute(db);
        await sql`ALTER TABLE ${qualified} DROP CONSTRAINT IF EXISTS ${sql.id(`uq_cid_${model.id}`)}`.execute(
          db,
        );
      }
      await sql`REVOKE ALL PRIVILEGES ON TABLE ${qualified} FROM "sm_app_user"`.execute(db);
    }

    await sql`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA "public" FROM "sm_app_user"`.execute(
      db,
    );
    await sql`REVOKE USAGE ON SCHEMA "public" FROM "sm_app_user"`.execute(db);
  },
};
