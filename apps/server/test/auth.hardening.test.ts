import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { PasswordHashLimiter } from "../src/auth/password.js";
import { UserService } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Auth hardening (H01–H05)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    const users = new UserService(db, 1024);
    await users.createUser({
      email: "hardening@example.com",
      displayName: "Hardening User",
      password: "valid-password-1234",
      roles: ["reader"],
    });
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  beforeEach(async () => {
    await db.deleteFrom("_sys_login_attempts").execute();
  });

  it("H01: TRUST_PROXY=false ignores spoofed X-Forwarded-For while TRUST_PROXY=true honors it", async () => {
    const appUntrusted: FastifyInstance = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      trustProxy: false,
      logLevel: "silent",
    });

    try {
      for (let i = 0; i < 5; i++) {
        const res = await appUntrusted.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "x-forwarded-for": `203.0.113.${i + 1}` },
          payload: { email: "hardening@example.com", password: "wrong-password-1234" },
        });
        expect(res.statusCode).toBe(401);
      }

      const lockedRes = await appUntrusted.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "203.0.113.99" },
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(lockedRes.statusCode).toBe(429);
      expect(lockedRes.json().error.code).toBe("TOO_MANY_ATTEMPTS");
    } finally {
      await appUntrusted.close();
    }

    await db.deleteFrom("_sys_login_attempts").execute();

    const appTrusted: FastifyInstance = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      trustProxy: true,
      logLevel: "silent",
    });

    try {
      for (let i = 0; i < 5; i++) {
        const res = await appTrusted.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "x-forwarded-for": "198.51.100.10" },
          payload: { email: "hardening@example.com", password: "wrong-password-1234" },
        });
        expect(res.statusCode).toBe(401);
      }

      const lockedIp1 = await appTrusted.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "198.51.100.10" },
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(lockedIp1.statusCode).toBe(429);

      const otherIpOk = await appTrusted.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "198.51.100.20" },
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(otherIpOk.statusCode).toBe(200);
    } finally {
      await appTrusted.close();
    }
  });

  it("H02: global scrypt concurrency cap limits active hashes and times out excess callers with 503 SERVER_BUSY", async () => {
    let peakActive = 0;
    const limiter = new PasswordHashLimiter({
      maxConcurrent: 2,
      queueTimeoutMs: 120,
      onStart: (active) => {
        if (active > peakActive) {
          peakActive = active;
        }
      },
    });

    const app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 16384,
      passwordHashLimiter: limiter,
      logLevel: "silent",
    });

    try {
      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          app.inject({
            method: "POST",
            url: "/auth/login",
            payload: { email: `burst-${idx}@example.com`, password: "wrong-password-1234" },
          }),
        ),
      );

      expect(peakActive).toBeLessThanOrEqual(2);
      expect(peakActive).toBeGreaterThanOrEqual(1);

      const busyResponses = responses.filter((r) => r.statusCode === 503);
      if (busyResponses.length > 0) {
        const firstBusy = busyResponses[0];
        expect(firstBusy?.json().error.code).toBe("SERVER_BUSY");
        expect(firstBusy?.headers["retry-after"]).toBeDefined();
      } else {
        // Also verify deterministic 503 SERVER_BUSY when slots are held longer than queueTimeoutMs
        const blocker1 = limiter.run(() => new Promise<void>((r) => setTimeout(r, 250)));
        const blocker2 = limiter.run(() => new Promise<void>((r) => setTimeout(r, 250)));
        const timedOutRes = await app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { email: "queued@example.com", password: "wrong-password-1234" },
        });
        await Promise.all([blocker1, blocker2]);
        expect(timedOutRes.statusCode).toBe(503);
        expect(timedOutRes.json().error.code).toBe("SERVER_BUSY");
        expect(timedOutRes.headers["retry-after"]).toBeDefined();
      }
    } finally {
      await app.close();
    }
  });

  it("H03: per-IP login rate limit blocks 31st attempt across different emails while another IP succeeds", async () => {
    const app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      trustProxy: true,
      loginIpMaxAttempts: 30,
      loginIpWindowMinutes: 1,
      logLevel: "silent",
    });

    try {
      for (let i = 0; i < 30; i++) {
        const res = await app.inject({
          method: "POST",
          url: "/auth/login",
          headers: { "x-forwarded-for": "192.0.2.50" },
          payload: { email: `spray-${i}@example.com`, password: "wrong-password-1234" },
        });
        expect(res.statusCode).toBe(401);
      }

      const rateLimited = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "192.0.2.50" },
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(rateLimited.statusCode).toBe(429);
      expect(rateLimited.json().error.code).toBe("TOO_MANY_ATTEMPTS");
      expect(Number(rateLimited.headers["retry-after"])).toBeGreaterThanOrEqual(1);

      const otherIp = await app.inject({
        method: "POST",
        url: "/auth/login",
        headers: { "x-forwarded-for": "192.0.2.51" },
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(otherIp.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("H04: hardening config values are configurable and invalid values fail at startup with a readable error", () => {
    const valid = loadConfig({
      DATABASE_URL: "postgresql://erp:pw@localhost:5432/erp",
      TRUST_PROXY: "true",
      SCRYPT_MAX_CONCURRENT: "8",
      SCRYPT_QUEUE_TIMEOUT_MS: "2500",
      LOGIN_IP_MAX_ATTEMPTS: "50",
      LOGIN_IP_WINDOW_MINUTES: "2",
    });
    expect(valid.TRUST_PROXY).toBe(true);
    expect(valid.SCRYPT_MAX_CONCURRENT).toBe(8);
    expect(valid.SCRYPT_QUEUE_TIMEOUT_MS).toBe(2500);
    expect(valid.LOGIN_IP_MAX_ATTEMPTS).toBe(50);
    expect(valid.LOGIN_IP_WINDOW_MINUTES).toBe(2);

    expect(() =>
      loadConfig({
        DATABASE_URL: "postgresql://erp:pw@localhost:5432/erp",
        TRUST_PROXY: "yes",
      }),
    ).toThrow(/TRUST_PROXY/);

    expect(() =>
      loadConfig({
        DATABASE_URL: "postgresql://erp:pw@localhost:5432/erp",
        SCRYPT_MAX_CONCURRENT: "0",
      }),
    ).toThrow(/SCRYPT_MAX_CONCURRENT/);

    expect(() =>
      loadConfig({
        DATABASE_URL: "postgresql://erp:pw@localhost:5432/erp",
        LOGIN_IP_MAX_ATTEMPTS: "-5",
      }),
    ).toThrow(/LOGIN_IP_MAX_ATTEMPTS/);
  });

  it("H05: existing per-(email, ip) A07 lockout behavior is unchanged", async () => {
    const app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });

    try {
      for (let i = 0; i < 5; i++) {
        const res = await app.inject({
          method: "POST",
          url: "/auth/login",
          payload: { email: "hardening@example.com", password: "wrong-password-1234" },
        });
        expect(res.statusCode).toBe(401);
      }

      const locked = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "hardening@example.com", password: "valid-password-1234" },
      });
      expect(locked.statusCode).toBe(429);
      expect(locked.json().error.code).toBe("TOO_MANY_ATTEMPTS");
      expect(Number(locked.headers["retry-after"])).toBeGreaterThanOrEqual(1);
    } finally {
      await app.close();
    }
  });
});
