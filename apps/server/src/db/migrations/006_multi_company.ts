import { type Kysely, sql } from "kysely";

export const multiCompanyMigration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE TABLE IF NOT EXISTS _sys_companies (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL,
        code text NOT NULL CHECK (code = UPPER(code)),
        is_active boolean NOT NULL DEFAULT true,
        parent_id uuid NULL REFERENCES _sys_companies(id),
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sys_companies_code_upper
      ON _sys_companies (UPPER(code))
    `.execute(db);

    await sql`
      INSERT INTO _sys_companies (name, code, is_active)
      VALUES ('Main Company', 'MAIN', true)
      ON CONFLICT DO NOTHING
    `.execute(db);

    await sql`
      CREATE TABLE IF NOT EXISTS _sys_user_companies (
        user_id uuid NOT NULL REFERENCES _sys_users(id) ON DELETE CASCADE,
        company_id uuid NOT NULL REFERENCES _sys_companies(id) ON DELETE RESTRICT,
        is_default boolean NOT NULL DEFAULT false,
        PRIMARY KEY (user_id, company_id)
      )
    `.execute(db);

    await sql`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sys_user_companies_default
      ON _sys_user_companies (user_id)
      WHERE is_default = true
    `.execute(db);

    await sql`
      INSERT INTO _sys_user_companies (user_id, company_id, is_default)
      SELECT u.id, c.id, true
      FROM _sys_users u
      CROSS JOIN (
        SELECT id FROM _sys_companies WHERE UPPER(code) = 'MAIN' LIMIT 1
      ) c
      WHERE NOT EXISTS (
        SELECT 1 FROM _sys_user_companies uc WHERE uc.user_id = u.id
      )
      ON CONFLICT DO NOTHING
    `.execute(db);

    await sql`
      ALTER TABLE _sys_models
      ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'shared'
      CHECK (scope IN ('shared', 'company'))
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`ALTER TABLE _sys_models DROP COLUMN IF EXISTS scope`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_user_companies`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_companies`.execute(db);
  },
};
