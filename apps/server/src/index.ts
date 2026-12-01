import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";

function loadLocalEnvFile(): void {
  if (process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test") {
    return;
  }
  const envPath = resolve(process.cwd(), "../../.env");
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const config = loadConfig();
  const db = createDb(config.DATABASE_URL);

  await runMigrations(db);

  const app = await buildApp({
    db,
    logLevel: config.LOG_LEVEL,
    devApiToken: config.DEV_API_TOKEN,
    devUsers: config.DEV_USERS,
    enableDevAuth: config.ENABLE_DEV_AUTH,
    appOrigin: config.APP_ORIGIN,
    cookieSecure: config.COOKIE_SECURE,
    scryptN: config.SCRYPT_N,
    trustProxy: config.TRUST_PROXY,
    scryptMaxConcurrent: config.SCRYPT_MAX_CONCURRENT,
    scryptQueueTimeoutMs: config.SCRYPT_QUEUE_TIMEOUT_MS,
    loginIpMaxAttempts: config.LOGIN_IP_MAX_ATTEMPTS,
    loginIpWindowMinutes: config.LOGIN_IP_WINDOW_MINUTES,
    lockTimeoutMs: config.LOCK_TIMEOUT_MS,
    statementTimeoutMs: config.STATEMENT_TIMEOUT_MS,
    jobWorkerEnabled: config.JOB_WORKER_ENABLED,
    jobPollIntervalMs: config.JOB_POLL_INTERVAL_MS,
    jobLeaseTimeoutMs: config.JOB_LEASE_TIMEOUT_MS,
    smtp: {
      ...(config.SMTP_HOST !== undefined ? { host: config.SMTP_HOST } : {}),
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      ...(config.SMTP_USER !== undefined ? { user: config.SMTP_USER } : {}),
      ...(config.SMTP_PASS !== undefined ? { pass: config.SMTP_PASS } : {}),
      from: config.SMTP_FROM,
    },
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down server");
    await app.close();
    await db.destroy();
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await app.listen({ port: config.PORT, host: config.HOST });
}

void main().catch((err: unknown) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
