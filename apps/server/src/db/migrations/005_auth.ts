import { type Kysely, sql } from "kysely";

export const authMigration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE TABLE _sys_users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text NOT NULL UNIQUE CHECK (email = lower(email)),
        display_name text NOT NULL,
        password_hash text NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        last_login_at timestamptz
      )
    `.execute(db);

    await sql`
      CREATE TABLE _sys_user_roles (
        user_id uuid NOT NULL REFERENCES _sys_users(id) ON DELETE CASCADE,
        role text NOT NULL,
        PRIMARY KEY (user_id, role)
      )
    `.execute(db);

    await sql`
      CREATE TABLE _sys_sessions (
        token_hash text PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES _sys_users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        ip text,
        user_agent text
      )
    `.execute(db);

    await sql`
      CREATE INDEX idx_sys_sessions_user_id ON _sys_sessions (user_id)
    `.execute(db);

    await sql`
      CREATE TABLE _sys_login_attempts (
        key text PRIMARY KEY,
        failures integer NOT NULL,
        first_failure_at timestamptz NOT NULL,
        locked_until timestamptz
      )
    `.execute(db);

    await sql`
      CREATE TABLE _sys_auth_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        at timestamptz NOT NULL DEFAULT now(),
        event text NOT NULL,
        user_id uuid,
        email text,
        ip text,
        user_agent text,
        detail jsonb NOT NULL DEFAULT '{}'::jsonb
      )
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS _sys_auth_events`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_login_attempts`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_sessions`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_user_roles`.execute(db);
    await sql`DROP TABLE IF EXISTS _sys_users`.execute(db);
  },
};
