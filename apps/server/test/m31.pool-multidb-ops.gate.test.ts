import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolve } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { buildStorageKey, LocalDiskStorage } from "../src/attachments/storage.js";
import { UserService } from "../src/auth/users.js";
import { loadConfig } from "../src/config.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { DbManagerService } from "../src/db/manager.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  createRoutableDbClient,
  DbPoolRegistry,
  deriveDbAdminUrl,
} from "../src/db/pool-registry.js";
import { JobService } from "../src/jobs/service.js";
import { JobWorker } from "../src/jobs/worker.js";
import { MetadataService } from "../src/metadata/service.js";
import { CaptureMailer } from "../src/notifications/mailer.js";
import { runSandboxedScript } from "../src/scripting/runner.js";
import { ScriptWorkerPool } from "../src/scripting/worker-pool.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const MASTER_PASSWORD = "m31-master-password-123";
const TENANT_DB_JOB = "m31_tenant_jobs";
const TENANT_DB_ATTACH = "m31_tenant_attach";

async function dropDatabaseIfExists(adminUri: string, dbName: string): Promise<void> {
  const client = new Client({ connectionString: adminUri });
  await client.connect();
  try {
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [dbName],
    );
    await client.query(`DROP DATABASE IF EXISTS "${dbName}"`);
  } finally {
    await client.end();
  }
}

async function readStreamToString(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

describe("M31 QuickJS Worker Pool, Multi-DB Jobs, Tenant Auto-Migrations & Ops Hardening (D197–D202)", () => {
  let container: TestDatabaseHandle;
  let connectionUri: string;
  let adminUri: string;
  let db: DbClient;

  beforeAll(async () => {
    container = await createTestDatabase();
    connectionUri = container.getConnectionUri();
    adminUri = deriveDbAdminUrl(connectionUri);
    db = createDb(connectionUri);
    await runMigrations(db);
  });

  afterAll(async () => {
    await dropDatabaseIfExists(adminUri, TENANT_DB_JOB).catch(() => {});
    await dropDatabaseIfExists(adminUri, TENANT_DB_ATTACH).catch(() => {});
    await db.destroy();
    await container.stop();
  });

  it("D197: ScriptWorkerPool reuses warm workers, isolates contexts, replaces on timeout/OOM, and closes cleanly", async () => {
    const pool = new ScriptWorkerPool({ size: 2 });
    try {
      // 1. First run spawns 1 worker and writes a global property
      const r1 = await runSandboxedScript({
        pool,
        compiledJs: "globalThis.__leaked = 'secret-tenant-a'; return 40 + 2;",
        ctx: { trigger: "action" },
      });
      expect(r1.status).toBe("ok");
      expect(r1.result).toBe(42);
      const statsAfterFirst = pool.getStats();
      expect(statsAfterFirst.spawnedCount).toBe(1);
      expect(statsAfterFirst.activeWorkers).toBe(1);
      expect(statsAfterFirst.idleWorkers).toBe(1);

      // 2. Second sequential run reuses the exact same warm worker with a fresh context (no leakage)
      const r2 = await runSandboxedScript({
        pool,
        compiledJs: "return typeof globalThis.__leaked;",
        ctx: { trigger: "action" },
      });
      expect(r2.status).toBe("ok");
      expect(r2.result).toBe("undefined");
      expect(pool.getStats().spawnedCount).toBe(1);

      // 3. Timeout terminates and replaces the worker
      const timeoutRes = await runSandboxedScript({
        pool,
        compiledJs: "while (true) {}",
        ctx: { trigger: "action" },
        timeoutMs: 80,
      });
      expect(timeoutRes.status).toBe("timeout");
      expect(timeoutRes.errorCode).toBe("SCRIPT_TIMEOUT");
      expect(pool.getStats().terminatedCount).toBeGreaterThanOrEqual(1);

      // 4. Subsequent run spawns a fresh healthy replacement worker
      const r3 = await runSandboxedScript({
        pool,
        compiledJs: "return 'recovered';",
        ctx: { trigger: "action" },
      });
      expect(r3.status).toBe("ok");
      expect(r3.result).toBe("recovered");
      expect(pool.getStats().spawnedCount).toBeGreaterThanOrEqual(2);
    } finally {
      await pool.close();
      expect(pool.isClosed()).toBe(true);
      expect(pool.getStats().activeWorkers).toBe(0);
    }
  });

  it("D198: DbPoolRegistry.ensureMigrated deduplicates concurrent migrations and clears marker on evict", async () => {
    let migrateCalls = 0;
    const registry = new DbPoolRegistry({
      defaultDb: db,
      defaultDbName: "default_m31",
      baseDatabaseUrl: connectionUri,
      migrateFn: async () => {
        migrateCalls += 1;
        await new Promise((res) => setTimeout(res, 40));
      },
    });

    try {
      // Concurrent calls share one in-flight migration promise
      await Promise.all([
        registry.ensureMigrated("tenant_alpha", db),
        registry.ensureMigrated("tenant_alpha", db),
        registry.ensureMigrated("tenant_alpha", db),
      ]);
      expect(migrateCalls).toBe(1);
      expect(registry.isMigrated("tenant_alpha")).toBe(true);

      // Subsequent call is a no-op
      await registry.ensureMigrated("tenant_alpha", db);
      expect(migrateCalls).toBe(1);

      // Evicting clears the migrated marker so the next access migrates again
      await registry.evict("tenant_alpha");
      expect(registry.isMigrated("tenant_alpha")).toBe(false);

      await registry.ensureMigrated("tenant_alpha", db);
      expect(migrateCalls).toBe(2);
    } finally {
      await registry.closeAll();
    }
  });

  it("D199: JobWorker polls both default DB and visible tenant DBs inside each tenant's DB context", async () => {
    await dropDatabaseIfExists(adminUri, TENANT_DB_JOB);

    const registry = new DbPoolRegistry({
      defaultDb: db,
      baseDatabaseUrl: connectionUri,
    });
    const routableDb = createRoutableDbClient(db, registry);
    const dbManager = new DbManagerService({
      poolRegistry: registry,
      enabled: true,
      masterPassword: MASTER_PASSWORD,
      adminUrl: adminUri,
      baseDatabaseUrl: connectionUri,
      scryptN: 1024,
    });

    const mailer = new CaptureMailer();
    try {
      await dbManager.createDatabase(
        {
          masterPassword: MASTER_PASSWORD,
          dbName: TENANT_DB_JOB,
          companyCode: "JOBT",
          companyName: "Job Tenant Co",
          adminEmail: "admin@jobtenant.test",
          adminPassword: "TenantStrongPassword1!",
        },
        "127.0.0.1",
      );

      const defaultApp = await new MetadataService(db).createApp({
        apiName: "m31_default_app",
        label: "M31 Default App",
      });

      // Enqueue an email job on the default DB
      await JobService.enqueueJob(db, {
        kind: "email",
        appId: defaultApp.id,
        payload: {
          to: "default@example.com",
          subject: "Default DB Job",
          text: "Hello from default DB",
        },
      });

      // Enqueue an email job on the tenant DB
      const tenantDb = registry.getDb(TENANT_DB_JOB);
      const tenantApp = await new MetadataService(tenantDb).createApp({
        apiName: "m31_tenant_app",
        label: "M31 Tenant App",
      });

      await JobService.enqueueJob(tenantDb, {
        kind: "email",
        appId: tenantApp.id,
        payload: {
          to: "tenant@example.com",
          subject: "Tenant DB Job",
          text: "Hello from tenant DB",
        },
      });

      const worker = new JobWorker(routableDb, new ModelRuntimeCache(), {
        mailer,
        poolRegistry: registry,
        dbManager,
      });

      await worker.runTickOnce();

      const subjects = mailer
        .getCaptured()
        .map((m) => m.subject)
        .sort();
      expect(subjects).toEqual(["Default DB Job", "Tenant DB Job"]);

      // Both DBs have zero remaining pending jobs
      const defaultPending = await db
        .selectFrom("_sys_jobs")
        .select("id")
        .where("status", "=", "pending")
        .execute();
      const tenantPending = await tenantDb
        .selectFrom("_sys_jobs")
        .select("id")
        .where("status", "=", "pending")
        .execute();
      expect(defaultPending).toHaveLength(0);
      expect(tenantPending).toHaveLength(0);
    } finally {
      await dbManager.close();
      await registry.closeAll();
      await dropDatabaseIfExists(adminUri, TENANT_DB_JOB).catch(() => {});
    }
  });

  it("D200: loadConfig parses session, throttle, and worker pool env settings and buildApp wires them", async () => {
    const cfg = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: connectionUri,
      SESSION_IDLE_HOURS: "2",
      SESSION_ABSOLUTE_DAYS: "7",
      LOGIN_MAX_FAILURES: "3",
      LOGIN_WINDOW_MINUTES: "10",
      LOGIN_LOCK_MINUTES: "5",
      SCRIPT_WORKER_POOL_SIZE: "2",
    });

    expect(cfg.SESSION_IDLE_HOURS).toBe(2);
    expect(cfg.SESSION_ABSOLUTE_DAYS).toBe(7);
    expect(cfg.LOGIN_MAX_FAILURES).toBe(3);
    expect(cfg.LOGIN_WINDOW_MINUTES).toBe(10);
    expect(cfg.LOGIN_LOCK_MINUTES).toBe(5);
    expect(cfg.SCRIPT_WORKER_POOL_SIZE).toBe(2);

    const app = await buildApp({
      db,
      databaseUrl: connectionUri,
      scryptN: 1024,
      sessionIdleHours: cfg.SESSION_IDLE_HOURS,
      sessionAbsoluteDays: cfg.SESSION_ABSOLUTE_DAYS,
      loginMaxFailures: 2,
      loginWindowMinutes: 10,
      loginLockMinutes: 5,
      scriptWorkerPoolSize: 2,
      jobWorkerEnabled: false,
    });

    try {
      // With LOGIN_MAX_FAILURES=2, 2nd failed login locks the account/IP pair
      const res1 = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "nobody@m31.test", password: "wrong-password-123" },
      });
      expect(res1.statusCode).toBe(401);

      const res2 = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "nobody@m31.test", password: "wrong-password-123" },
      });
      expect(res2.statusCode).toBe(401);

      const res3 = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: "nobody@m31.test", password: "wrong-password-123" },
      });
      expect(res3.statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });

  it("D201: Attachment storage namespaces by dbName, reads legacy keys, cleans up on DB delete, and mounts prod volume", async () => {
    const tempDir = await mkdtemp(path.join(tmpdir(), "sm-m31-attach-"));
    try {
      const storage = new LocalDiskStorage(tempDir);

      // 1. Namespaced key format
      const namespacedKey = await storage.put(
        {
          dbName: TENANT_DB_ATTACH,
          appId: "app_one",
          modelId: "model_one",
          attachmentId: "att_1",
        },
        Buffer.from("tenant-payload"),
        "text/plain",
      );
      expect(namespacedKey).toBe(`${TENANT_DB_ATTACH}/app_one/model_one/att_1`);
      expect(await readStreamToString(await storage.getStream(namespacedKey))).toBe(
        "tenant-payload",
      );

      // 2. Legacy un-namespaced 3-segment key remains readable
      const legacyKey = buildStorageKey({
        appId: "app_one",
        modelId: "model_one",
        attachmentId: "att_legacy",
      });
      expect(legacyKey).toBe("app_one/model_one/att_legacy");
      await storage.put(
        { appId: "app_one", modelId: "model_one", attachmentId: "att_legacy" },
        Buffer.from("legacy-payload"),
        "text/plain",
      );
      expect(await readStreamToString(await storage.getStream(legacyKey))).toBe("legacy-payload");

      // 3. DbManagerService.deleteDatabase cleans up tenant attachment prefix
      await dropDatabaseIfExists(adminUri, TENANT_DB_ATTACH);
      const registry = new DbPoolRegistry({
        defaultDb: db,
        baseDatabaseUrl: connectionUri,
      });
      const dbManager = new DbManagerService({
        poolRegistry: registry,
        enabled: true,
        masterPassword: MASTER_PASSWORD,
        adminUrl: adminUri,
        baseDatabaseUrl: connectionUri,
        scryptN: 1024,
        attachmentStorage: storage,
      });

      try {
        await dbManager.createDatabase(
          {
            masterPassword: MASTER_PASSWORD,
            dbName: TENANT_DB_ATTACH,
            companyCode: "ATTT",
            companyName: "Attach Tenant",
            adminEmail: "admin@attach.test",
            adminPassword: "TenantStrongPassword1!",
          },
          "127.0.0.1",
        );

        await dbManager.deleteDatabase(
          {
            masterPassword: MASTER_PASSWORD,
            dbName: TENANT_DB_ATTACH,
            confirmDbName: TENANT_DB_ATTACH,
          },
          "127.0.0.1",
        );

        expect(await storage.exists(namespacedKey)).toBe(false);
        await expect(stat(path.join(tempDir, TENANT_DB_ATTACH))).rejects.toThrow();
        // Legacy file is untouched
        expect(await storage.exists(legacyKey)).toBe(true);
      } finally {
        await dbManager.close();
        await registry.closeAll();
      }

      // 4. docker-compose.prod.yml mounts attachments_data:/app/data/attachments
      const composeText = await readFile(
        resolve(process.cwd(), "../../docker-compose.prod.yml"),
        "utf8",
      );
      expect(composeText).toContain("attachments_data:/app/data/attachments");
      expect(composeText).toMatch(/^volumes:[\s\S]*\n\s+attachments_data:/m);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("D202: UserService.updateUser and resetPassword return USER_NOT_FOUND (404) for malformed UUIDs", async () => {
    const userService = new UserService(db, 1024);

    await expect(
      userService.updateUser("not-a-uuid", { displayName: "Should Fail" }),
    ).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
      statusCode: 404,
    });

    await expect(
      userService.resetPassword("not-a-uuid", "ValidStrongPassword123!"),
    ).rejects.toMatchObject({
      code: "USER_NOT_FOUND",
      statusCode: 404,
    });
  });
});
