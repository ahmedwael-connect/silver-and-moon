import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";
import { ensureAppUserGrants } from "./024_rls_and_composite_fks.js";

export const o2mAndM2mRelationsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_fields"
      DROP CONSTRAINT IF EXISTS "chk_sys_fields_type"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_fields"
      ADD CONSTRAINT "chk_sys_fields_type"
      CHECK ("type" IN (
        'text', 'number', 'decimal', 'boolean', 'date', 'datetime',
        'select', 'many_to_one', 'one_to_many', 'many_to_many'
      ))
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT 'many_to_one'
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD COLUMN IF NOT EXISTS "inverse_field_id" text NULL REFERENCES "public"."_sys_fields"("id") ON DELETE RESTRICT
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD COLUMN IF NOT EXISTS "junction_table" text NULL
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      DROP CONSTRAINT IF EXISTS "chk_sys_relations_on_delete"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD CONSTRAINT "chk_sys_relations_on_delete"
      CHECK ("on_delete" IN ('restrict', 'set_null', 'cascade'))
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      DROP CONSTRAINT IF EXISTS "chk_sys_relations_kind"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD CONSTRAINT "chk_sys_relations_kind"
      CHECK ("kind" IN ('many_to_one', 'one_to_many', 'many_to_many'))
    `.execute(db);

    await ensureAppUserGrants(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`
      ALTER TABLE "public"."_sys_relations"
      DROP CONSTRAINT IF EXISTS "chk_sys_relations_kind"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      DROP CONSTRAINT IF EXISTS "chk_sys_relations_on_delete"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      ADD CONSTRAINT "chk_sys_relations_on_delete"
      CHECK ("on_delete" IN ('restrict', 'set_null'))
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_relations"
      DROP COLUMN IF EXISTS "junction_table",
      DROP COLUMN IF EXISTS "inverse_field_id",
      DROP COLUMN IF EXISTS "kind"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_fields"
      DROP CONSTRAINT IF EXISTS "chk_sys_fields_type"
    `.execute(db);

    await sql`
      ALTER TABLE "public"."_sys_fields"
      ADD CONSTRAINT "chk_sys_fields_type"
      CHECK ("type" IN (
        'text', 'number', 'decimal', 'boolean', 'date', 'datetime', 'select', 'many_to_one'
      ))
    `.execute(db);
  },
};
