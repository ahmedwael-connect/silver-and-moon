import { sql, type Kysely } from "kysely";
import type { Migration } from "kysely/migration";

export const searchExtensionsMigration: Migration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`CREATE EXTENSION IF NOT EXISTS pg_trgm`.execute(db);
    await sql`CREATE EXTENSION IF NOT EXISTS unaccent`.execute(db);
    await sql`
      CREATE OR REPLACE FUNCTION public.sm_normalize_search(input text)
      RETURNS text
      LANGUAGE sql
      IMMUTABLE
      STRICT
      AS $$
        SELECT btrim(
          regexp_replace(
            translate(
              regexp_replace(
                lower(public.unaccent('public.unaccent'::regdictionary, input)),
                U&'[\\064B-\\065F\\0670\\0640]',
                '',
                'g'
              ),
              'أإآٱةىؤئ',
              'ااااهيوي'
            ),
            '\\s+',
            ' ',
            'g'
          )
        );
      $$
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP FUNCTION IF EXISTS public.sm_normalize_search(text)`.execute(db);
  },
};
