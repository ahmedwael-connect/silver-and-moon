import { type Kysely, sql } from "kysely";

export const permissionsMigration = {
  async up(db: Kysely<unknown>): Promise<void> {
    await sql`
      CREATE TABLE _sys_permissions (
        role text NOT NULL,
        model_id text NOT NULL REFERENCES _sys_models(id) ON DELETE CASCADE,
        can_read boolean NOT NULL DEFAULT false,
        can_create boolean NOT NULL DEFAULT false,
        can_update boolean NOT NULL DEFAULT false,
        can_delete boolean NOT NULL DEFAULT false,
        PRIMARY KEY (role, model_id)
      )
    `.execute(db);
  },

  async down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS _sys_permissions`.execute(db);
  },
};
