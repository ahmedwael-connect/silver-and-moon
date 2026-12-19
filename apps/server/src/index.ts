import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createAttachmentStorage } from "./attachments/storage.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDataDb, createDb } from "./db/client.js";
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
  const dataDb = createDataDb(config.DATABASE_APP_URL);

  await runMigrations(db);

  const app = await buildApp({
    db,
    ...(dataDb ? { dataDb } : {}),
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
    sessionIdleHours: config.SESSION_IDLE_HOURS,
    sessionAbsoluteDays: config.SESSION_ABSOLUTE_DAYS,
    loginMaxFailures: config.LOGIN_MAX_FAILURES,
    loginWindowMinutes: config.LOGIN_WINDOW_MINUTES,
    loginLockMinutes: config.LOGIN_LOCK_MINUTES,
    loginIpMaxAttempts: config.LOGIN_IP_MAX_ATTEMPTS,
    loginIpWindowMinutes: config.LOGIN_IP_WINDOW_MINUTES,
    scriptWorkerPoolSize: config.SCRIPT_WORKER_POOL_SIZE,
    lockTimeoutMs: config.LOCK_TIMEOUT_MS,
    statementTimeoutMs: config.STATEMENT_TIMEOUT_MS,
    jobWorkerEnabled: config.JOB_WORKER_ENABLED,
    jobPollIntervalMs: config.JOB_POLL_INTERVAL_MS,
    jobLeaseTimeoutMs: config.JOB_LEASE_TIMEOUT_MS,
    appsPaths: config.APPS_PATHS,
    ...(config.SILVERMOON_CONFIG_FILE
      ? { silvermoonConfigFile: config.SILVERMOON_CONFIG_FILE }
      : {}),
    smtp: {
      ...(config.SMTP_HOST !== undefined ? { host: config.SMTP_HOST } : {}),
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      ...(config.SMTP_USER !== undefined ? { user: config.SMTP_USER } : {}),
      ...(config.SMTP_PASS !== undefined ? { pass: config.SMTP_PASS } : {}),
      from: config.SMTP_FROM,
    },
    attachmentStorage: createAttachmentStorage({
      driver: config.STORAGE_DRIVER,
      localDir: config.STORAGE_LOCAL_DIR,
      ...(config.S3_BUCKET
        ? {
            s3: {
              bucket: config.S3_BUCKET,
              region: config.S3_REGION,
              ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
              ...(config.S3_ACCESS_KEY_ID ? { accessKeyId: config.S3_ACCESS_KEY_ID } : {}),
              ...(config.S3_SECRET_ACCESS_KEY
                ? { secretAccessKey: config.S3_SECRET_ACCESS_KEY }
                : {}),
              forcePathStyle: config.S3_FORCE_PATH_STYLE,
            },
          }
        : {}),
    }),
    attachmentMaxBytes: config.ATTACHMENT_MAX_BYTES,
    ...(config.ATTACHMENT_ALLOWED_MIMES !== undefined
      ? { attachmentAllowedMimes: config.ATTACHMENT_ALLOWED_MIMES }
      : {}),
    ...(config.APP_SECRETS_KEY !== undefined ? { appSecretsKey: config.APP_SECRETS_KEY } : {}),
    databaseUrl: config.DATABASE_URL,
    ...(config.DATABASE_APP_URL !== undefined ? { dataDatabaseUrl: config.DATABASE_APP_URL } : {}),
    dbManagerEnabled: config.DB_MANAGER_ENABLED,
    ...(config.DB_MASTER_PASSWORD !== undefined
      ? { dbMasterPassword: config.DB_MASTER_PASSWORD }
      : {}),
    ...(config.DB_ADMIN_URL !== undefined ? { dbAdminUrl: config.DB_ADMIN_URL } : {}),
    ...(config.DB_FILTER !== undefined ? { dbFilter: config.DB_FILTER } : {}),
    dbSubdomainRouting: config.DB_SUBDOMAIN_ROUTING,
    dbPoolMaxTenants: config.DB_POOL_MAX_TENANTS,
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, "Shutting down server");
    await app.close();
    if (dataDb) {
      await dataDb.destroy();
    }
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
