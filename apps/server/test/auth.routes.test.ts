import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Auth & Admin-User HTTP routes & CSRF (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let users: UserService;
  let app: FastifyInstance;

  const APP_ORIGIN = "https://erp.example.com";

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    users = new UserService(db, 1024);
    app = await buildApp({
      db,
      enableDevAuth: false,
      appOrigin: APP_ORIGIN,
      cookieSecure: true,
      scryptN: 1024,
      logLevel: "silent",
    });

    await users.createUser({
      email: "admin@example.com",
      displayName: "Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  async function loginAs(
    email: string,
    password: string,
  ): Promise<{ token: string; cookie: string; userId: string }> {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = res.headers["set-cookie"] as string;
    const cookiePair = setCookie.split(";")[0] ?? "";
    const body = res.json() as { token: string; user: { id: string } };
    return { token: body.token, cookie: cookiePair, userId: body.user.id };
  }

  it("A03: login sets HttpOnly, SameSite=Strict, Path=/, Secure cookie, returns user without hash, and sets last_login_at", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin@example.com", password: "admin-password-1234" },
    });
    expect(res.statusCode).toBe(200);
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toContain("erp_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Strict");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Secure");

    const body = res.json() as { token: string; user: Record<string, unknown> };
    expect(body.token).toBeTruthy();
    expect(body.user.email).toBe("admin@example.com");
    expect("password_hash" in body.user).toBe(false);
    expect("passwordHash" in body.user).toBe(false);

    const dbUser = await users.getUserById(String(body.user.id));
    expect(dbUser?.lastLoginAt).not.toBeNull();
  });

  it("A09 & A10: bearer session works and logout revokes only current session while clearing cookie", async () => {
    const s1 = await loginAs("admin@example.com", "admin-password-1234");
    const s2 = await loginAs("admin@example.com", "admin-password-1234");

    const me1 = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${s1.token}` },
    });
    expect(me1.statusCode).toBe(200);

    const logout = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: s1.cookie, origin: APP_ORIGIN },
    });
    expect(logout.statusCode).toBe(200);
    expect(String(logout.headers["set-cookie"])).toContain("erp_session=;");

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s1.token}` },
        })
      ).statusCode,
    ).toBe(401);

    // Other session s2 still works
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s2.token}` },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("A16: CSRF rejects cookie+POST with missing/wrong Origin (403 CSRF_REJECTED), allows matching Origin, ignores GET and Bearer", async () => {
    const s = await loginAs("admin@example.com", "admin-password-1234");

    const missingOrigin = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: s.cookie },
    });
    expect(missingOrigin.statusCode).toBe(403);
    expect(missingOrigin.json()).toMatchObject({ error: { code: "CSRF_REJECTED" } });

    const wrongOrigin = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: s.cookie, origin: "https://evil.example.com" },
    });
    expect(wrongOrigin.statusCode).toBe(403);

    // GET unaffected without Origin
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { cookie: s.cookie },
        })
      ).statusCode,
    ).toBe(200);

    // Matching Origin succeeds
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/logout",
          headers: { cookie: s.cookie, origin: APP_ORIGIN },
        })
      ).statusCode,
    ).toBe(200);

    // Bearer request without Origin succeeds
    const s2 = await loginAs("admin@example.com", "admin-password-1234");
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/logout",
          headers: { authorization: `Bearer ${s2.token}` },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("A18: /admin/* routes return 401 without session and 403 for non-admin", async () => {
    const admin = await loginAs("admin@example.com", "admin-password-1234");
    const createRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        email: "viewer@example.com",
        displayName: "Viewer",
        password: "viewer-password-1234",
        roles: ["reader"],
      },
    });
    expect(createRes.statusCode).toBe(201);

    const viewer = await loginAs("viewer@example.com", "viewer-password-1234");

    expect((await app.inject({ method: "GET", url: "/admin/users" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/users",
          headers: { authorization: `Bearer ${viewer.token}` },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("A15 & A20: admin reset-password revokes all user sessions, logs event, new password works and old fails", async () => {
    const admin = await loginAs("admin@example.com", "admin-password-1234");
    const createRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        email: "resetme@example.com",
        displayName: "Reset Me",
        password: "old-password-12345",
        roles: ["reader"],
      },
    });
    const targetId = (createRes.json() as { data: { id: string } }).data.id;
    const sTarget = await loginAs("resetme@example.com", "old-password-12345");

    const resetRes = await app.inject({
      method: "POST",
      url: `/admin/users/${targetId}/reset-password`,
      headers: { authorization: `Bearer ${admin.token}` },
      payload: { newPassword: "new-password-67890" },
    });
    expect(resetRes.statusCode).toBe(200);

    // Existing session revoked
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${sTarget.token}` },
        })
      ).statusCode,
    ).toBe(401);

    // Old password fails, new works
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { email: "resetme@example.com", password: "old-password-12345" },
        })
      ).statusCode,
    ).toBe(401);
    const newLogin = await loginAs("resetme@example.com", "new-password-67890");
    expect(newLogin.token).toBeTruthy();

    const events = await db
      .selectFrom("_sys_auth_events")
      .select("event")
      .where("user_id", "=", targetId)
      .execute();
    expect(events.map((e) => e.event)).toContain("password_reset");
  });

  it("A21: change-password rejects wrong current password (counting toward throttle), rejects weak password, keeps current session and revokes others", async () => {
    const admin = await loginAs("admin@example.com", "admin-password-1234");
    await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${admin.token}` },
      payload: {
        email: "chg@example.com",
        displayName: "Changer",
        password: "initial-password-123",
        roles: ["reader"],
      },
    });

    const sKeep = await loginAs("chg@example.com", "initial-password-123");
    const sOther = await loginAs("chg@example.com", "initial-password-123");

    // Wrong current password -> 401 and counts toward throttle
    const badCurr = await app.inject({
      method: "POST",
      url: "/auth/change-password",
      headers: { authorization: `Bearer ${sKeep.token}` },
      payload: { currentPassword: "wrong-password-123", newPassword: "another-valid-password" },
    });
    expect(badCurr.statusCode).toBe(401);
    const attemptRow = await db
      .selectFrom("_sys_login_attempts")
      .select("failures")
      .where("key", "=", "chg@example.com|127.0.0.1")
      .executeTakeFirst();
    expect(attemptRow?.failures).toBe(1);

    // Weak new password -> 400
    const weakNew = await app.inject({
      method: "POST",
      url: "/auth/change-password",
      headers: { authorization: `Bearer ${sKeep.token}` },
      payload: { currentPassword: "initial-password-123", newPassword: "short" },
    });
    expect(weakNew.statusCode).toBe(400);
    expect(weakNew.json()).toMatchObject({ error: { code: "WEAK_PASSWORD" } });

    // Valid change -> current session stays alive, other dies
    const okChg = await app.inject({
      method: "POST",
      url: "/auth/change-password",
      headers: { authorization: `Bearer ${sKeep.token}` },
      payload: { currentPassword: "initial-password-123", newPassword: "updated-password-999" },
    });
    expect(okChg.statusCode).toBe(200);

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${sKeep.token}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${sOther.token}` },
        })
      ).statusCode,
    ).toBe(401);
  });
});
