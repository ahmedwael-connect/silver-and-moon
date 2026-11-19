import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("migration 005_auth (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("creates auth tables, lowercase-email CHECK, session user index, and cascades user deletion", async () => {
    const tablesRes = await sql<{ tablename: string }>`
      SELECT tablename FROM pg_tables
      WHERE schemaname = 'public' AND tablename LIKE '_sys_%'
    `.execute(db);
    const tables = tablesRes.rows.map((r) => r.tablename);
    expect(tables).toEqual(
      expect.arrayContaining([
        "_sys_users",
        "_sys_user_roles",
        "_sys_sessions",
        "_sys_login_attempts",
        "_sys_auth_events",
      ]),
    );

    const idxRes = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = '_sys_sessions'
    `.execute(db);
    expect(idxRes.rows.map((r) => r.indexname)).toContain("idx_sys_sessions_user_id");

    // Lowercase email CHECK rejects mixed-case
    await expect(
      db
        .insertInto("_sys_users")
        .values({
          email: "Mixed@Example.com",
          display_name: "Mixed",
          password_hash: "scrypt$1024$8$1$aa$bb",
        })
        .execute(),
    ).rejects.toThrow();

    // Cascade delete removes _sys_user_roles and _sys_sessions
    const user = await db
      .insertInto("_sys_users")
      .values({
        email: "alice@example.com",
        display_name: "Alice",
        password_hash: "scrypt$1024$8$1$aa$bb",
      })
      .returning("id")
      .executeTakeFirstOrThrow();

    await db.insertInto("_sys_user_roles").values({ user_id: user.id, role: "admin" }).execute();
    await db
      .insertInto("_sys_sessions")
      .values({
        token_hash: "hash_123",
        user_id: user.id,
        expires_at: new Date(Date.now() + 3600_000),
        ip: "127.0.0.1",
        user_agent: "vitest",
      })
      .execute();

    await db.deleteFrom("_sys_users").where("id", "=", user.id).execute();

    const roles = await db
      .selectFrom("_sys_user_roles")
      .selectAll()
      .where("user_id", "=", user.id)
      .execute();
    const sessions = await db
      .selectFrom("_sys_sessions")
      .selectAll()
      .where("user_id", "=", user.id)
      .execute();

    expect(roles).toEqual([]);
    expect(sessions).toEqual([]);
  });
});
