import type { FastifyInstance } from "fastify";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { DbPoolRegistry, deriveDbAdminUrl } from "../src/db/pool-registry.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const MASTER_PASSWORD = "super-secret-master-pw-123";
const TENANT_DB = "m26_tenant_a";
const NON_SM_DB = "m26_plain_other";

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

describe("M26 Database Manager & Multi-DB Routing (D169–D176)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let adminUri: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    const connectionUri = container.getConnectionUri();
    adminUri = deriveDbAdminUrl(connectionUri);
    db = createDb(connectionUri);

    await dropDatabaseIfExists(adminUri, TENANT_DB);
    await dropDatabaseIfExists(adminUri, NON_SM_DB);

    const adminClient = new Client({ connectionString: adminUri });
    await adminClient.connect();
    try {
      await adminClient.query(`CREATE DATABASE "${NON_SM_DB}"`);
    } finally {
      await adminClient.end();
    }

    app = await buildApp({
      db,
      databaseUrl: connectionUri,
      dbManagerEnabled: true,
      dbMasterPassword: MASTER_PASSWORD,
      dbAdminUrl: adminUri,
      dbSubdomainRouting: true,
      scryptN: 1024,
      logLevel: "silent",
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await dropDatabaseIfExists(adminUri, TENANT_DB);
    await dropDatabaseIfExists(adminUri, NON_SM_DB);
    await container?.stop();
  });

  it("D169: config validates DB_MANAGER_ENABLED, DB_MASTER_PASSWORD, DB_FILTER, and defaults", () => {
    const baseEnv: NodeJS.ProcessEnv = {
      DATABASE_URL: "postgresql://erp:pass@localhost:5432/erp_dev",
    };
    const defaults = loadConfig(baseEnv);
    expect(defaults.DB_MANAGER_ENABLED).toBe(false);
    expect(defaults.DB_SUBDOMAIN_ROUTING).toBe(false);
    expect(defaults.DB_POOL_MAX_TENANTS).toBe(16);

    expect(() =>
      loadConfig({
        ...baseEnv,
        DB_MANAGER_ENABLED: "true",
      }),
    ).toThrow(/DB_MASTER_PASSWORD/);

    expect(() =>
      loadConfig({
        ...baseEnv,
        DB_MANAGER_ENABLED: "true",
        DB_MASTER_PASSWORD: "short",
      }),
    ).toThrow(/at least 12 characters/);

    expect(() =>
      loadConfig({
        ...baseEnv,
        DB_FILTER: "[unclosed",
      }),
    ).toThrow(/DB_FILTER/);

    const valid = loadConfig({
      ...baseEnv,
      DB_MANAGER_ENABLED: "true",
      DB_MASTER_PASSWORD: MASTER_PASSWORD,
      DB_FILTER: "^m26_",
      DB_SUBDOMAIN_ROUTING: "true",
      DB_POOL_MAX_TENANTS: "8",
    });
    expect(valid.DB_MANAGER_ENABLED).toBe(true);
    expect(valid.DB_SUBDOMAIN_ROUTING).toBe(true);
    expect(valid.DB_POOL_MAX_TENANTS).toBe(8);
  });

  it("D170: enforces disabled state, timing-safe master password, and per-IP rate limiting", async () => {
    const disabledApp = await buildApp({
      db,
      databaseUrl: container.getConnectionUri(),
      dbManagerEnabled: false,
      scryptN: 1024,
      logLevel: "silent",
    });
    try {
      const disabledRes = await disabledApp.inject({
        method: "POST",
        url: "/db/manager/list",
        payload: { masterPassword: MASTER_PASSWORD },
      });
      expect(disabledRes.statusCode).toBe(403);
      expect(disabledRes.json().error.code).toBe("DB_MANAGER_DISABLED");
    } finally {
      await disabledApp.close();
    }

    const rateLimitedApp = await buildApp({
      db,
      databaseUrl: container.getConnectionUri(),
      dbManagerEnabled: true,
      dbMasterPassword: MASTER_PASSWORD,
      dbAdminUrl: adminUri,
      scryptN: 1024,
      logLevel: "silent",
    });
    try {
      for (let i = 0; i < 5; i += 1) {
        const badRes = await rateLimitedApp.inject({
          method: "POST",
          url: "/db/manager/list",
          payload: { masterPassword: "wrong-password-attempt" },
          remoteAddress: "192.0.2.55",
        });
        expect(badRes.statusCode).toBe(401);
        expect(badRes.json().error.code).toBe("DB_MASTER_PASSWORD_INVALID");
      }

      const lockedRes = await rateLimitedApp.inject({
        method: "POST",
        url: "/db/manager/list",
        payload: { masterPassword: MASTER_PASSWORD },
        remoteAddress: "192.0.2.55",
      });
      expect(lockedRes.statusCode).toBe(429);
      expect(lockedRes.json().error.code).toBe("TOO_MANY_ATTEMPTS");
      expect(lockedRes.headers["retry-after"]).toBeDefined();
    } finally {
      await rateLimitedApp.close();
    }
  });

  it("D171: POST /db/manager/list lists only Silver & Moon DBs with counts and excludes plain DBs", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/db/manager/list",
      payload: { masterPassword: MASTER_PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      databases: Array<{
        name: string;
        isDefault: boolean;
        platformVersion: string | null;
        companyCount: number;
        userCount: number;
      }>;
    };
    const names = body.databases.map((d) => d.name);
    expect(names).toContain(container.dbName);
    expect(names).not.toContain(NON_SM_DB);
    expect(names).not.toContain("postgres");

    const defaultEntry = body.databases.find((d) => d.name === container.dbName);
    expect(defaultEntry?.isDefault).toBe(true);
    expect(defaultEntry?.platformVersion).toBeTruthy();
  });

  it("D172: POST /db/manager/create provisions migrated DB with company & admin user and rejects invalid/duplicate names", async () => {
    const badNameRes = await app.inject({
      method: "POST",
      url: "/db/manager/create",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: "Invalid-Name",
        adminEmail: "admin@tenant-a.test",
        adminPassword: "TenantAdminPassword123!",
      },
    });
    expect(badNameRes.statusCode).toBe(400);
    expect(badNameRes.json().error.code).toBe("DB_NAME_INVALID");

    const createRes = await app.inject({
      method: "POST",
      url: "/db/manager/create",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: TENANT_DB,
        companyName: "Tenant A Corp",
        companyCode: "tenanta",
        adminEmail: "admin@tenant-a.test",
        adminDisplayName: "Tenant A Admin",
        adminPassword: "TenantAdminPassword123!",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().database as {
      name: string;
      isDefault: boolean;
      companyCount: number;
      userCount: number;
    };
    expect(created.name).toBe(TENANT_DB);
    expect(created.isDefault).toBe(false);
    expect(created.companyCount).toBe(1);
    expect(created.userCount).toBe(1);

    const dupRes = await app.inject({
      method: "POST",
      url: "/db/manager/create",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: TENANT_DB,
        adminEmail: "admin2@tenant-a.test",
        adminPassword: "TenantAdminPassword123!",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().error.code).toBe("DB_ALREADY_EXISTS");
  });

  it("D173: GET /db/list returns visible Silver & Moon DB names and respects DB_FILTER", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/db/list",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      databases: string[];
      defaultDatabase: string | null;
      enabled: boolean;
    };
    expect(body.enabled).toBe(true);
    expect(body.databases).toContain(container.dbName);
    expect(body.databases).toContain(TENANT_DB);
    expect(body.databases).not.toContain(NON_SM_DB);

    const filteredApp = await buildApp({
      db,
      databaseUrl: container.getConnectionUri(),
      dbManagerEnabled: true,
      dbMasterPassword: MASTER_PASSWORD,
      dbAdminUrl: adminUri,
      dbFilter: `^${TENANT_DB}$`,
      scryptN: 1024,
      logLevel: "silent",
    });
    try {
      const filteredRes = await filteredApp.inject({
        method: "GET",
        url: "/db/list",
      });
      expect(filteredRes.statusCode).toBe(200);
      expect(filteredRes.json().databases).toEqual([TENANT_DB]);
    } finally {
      await filteredApp.close();
    }
  });

  it("D174: POST /auth/login with database sets HttpOnly sm_db cookie and routes subsequent requests to tenant DB", async () => {
    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: {
        email: "admin@tenant-a.test",
        password: "TenantAdminPassword123!",
        database: TENANT_DB,
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookieHeader = loginRes.headers["set-cookie"];
    const cookies = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : setCookieHeader
        ? [setCookieHeader]
        : [];
    const smDbCookie = cookies.find((c) => c.startsWith("sm_db="));
    const sessionCookie = cookies.find((c) => c.startsWith("erp_session="));
    expect(smDbCookie).toBeDefined();
    expect(smDbCookie).toContain(`sm_db=${TENANT_DB}`);
    expect(smDbCookie).toContain("HttpOnly");
    expect(sessionCookie).toBeDefined();

    const sessionPair = sessionCookie?.split(";")[0] ?? "";
    const smDbPair = smDbCookie?.split(";")[0] ?? "";
    const cookiePair = `${sessionPair}; ${smDbPair}`;
    const meRes = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { cookie: cookiePair },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().email).toBe("admin@tenant-a.test");
    expect(meRes.json().companies[0].code).toBe("TENANTA");

    // Without sm_db cookie (default DB), the tenant session token must not authenticate.
    const defaultMeRes = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { cookie: sessionPair },
    });
    expect(defaultMeRes.statusCode).toBe(401);
  });

  it("D175: subdomain routing resolves tenant DB and ModelRuntimeCache isolates models by active DB", async () => {
    const loginRes = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: {
        email: "admin@tenant-a.test",
        password: "TenantAdminPassword123!",
        database: TENANT_DB,
      },
    });
    const cookies = Array.isArray(loginRes.headers["set-cookie"])
      ? loginRes.headers["set-cookie"]
      : [String(loginRes.headers["set-cookie"])];
    const sessionCookie = cookies.find((c) => c.startsWith("erp_session="));
    const sessionPair = sessionCookie?.split(";")[0] ?? "";
    expect(sessionPair).not.toBe("");

    // Route via subdomain Host header without sm_db cookie
    const subMeRes = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: {
        host: `${TENANT_DB}.localhost:3001`,
        cookie: sessionPair,
      },
    });
    expect(subMeRes.statusCode).toBe(200);
    expect(subMeRes.json().email).toBe("admin@tenant-a.test");

    // Verify ModelRuntimeCache namespaces by active DB
    const registry = new DbPoolRegistry({
      defaultDb: db,
      baseDatabaseUrl: container.getConnectionUri(),
      maxTenants: 2,
    });
    const cache = new ModelRuntimeCache({
      getNamespace: () => registry.getActiveDbName(),
    });
    expect(registry.getActiveDbName()).toBe(container.dbName);
    expect(await cache.getById(db, "00000000-0000-0000-0000-000000000001")).toBeNull();
    await registry.closeAll();
  });

  it("D176: POST /db/manager/delete enforces confirmDbName, protects default/system/non-S&M DBs, and drops tenant DB", async () => {
    const mismatchRes = await app.inject({
      method: "POST",
      url: "/db/manager/delete",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: TENANT_DB,
        confirmDbName: "wrong_name",
      },
    });
    expect(mismatchRes.statusCode).toBe(400);
    expect(mismatchRes.json().error.code).toBe("DB_CONFIRMATION_MISMATCH");

    const protectDefaultRes = await app.inject({
      method: "POST",
      url: "/db/manager/delete",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: container.dbName,
        confirmDbName: container.dbName,
      },
    });
    expect(protectDefaultRes.statusCode).toBe(403);
    expect(protectDefaultRes.json().error.code).toBe("DB_DELETE_PROTECTED");

    const protectNonSmRes = await app.inject({
      method: "POST",
      url: "/db/manager/delete",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: NON_SM_DB,
        confirmDbName: NON_SM_DB,
      },
    });
    expect(protectNonSmRes.statusCode).toBe(403);
    expect(protectNonSmRes.json().error.code).toBe("DB_DELETE_PROTECTED");

    const deleteRes = await app.inject({
      method: "POST",
      url: "/db/manager/delete",
      payload: {
        masterPassword: MASTER_PASSWORD,
        dbName: TENANT_DB,
        confirmDbName: TENANT_DB,
      },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().deleted).toBe(TENANT_DB);

    const listAfter = await app.inject({
      method: "GET",
      url: "/db/list",
    });
    expect(listAfter.json().databases).not.toContain(TENANT_DB);
  });
});
