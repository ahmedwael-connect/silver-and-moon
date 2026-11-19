import { Writable } from "node:stream";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/app.js";
import { AuthEventLogger } from "../src/auth/events.js";
import { AuthLoginService } from "../src/auth/login.js";
import { passwordCrypto } from "../src/auth/password.js";
import { SessionService } from "../src/auth/sessions.js";
import { LoginThrottleService } from "../src/auth/throttle.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Throttling, Auth Events, and Log Hygiene (integration)", () => {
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

  it("A05: unknown email and wrong password return identical error and run exactly 1 scrypt verification each", async () => {
    await users.createUser({
      email: "a05@example.com",
      displayName: "A05",
      password: "valid-password-1234",
      roles: [],
    });

    const sessions = new SessionService(db);
    const throttle = new LoginThrottleService(db);
    const events = new AuthEventLogger(db);
    const loginSvc = new AuthLoginService(db, sessions, throttle, events, 1024);

    const spy = vi.spyOn(passwordCrypto, "verifyPassword");

    let errUnknown: unknown;
    try {
      await loginSvc.login("nobody@example.com", "wrong-password-1234", { ip: "10.0.0.1" });
    } catch (e) {
      errUnknown = e;
    }
    expect(spy).toHaveBeenCalledTimes(1);

    spy.mockClear();
    let errWrong: unknown;
    try {
      await loginSvc.login("a05@example.com", "wrong-password-1234", { ip: "10.0.0.2" });
    } catch (e) {
      errWrong = e;
    }
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();

    expect(errUnknown).toMatchObject({ code: "INVALID_CREDENTIALS", statusCode: 401 });
    expect(errWrong).toMatchObject({ code: "INVALID_CREDENTIALS", statusCode: 401 });
    expect((errUnknown as Error).message).toBe((errWrong as Error).message);
  });

  it("A06: inactive user gets generic 401 on login and existing session stops working", async () => {
    await users.createUser({
      email: "a06-admin@example.com",
      displayName: "Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });
    const u = await users.createUser({
      email: "a06-user@example.com",
      displayName: "User",
      password: "user-password-1234",
      roles: ["reader"],
    });

    const sessions = new SessionService(db);
    const throttle = new LoginThrottleService(db);
    const events = new AuthEventLogger(db);
    const loginSvc = new AuthLoginService(db, sessions, throttle, events, 1024);

    const loggedIn = await loginSvc.login("a06-user@example.com", "user-password-1234", {
      ip: "10.0.0.3",
    });
    expect(await sessions.lookupSession(loggedIn.token)).not.toBeNull();

    await users.updateUser(u.id, { isActive: false });
    expect(await sessions.lookupSession(loggedIn.token)).toBeNull();

    await expect(
      loginSvc.login("a06-user@example.com", "user-password-1234", { ip: "10.0.0.3" }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS", statusCode: 401 });
  });

  it("A07: 5 failures lock for 15m (429 + Retry-After), correct password blocked during lock, other IP unaffected, success resets", async () => {
    await users.createUser({
      email: "a07@example.com",
      displayName: "A07",
      password: "a07-password-1234",
      roles: ["reader"],
    });

    let now = new Date("2026-11-19T02:00:00Z");
    const sessions = new SessionService(db, { now: () => now });
    const throttle = new LoginThrottleService(db, { now: () => now });
    const events = new AuthEventLogger(db);
    const loginSvc = new AuthLoginService(db, sessions, throttle, events, 1024);

    for (let i = 0; i < 5; i++) {
      await expect(
        loginSvc.login("a07@example.com", "wrong-password-1234", { ip: "1.1.1.1" }),
      ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    }

    // 6th attempt even with CORRECT password -> 429 TOO_MANY_ATTEMPTS with retryAfterSeconds
    await expect(
      loginSvc.login("a07@example.com", "a07-password-1234", { ip: "1.1.1.1" }),
    ).rejects.toMatchObject({
      code: "TOO_MANY_ATTEMPTS",
      statusCode: 429,
      retryAfterSeconds: 900,
    });

    // Different IP is unaffected
    const otherIp = await loginSvc.login("a07@example.com", "a07-password-1234", { ip: "2.2.2.2" });
    expect(otherIp.token).toBeTruthy();

    // Advance past 15m lock -> works again and resets counter
    now = new Date(now.getTime() + 15 * 60 * 1000 + 1000);
    const unlocked = await loginSvc.login("a07@example.com", "a07-password-1234", {
      ip: "1.1.1.1",
    });
    expect(unlocked.token).toBeTruthy();
  });

  it("A25: auth events record login_ok, login_failed, login_locked without passwords or tokens", async () => {
    const rows = await db.selectFrom("_sys_auth_events").selectAll().execute();
    const types = new Set(rows.map((r) => r.event));
    expect(types.has("login_ok")).toBe(true);
    expect(types.has("login_failed")).toBe(true);
    expect(types.has("login_locked")).toBe(true);

    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain("a07-password-1234");
    expect(serialized).not.toContain("wrong-password-1234");
  });

  it("A29: Pino log redaction strips authorization header, cookie header, and password fields", async () => {
    let logs = "";
    const stream = new Writable({
      write(chunk, _enc, cb) {
        logs += chunk.toString();
        cb();
      },
    });

    const app = await buildApp({
      db,
      logLevel: "info",
      logStream: stream,
      enableDevAuth: true,
      devApiToken: "secret-bearer-token-xyz",
    });

    app.log.info(
      {
        req: {
          headers: {
            authorization: "Bearer secret-bearer-token-xyz",
            cookie: "erp_session=secret-cookie",
          },
        },
        res: { headers: { "set-cookie": "erp_session=secret-cookie" } },
        password: "secret-password-val",
        currentPassword: "old-secret-password",
        newPassword: "new-secret-password",
      },
      "auth test log",
    );

    await app.inject({
      method: "GET",
      url: "/me",
      headers: {
        authorization: "Bearer secret-bearer-token-xyz",
        cookie: "erp_session=secret-cookie",
      },
    });

    await app.close();

    expect(logs).not.toContain("secret-bearer-token-xyz");
    expect(logs).not.toContain("secret-cookie");
    expect(logs).not.toContain("secret-password-val");
    expect(logs).not.toContain("old-secret-password");
    expect(logs).not.toContain("new-secret-password");
    expect(logs).toContain("[REDACTED]");
  });
});
