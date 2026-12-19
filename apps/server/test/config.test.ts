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
      HOST: "127.0.0.1",
      LOG_LEVEL: "info",
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      DEV_API_TOKEN: undefined,
      DEV_USERS: [],
      ENABLE_DEV_AUTH: false,
      DEV_AUTH_ALLOW_REMOTE: false,
      APP_ORIGIN: undefined,
      COOKIE_SECURE: false,
      SCRYPT_N: 131_072,
      TRUST_PROXY: false,
      SCRYPT_MAX_CONCURRENT: 4,
      SCRYPT_QUEUE_TIMEOUT_MS: 5000,
      SESSION_IDLE_HOURS: 12,
      SESSION_ABSOLUTE_DAYS: 14,
      LOGIN_MAX_FAILURES: 5,
      LOGIN_WINDOW_MINUTES: 15,
      LOGIN_LOCK_MINUTES: 15,
      LOGIN_IP_MAX_ATTEMPTS: 30,
      LOGIN_IP_WINDOW_MINUTES: 1,
      LOCK_TIMEOUT_MS: 5000,
      STATEMENT_TIMEOUT_MS: 120000,
      JOB_WORKER_ENABLED: true,
      JOB_POLL_INTERVAL_MS: 2000,
      JOB_LEASE_TIMEOUT_MS: 60000,
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_FROM: "Silver & Moon <noreply@localhost>",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: "./data/attachments",
      ATTACHMENT_MAX_BYTES: 10 * 1024 * 1024,
      ATTACHMENT_ALLOWED_MIMES: undefined,
      S3_ENDPOINT: undefined,
      S3_BUCKET: undefined,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: undefined,
      S3_SECRET_ACCESS_KEY: undefined,
      S3_FORCE_PATH_STYLE: true,
      PACKAGE_TRUSTED_PUBLIC_KEYS: [],
      APPS_PATHS: [],
      SILVERMOON_CONFIG_FILE: undefined,
      DB_MANAGER_ENABLED: false,
      DB_MASTER_PASSWORD: undefined,
      DB_ADMIN_URL: undefined,
      DB_FILTER: undefined,
      DB_SUBDOMAIN_ROUTING: false,
      DB_POOL_MAX_TENANTS: 16,
      SCRIPT_WORKER_POOL_SIZE: 4,
    });
  });

  it("requires S3_BUCKET when STORAGE_DRIVER=s3", () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
        STORAGE_DRIVER: "s3",
      }),
    ).toThrowError(/S3_BUCKET/);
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
