import { TEST_DEV_TOKEN } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { hashSessionToken, SessionService } from "../src/auth/sessions.js";
import { UserService } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Sessions, AuthProvider & Production Guard (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let users: UserService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    users = new UserService(db, 1024);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("A04: raw session token appears in no _sys_* table, only sha256 hash", async () => {
    const user = await users.createUser({
      email: "a04@example.com",
      displayName: "A04",
      password: "a04-password-1234",
      roles: ["reader"],
    });
    const sessions = new SessionService(db);
    const created = await sessions.createSession(user.id, { ip: "127.0.0.1", userAgent: "test" });

    const rows = await db
      .selectFrom("_sys_sessions")
      .selectAll()
      .where("user_id", "=", user.id)
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.token_hash).toBe(hashSessionToken(created.token));
    expect(JSON.stringify(rows)).not.toContain(created.token);
  });

  it("A08 & A09: cookie and bearer session both work on /me, and bearer wins when both are sent", async () => {
    const u1 = await users.createUser({
      email: "a08-cookie@example.com",
      displayName: "Cookie User",
      password: "cookie-password-1234",
      roles: ["reader"],
    });
    const u2 = await users.createUser({
      email: "a09-bearer@example.com",
      displayName: "Bearer User",
      password: "bearer-password-1234",
      roles: ["admin"],
    });
    const sessions = new SessionService(db);
    const s1 = await sessions.createSession(u1.id);
    const s2 = await sessions.createSession(u2.id);

    const app = await buildApp({
      db,
      enableDevAuth: false,
      logLevel: "silent",
      sessionService: sessions,
    });

    const viaCookie = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: `erp_session=${s1.token}` },
    });
    expect(viaCookie.statusCode).toBe(200);
    expect(viaCookie.json()).toMatchObject({ id: u1.id, email: u1.email, roles: ["reader"] });

    const viaBearer = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${s2.token}` },
    });
    expect(viaBearer.statusCode).toBe(200);
    expect(viaBearer.json()).toMatchObject({ id: u2.id, email: u2.email, roles: ["admin"] });

    // Both sent -> bearer wins
    const both = await app.inject({
      method: "GET",
      url: "/me",
      headers: {
        cookie: `erp_session=${s1.token}`,
        authorization: `Bearer ${s2.token}`,
      },
    });
    expect(both.statusCode).toBe(200);
    expect(both.json()).toMatchObject({ id: u2.id });

    await app.close();
  });

  it("A11: idle expiry rejects after 12h idle using injected clock", async () => {
    const user = await users.createUser({
      email: "a11@example.com",
      displayName: "A11",
      password: "a11-password-1234",
      roles: ["reader"],
    });
    let currentTime = new Date("2026-11-19T00:00:00Z");
    const sessions = new SessionService(db, { now: () => currentTime });
    const s = await sessions.createSession(user.id);

    expect(await sessions.lookupSession(s.token)).not.toBeNull();

    // Advance 12h + 1s without activity
    currentTime = new Date(currentTime.getTime() + 12 * 3600 * 1000 + 1000);
    expect(await sessions.lookupSession(s.token)).toBeNull();
  });

  it("A12: absolute expiry rejects after 14 days even when active", async () => {
    const user = await users.createUser({
      email: "a12@example.com",
      displayName: "A12",
      password: "a12-password-1234",
      roles: ["reader"],
    });
    let currentTime = new Date("2026-11-01T00:00:00Z");
    const sessions = new SessionService(db, { now: () => currentTime });
    const s = await sessions.createSession(user.id);

    // Keep touching every 6h for 13 days
    for (let i = 1; i <= 50; i++) {
      currentTime = new Date(currentTime.getTime() + 6 * 3600 * 1000);
      if (currentTime.getTime() < new Date("2026-11-15T00:00:00Z").getTime()) {
        expect(await sessions.lookupSession(s.token)).not.toBeNull();
      }
    }

    currentTime = new Date("2026-11-15T00:00:01Z");
    expect(await sessions.lookupSession(s.token)).toBeNull();
  });

  it("A13: sliding touch updates last_used_at at most once per minute", async () => {
    const user = await users.createUser({
      email: "a13@example.com",
      displayName: "A13",
      password: "a13-password-1234",
      roles: ["reader"],
    });
    let currentTime = new Date("2026-11-19T01:00:00Z");
    const sessions = new SessionService(db, { now: () => currentTime });
    const s = await sessions.createSession(user.id);

    currentTime = new Date("2026-11-19T01:00:30Z");
    await sessions.lookupSession(s.token);
    const row30s = await db
      .selectFrom("_sys_sessions")
      .select("last_used_at")
      .where("token_hash", "=", s.tokenHash)
      .executeTakeFirstOrThrow();
    expect(row30s.last_used_at.toISOString()).toBe("2026-11-19T01:00:00.000Z");

    currentTime = new Date("2026-11-19T01:01:05Z");
    await sessions.lookupSession(s.token);
    const row65s = await db
      .selectFrom("_sys_sessions")
      .select("last_used_at")
      .where("token_hash", "=", s.tokenHash)
      .executeTakeFirstOrThrow();
    expect(row65s.last_used_at.toISOString()).toBe("2026-11-19T01:01:05.000Z");
  });

  it("A14: role change takes effect on the next request with the same session", async () => {
    const user = await users.createUser({
      email: "a14@example.com",
      displayName: "A14",
      password: "a14-password-1234",
      roles: ["admin"],
    });
    const sessions = new SessionService(db);
    const s = await sessions.createSession(user.id);
    const app = await buildApp({
      db,
      enableDevAuth: false,
      logLevel: "silent",
      sessionService: sessions,
    });

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/meta/apps",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(200);

    // Add another admin first so A14 user can be demoted
    await users.createUser({
      email: "a14-backup@example.com",
      displayName: "Backup",
      password: "backup-password-1234",
      roles: ["admin"],
    });
    await users.updateUser(user.id, { roles: ["reader"] });

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/meta/apps",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(403);

    await app.close();
  });

  it("A23: production guard refuses ENABLE_DEV_AUTH=true, missing APP_ORIGIN, or low SCRYPT_N; dev tokens rejected when dev auth off", async () => {
    const baseProd = {
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://erp:erp@localhost:5432/erp",
      APP_ORIGIN: "https://erp.example.com",
    };

    expect(() => loadConfig({ ...baseProd, ENABLE_DEV_AUTH: "true" })).toThrow(/ENABLE_DEV_AUTH/);
    expect(() =>
      loadConfig({ NODE_ENV: "production", DATABASE_URL: baseProd.DATABASE_URL }),
    ).toThrow(/APP_ORIGIN/);
    expect(() => loadConfig({ ...baseProd, SCRYPT_N: "1024" })).toThrow(/SCRYPT_N/);
    expect(() => loadConfig(baseProd)).not.toThrow();

    const app = await buildApp({
      db,
      enableDevAuth: false,
      devApiToken: TEST_DEV_TOKEN,
      logLevel: "silent",
    });
    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${TEST_DEV_TOKEN}` },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("A27: orphaned session returns 401, not 500", async () => {
    const app = await buildApp({ db, enableDevAuth: false, logLevel: "silent" });
    // Even if user row were missing, lookup returns null -> 401
    await sql`INSERT INTO _sys_users (id, email, display_name, password_hash) VALUES ('00000000-0000-4000-8000-000000000077', 'orphan@example.com', 'Orphan', 'scrypt$1024$8$1$aa$bb')`.execute(
      db,
    );
    const sessions = new SessionService(db);
    const s = await sessions.createSession("00000000-0000-4000-8000-000000000077");
    await db
      .deleteFrom("_sys_users")
      .where("id", "=", "00000000-0000-4000-8000-000000000077")
      .execute();

    const res = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${s.token}` },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it("A28: token has >=32 bytes base64url entropy and logout-all revokes multiple sessions", async () => {
    const user = await users.createUser({
      email: "a28@example.com",
      displayName: "A28",
      password: "a28-password-1234",
      roles: ["reader"],
    });
    const sessions = new SessionService(db);
    const s1 = await sessions.createSession(user.id);
    const s2 = await sessions.createSession(user.id);

    expect(s1.token).not.toBe(s2.token);
    expect(Buffer.from(s1.token, "base64url").length).toBeGreaterThanOrEqual(32);

    await sessions.revokeAllUserSessions(user.id);
    expect(await sessions.lookupSession(s1.token)).toBeNull();
    expect(await sessions.lookupSession(s2.token)).toBeNull();
  });

  it("A30: malformed credentials (garbled cookie, 10 KB token, empty bearer, wrong scheme) return 401, never 500", async () => {
    const app = await buildApp({ db, enableDevAuth: false, logLevel: "silent" });
    const badHeaders = [
      { cookie: "erp_session=%%%not-valid%%%" },
      { authorization: `Bearer ${"x".repeat(10_240)}` },
      { authorization: "Bearer " },
      { authorization: "Basic dXNlcjpwYXNz" },
    ];
    for (const headers of badHeaders) {
      const res = await app.inject({ method: "GET", url: "/me", headers });
      expect(res.statusCode).toBe(401);
    }
    await app.close();
  });
});
