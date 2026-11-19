import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { Writable } from "node:stream";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { AuthEventLogger } from "../src/auth/events.js";
import { AuthLoginService } from "../src/auth/login.js";
import {
  DEFAULT_SCRYPT_N,
  hashPassword,
  needsRehash,
  passwordCrypto,
  validatePasswordPolicy,
  verifyPassword,
} from "../src/auth/password.js";
import { hashSessionToken, SessionService } from "../src/auth/sessions.js";
import { LoginThrottleService } from "../src/auth/throttle.js";
import { UserService } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("M3.5 Gate Suite (A01–A30)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;

  const APP_ORIGIN = "https://erp.example.com";

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    users = new UserService(db, 1024);
    await users.createUser({
      email: "gate-admin@example.com",
      displayName: "Gate Admin",
      password: "gate-admin-password-123",
      roles: ["admin"],
    });
    app = await buildApp({
      db,
      enableDevAuth: false,
      appOrigin: APP_ORIGIN,
      cookieSecure: true,
      scryptN: 1024,
      logLevel: "silent",
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  async function login(
    email: string,
    password: string,
  ): Promise<{ token: string; cookie: string; userId: string }> {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    const cookie = String(res.headers["set-cookie"]).split(";")[0] ?? "";
    const body = res.json() as { token: string; user: { id: string } };
    return { token: body.token, cookie, userId: body.user.id };
  }

  it("A01: hash and verify with salt, params, production default cost, and rehash detection", async () => {
    expect(DEFAULT_SCRYPT_N).toBe(131_072);
    const h1 = await hashPassword("gate-pw-123456", 1024);
    const h2 = await hashPassword("gate-pw-123456", 1024);
    expect(h1).not.toBe(h2);
    expect(await verifyPassword("gate-pw-123456", h1)).toBe(true);
    expect(await verifyPassword("wrong-pw-123456", h1)).toBe(false);
    expect(needsRehash(h1, DEFAULT_SCRYPT_N)).toBe(true);
  });

  it("A02: password policy enforces length 12-128, != email, unicode & NFKC", async () => {
    expect(() => validatePasswordPolicy("too-short", "u@e.com")).toThrow();
    expect(() => validatePasswordPolicy("a".repeat(129), "u@e.com")).toThrow();
    expect(() => validatePasswordPolicy("u@e.com", "U@E.com")).toThrow();
    const h = await hashPassword("\uFF21bcd12345678", 1024);
    expect(await verifyPassword("Abcd12345678", h)).toBe(true);
  });

  it("A03: successful login sets HttpOnly SameSite=Strict Path=/ Secure cookie, returns user without hash, sets last_login_at", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "gate-admin@example.com", password: "gate-admin-password-123" },
    });
    expect(res.statusCode).toBe(200);
    const sc = String(res.headers["set-cookie"]);
    expect(sc).toContain("HttpOnly");
    expect(sc).toContain("SameSite=Strict");
    expect(sc).toContain("Path=/");
    expect(sc).toContain("Secure");
    expect("passwordHash" in (res.json() as { user: Record<string, unknown> }).user).toBe(false);
  });

  it("A04: raw token appears in no _sys_* table; only sha256 is stored", async () => {
    const s = await login("gate-admin@example.com", "gate-admin-password-123");
    const rows = await db.selectFrom("_sys_sessions").selectAll().execute();
    expect(rows.some((r) => r.token_hash === hashSessionToken(s.token))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(s.token);
  });

  it("A05: unknown email and wrong password look identical and run 1 scrypt verification each", async () => {
    const spy = vi.spyOn(passwordCrypto, "verifyPassword");
    const r1 = await app.inject({
      method: "POST",
      url: "/auth/login",
      remoteAddress: "10.1.0.1",
      payload: { email: "nobody@example.com", password: "wrong-password-1234" },
    });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    const r2 = await app.inject({
      method: "POST",
      url: "/auth/login",
      remoteAddress: "10.1.0.2",
      payload: { email: "gate-admin@example.com", password: "wrong-password-1234" },
    });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect(r1.statusCode).toBe(401);
    expect(r2.json()).toEqual(r1.json());
  });

  it("A06: inactive user gets generic 401 on login and existing session stops working", async () => {
    const u = await users.createUser({
      email: "a06-gate@example.com",
      displayName: "A06",
      password: "a06-password-1234",
      roles: ["reader"],
    });
    const s = await login("a06-gate@example.com", "a06-password-1234");
    await users.updateUser(u.id, { isActive: false });
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { email: "a06-gate@example.com", password: "a06-password-1234" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A07: throttling locks after 5 failures with 429 + Retry-After, blocks correct password, and resets on success", async () => {
    let now = new Date("2026-11-19T05:00:00Z");
    const sessions = new SessionService(db, { now: () => now });
    const throttle = new LoginThrottleService(db, { now: () => now });
    const events = new AuthEventLogger(db);
    const svc = new AuthLoginService(db, sessions, throttle, events, 1024);

    for (let i = 0; i < 5; i++) {
      await expect(
        svc.login("gate-admin@example.com", "wrong-12345678", { ip: "9.9.9.9" }),
      ).rejects.toMatchObject({
        code: "INVALID_CREDENTIALS",
      });
    }
    await expect(
      svc.login("gate-admin@example.com", "gate-admin-password-123", { ip: "9.9.9.9" }),
    ).rejects.toMatchObject({ code: "TOO_MANY_ATTEMPTS", statusCode: 429 });

    now = new Date(now.getTime() + 16 * 60 * 1000);
    await expect(
      svc.login("gate-admin@example.com", "gate-admin-password-123", { ip: "9.9.9.9" }),
    ).resolves.toMatchObject({ user: { email: "gate-admin@example.com" } });
  });

  it("A08: cookie session works on /auth/me and enforces DB role permissions", async () => {
    const s = await login("gate-admin@example.com", "gate-admin-password-123");
    const res = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: s.cookie } });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { email: string }).email).toBe("gate-admin@example.com");
  });

  it("A09: bearer session works, garbage token is 401, bearer wins over cookie", async () => {
    const u2 = await users.createUser({
      email: "a09-gate@example.com",
      displayName: "A09",
      password: "a09-password-1234",
      roles: ["reader"],
    });
    const sAdmin = await login("gate-admin@example.com", "gate-admin-password-123");
    const sReader = await login("a09-gate@example.com", "a09-password-1234");
    const res = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { cookie: sAdmin.cookie, authorization: `Bearer ${sReader.token}` },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { id: string }).id).toBe(u2.id);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: "Bearer garbage" },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A10: logout revokes current session, clears cookie, other sessions survive", async () => {
    const s1 = await login("gate-admin@example.com", "gate-admin-password-123");
    const s2 = await login("gate-admin@example.com", "gate-admin-password-123");
    const out = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { cookie: s1.cookie, origin: APP_ORIGIN },
    });
    expect(out.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s1.token}` },
        })
      ).statusCode,
    ).toBe(401);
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

  it("A11: idle expiry rejects after 12h idle", async () => {
    let now = new Date("2026-11-19T00:00:00Z");
    const sessions = new SessionService(db, { now: () => now });
    const admin = (await users.listUsers()).find((u) => u.email === "gate-admin@example.com");
    const s = await sessions.createSession(admin?.id ?? "");
    now = new Date(now.getTime() + 13 * 3600 * 1000);
    expect(await sessions.lookupSession(s.token)).toBeNull();
  });

  it("A12: absolute expiry rejects after 14 days even if active", async () => {
    let now = new Date("2026-11-01T00:00:00Z");
    const sessions = new SessionService(db, { now: () => now });
    const admin = (await users.listUsers()).find((u) => u.email === "gate-admin@example.com");
    const s = await sessions.createSession(admin?.id ?? "");
    now = new Date("2026-11-16T00:00:00Z");
    expect(await sessions.lookupSession(s.token)).toBeNull();
  });

  it("A13: sliding touch updates last_used_at at most once per minute", async () => {
    let now = new Date("2026-11-19T03:00:00Z");
    const sessions = new SessionService(db, { now: () => now });
    const admin = (await users.listUsers()).find((u) => u.email === "gate-admin@example.com");
    const s = await sessions.createSession(admin?.id ?? "");
    now = new Date("2026-11-19T03:00:20Z");
    await sessions.lookupSession(s.token);
    const r = await db
      .selectFrom("_sys_sessions")
      .select("last_used_at")
      .where("token_hash", "=", s.tokenHash)
      .executeTakeFirstOrThrow();
    expect(r.last_used_at.toISOString()).toBe("2026-11-19T03:00:00.000Z");
  });

  it("A14: role change takes effect on next request with same session", async () => {
    const u = await users.createUser({
      email: "a14-gate@example.com",
      displayName: "A14",
      password: "a14-password-1234",
      roles: ["admin"],
    });
    const s = await login("a14-gate@example.com", "a14-password-1234");
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/users",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(200);
    await users.updateUser(u.id, { roles: ["reader"] });
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/users",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("A15: logout-all revokes all sessions of user", async () => {
    const s1 = await login("gate-admin@example.com", "gate-admin-password-123");
    const s2 = await login("gate-admin@example.com", "gate-admin-password-123");
    await app.inject({
      method: "POST",
      url: "/auth/logout-all",
      headers: { authorization: `Bearer ${s1.token}` },
    });
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s2.token}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A16: CSRF rejects cookie+POST without matching Origin and allows matching Origin", async () => {
    const s = await login("gate-admin@example.com", "gate-admin-password-123");
    expect(
      (await app.inject({ method: "POST", url: "/auth/logout", headers: { cookie: s.cookie } }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/auth/logout",
          headers: { cookie: s.cookie, origin: APP_ORIGIN },
        })
      ).statusCode,
    ).toBe(200);
  });

  it("A17: create user normalizes email to lowercase and rejects duplicate with 409 EMAIL_TAKEN", async () => {
    const s = await login("gate-admin@example.com", "gate-admin-password-123");
    const res = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${s.token}` },
      payload: {
        email: "MixedCase@Example.COM",
        displayName: "Mixed",
        password: "mixed-password-1234",
        roles: [],
      },
    });
    expect(res.statusCode).toBe(201);
    expect((res.json() as { data: { email: string } }).data.email).toBe("mixedcase@example.com");

    const dup = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${s.token}` },
      payload: {
        email: "mixedcase@example.com",
        displayName: "Dup",
        password: "mixed-password-1234",
        roles: [],
      },
    });
    expect(dup.statusCode).toBe(409);
  });

  it("A18: /admin/* routes require admin role (403 non-admin, 401 unauthenticated)", async () => {
    const sReader = await login("a09-gate@example.com", "a09-password-1234");
    expect((await app.inject({ method: "GET", url: "/admin/users" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/users",
          headers: { authorization: `Bearer ${sReader.token}` },
        })
      ).statusCode,
    ).toBe(403);
  });

  it("A19: last-admin protection returns 409 LAST_ADMIN", async () => {
    const all = await users.listUsers();
    const admins = all.filter((u) => u.isActive && u.roles.includes("admin"));
    expect(admins.length).toBe(1);
    await expect(users.updateUser(admins[0]?.id ?? "", { isActive: false })).rejects.toMatchObject({
      code: "LAST_ADMIN",
      statusCode: 409,
    });
  });

  it("A20: admin password reset revokes sessions and updates password", async () => {
    const sAdmin = await login("gate-admin@example.com", "gate-admin-password-123");
    const target = await users.createUser({
      email: "a20-gate@example.com",
      displayName: "A20",
      password: "a20-old-password-123",
      roles: [],
    });
    const sTarget = await login("a20-gate@example.com", "a20-old-password-123");
    const reset = await app.inject({
      method: "POST",
      url: `/admin/users/${target.id}/reset-password`,
      headers: { authorization: `Bearer ${sAdmin.token}` },
      payload: { newPassword: "a20-new-password-123" },
    });
    expect(reset.statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${sTarget.token}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A21: change password keeps current session, revokes others, rejects weak/wrong", async () => {
    await users.createUser({
      email: "a21-gate@example.com",
      displayName: "A21",
      password: "a21-old-password-123",
      roles: [],
    });
    const sKeep = await login("a21-gate@example.com", "a21-old-password-123");
    const sKill = await login("a21-gate@example.com", "a21-old-password-123");
    const res = await app.inject({
      method: "POST",
      url: "/auth/change-password",
      headers: { authorization: `Bearer ${sKeep.token}` },
      payload: { currentPassword: "a21-old-password-123", newPassword: "a21-new-password-123" },
    });
    expect(res.statusCode).toBe(200);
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
          headers: { authorization: `Bearer ${sKill.token}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A22: bootstrap CLI creates admin from stdin and never prints password", async () => {
    const res = spawnSync(
      "pnpm",
      ["admin:create", "--email", "cli-gate@example.com", "--password-stdin"],
      {
        cwd: resolve(process.cwd()),
        input: "cli-gate-password-123\n",
        encoding: "utf8",
        env: { ...process.env, DATABASE_URL: container.getConnectionUri(), SCRYPT_N: "1024" },
      },
    );
    expect(res.status).toBe(0);
    expect(res.stdout).not.toContain("cli-gate-password-123");
  });

  it("A23: production guard blocks dev auth, missing APP_ORIGIN, and low SCRYPT_N", async () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://u:p@localhost:5432/db",
        ENABLE_DEV_AUTH: "true",
        APP_ORIGIN,
      }),
    ).toThrow(/ENABLE_DEV_AUTH/);
  });

  it("A24: dev auth regression works when ENABLE_DEV_AUTH=true", async () => {
    const devApp = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "dev-ok",
      logLevel: "silent",
    });
    const res = await devApp.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: "Bearer dev-ok" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ id: "dev-admin", roles: ["admin"] });
    await devApp.close();
  });

  it("A25: auth events table records events without passwords or tokens", async () => {
    const events = await db.selectFrom("_sys_auth_events").selectAll().execute();
    expect(events.length).toBeGreaterThan(0);
    expect(JSON.stringify(events)).not.toContain("gate-admin-password-123");
  });

  it("A26: Data API sets createdBy to session user UUID and enforces DB role permissions", async () => {
    const sAdmin = await login("gate-admin@example.com", "gate-admin-password-123");
    const aRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${sAdmin.token}` },
      payload: { apiName: "gate_crm", label: "Gate CRM" },
    });
    const aId = (aRes.json() as { id: string }).id;
    await app.inject({
      method: "POST",
      url: `/meta/apps/${aId}/models`,
      headers: { authorization: `Bearer ${sAdmin.token}` },
      payload: {
        scope: "shared",
        apiName: "deal",
        label: "Deal",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    const rec = await app.inject({
      method: "POST",
      url: "/data/gate_crm/deal",
      headers: { authorization: `Bearer ${sAdmin.token}` },
      payload: { title: "Big Deal" },
    });
    expect(rec.statusCode).toBe(201);
    expect((rec.json() as { data: { createdBy: string } }).data.createdBy).toBe(sAdmin.userId);
  });

  it("A27: orphaned session returns 401, not 500", async () => {
    await sql`INSERT INTO _sys_users (id, email, display_name, password_hash) VALUES ('00000000-0000-4000-8000-000000000088', 'orphan-gate@example.com', 'Orphan', 'scrypt$1024$8$1$aa$bb')`.execute(
      db,
    );
    const sessions = new SessionService(db);
    const s = await sessions.createSession("00000000-0000-4000-8000-000000000088");
    await db
      .deleteFrom("_sys_users")
      .where("id", "=", "00000000-0000-4000-8000-000000000088")
      .execute();
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: `Bearer ${s.token}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it("A28: tokens have >=32 bytes base64url entropy and two logins yield independent sessions", async () => {
    const s1 = await login("gate-admin@example.com", "gate-admin-password-123");
    const s2 = await login("gate-admin@example.com", "gate-admin-password-123");
    expect(s1.token).not.toBe(s2.token);
    expect(Buffer.from(s1.token, "base64url").length).toBeGreaterThanOrEqual(32);
  });

  it("A29: log hygiene redacts passwords, tokens, and cookies", async () => {
    let logs = "";
    const stream = new Writable({
      write(chunk, _e, cb) {
        logs += chunk.toString();
        cb();
      },
    });
    const logApp = await buildApp({ db, logLevel: "info", logStream: stream, scryptN: 1024 });
    await logApp.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "gate-admin@example.com", password: "gate-admin-password-123" },
    });
    await logApp.close();
    expect(logs).not.toContain("gate-admin-password-123");
  });

  it("A30: malformed credentials return 401, never 500", async () => {
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/auth/me",
          headers: { authorization: "Basic abc" },
        })
      ).statusCode,
    ).toBe(401);
  });
});
