import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("parses valid environment variables with defaults", () => {
    const config = loadConfig({
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
    });

    expect(config).toEqual({
      NODE_ENV: "development",
      PORT: 3001,
      LOG_LEVEL: "info",
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      DEV_API_TOKEN: "dev-secret-token",
      DEV_USERS: [],
      ENABLE_DEV_AUTH: false,
      APP_ORIGIN: undefined,
      COOKIE_SECURE: false,
      SCRYPT_N: 131_072,
      SESSION_IDLE_HOURS: 12,
      SESSION_ABSOLUTE_DAYS: 14,
      LOGIN_MAX_FAILURES: 5,
      LOGIN_WINDOW_MINUTES: 15,
      LOGIN_LOCK_MINUTES: 15,
      LOCK_TIMEOUT_MS: 5000,
      STATEMENT_TIMEOUT_MS: 120000,
    });
  });

  it("throws a readable error when DATABASE_URL is missing", () => {
    expect(() => loadConfig({})).toThrowError(/Invalid environment configuration:\n.*DATABASE_URL/);
  });

  it("throws a readable error when PORT or DATABASE_URL is invalid", () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: "mysql://localhost:3306/db",
        PORT: "not-a-port",
      }),
    ).toThrowError(/PORT:.*\n.*DATABASE_URL:/);
  });
});
