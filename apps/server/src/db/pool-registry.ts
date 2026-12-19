import { AsyncLocalStorage } from "node:async_hooks";
import { DB_NAME_PATTERN, RESERVED_DB_NAMES } from "@erp/shared";
import { createDb, type DbClient } from "./client.js";
import { DbManagerError } from "./errors.js";
import { runMigrations } from "./migrate.js";

export interface DbRequestContext {
  dbName: string;
  db: DbClient;
  dataDb: DbClient | undefined;
}

export function isValidTenantDbName(name: string): boolean {
  return DB_NAME_PATTERN.test(name) && !(RESERVED_DB_NAMES as readonly string[]).includes(name);
}

export function assertSafeDbName(name: string): string {
  if (!isValidTenantDbName(name)) {
    throw new DbManagerError("DB_NAME_INVALID", `Invalid database name "${name}"`);
  }
  return name;
}

export function extractDbNameFromUrl(databaseUrl: string): string | null {
  try {
    const parsed = new URL(databaseUrl);
    const dbName = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    return dbName.length > 0 ? dbName : null;
  } catch {
    return null;
  }
}

export function replaceDbNameInUrl(databaseUrl: string, dbName: string): string {
  const parsed = new URL(databaseUrl);
  parsed.pathname = `/${dbName}`;
  return parsed.toString();
}

export function deriveDbAdminUrl(databaseUrl: string): string {
  return replaceDbNameInUrl(databaseUrl, "postgres");
}

export function resolveSubdomainDbName(hostHeader: string | undefined): string | null {
  if (!hostHeader) {
    return null;
  }
  const rawHost = hostHeader.trim().toLowerCase();
  if (rawHost.length === 0 || rawHost.startsWith("[")) {
    return null;
  }
  const hostname = rawHost.split(":")[0] ?? "";
  if (hostname.length === 0 || /^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return null;
  }
  const parts = hostname.split(".").filter((p) => p.length > 0);
  let candidate: string | undefined;
  if (parts.length === 2 && parts[1] === "localhost") {
    candidate = parts[0];
  } else if (parts.length >= 3) {
    candidate = parts[0];
  }
  if (!candidate || candidate === "www" || !isValidTenantDbName(candidate)) {
    return null;
  }
  return candidate;
}

export interface DbPoolRegistryOptions {
  defaultDb: DbClient;
  defaultDataDb?: DbClient;
  defaultDbName?: string;
  baseDatabaseUrl?: string;
  baseDataDatabaseUrl?: string;
  maxTenants?: number;
  migrateFn?: (db: DbClient) => Promise<void>;
}

/**
 * Bounded LRU registry of per-tenant Kysely/pg pools, backed by AsyncLocalStorage
 * so every request runs against its resolved database without breaking single-DB mode.
 */
export class DbPoolRegistry {
  public readonly defaultDb: DbClient;
  public readonly defaultDataDb: DbClient | undefined;
  public readonly defaultDbName: string;
  private readonly baseDatabaseUrl: string | undefined;
  private readonly baseDataDatabaseUrl: string | undefined;
  private readonly maxTenants: number;
  private readonly tenantPools = new Map<string, DbClient>();
  private readonly tenantDataPools = new Map<string, DbClient>();
  private readonly migratedDbs = new Set<string>();
  private readonly migrationInFlight = new Map<string, Promise<void>>();
  private readonly migrateFn: (db: DbClient) => Promise<void>;
  private readonly storage = new AsyncLocalStorage<DbRequestContext>();

  constructor(options: DbPoolRegistryOptions) {
    this.defaultDb = options.defaultDb;
    this.defaultDataDb = options.defaultDataDb;
    const derivedName = options.baseDatabaseUrl
      ? extractDbNameFromUrl(options.baseDatabaseUrl)
      : null;
    this.defaultDbName = options.defaultDbName ?? derivedName ?? "default";
    this.baseDatabaseUrl = options.baseDatabaseUrl;
    this.baseDataDatabaseUrl = options.baseDataDatabaseUrl;
    this.maxTenants = Math.max(1, options.maxTenants ?? 16);
    this.migrateFn =
      options.migrateFn ??
      (async (db: DbClient): Promise<void> => {
        await runMigrations(db);
      });
  }

  getDb(dbName: string): DbClient {
    if (!dbName || dbName === this.defaultDbName) {
      return this.defaultDb;
    }

    assertSafeDbName(dbName);

    const existing = this.tenantPools.get(dbName);
    if (existing) {
      // Refresh LRU position
      this.tenantPools.delete(dbName);
      this.tenantPools.set(dbName, existing);
      return existing;
    }

    if (!this.baseDatabaseUrl) {
      throw new DbManagerError(
        "DB_NOT_FOUND",
        `Multi-database routing requires a base database URL to connect to "${dbName}"`,
      );
    }

    if (this.tenantPools.size >= this.maxTenants) {
      const oldestKey = this.tenantPools.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestDb = this.tenantPools.get(oldestKey);
        this.tenantPools.delete(oldestKey);
        if (oldestDb) {
          void oldestDb.destroy().catch(() => {});
        }
        const oldestDataDb = this.tenantDataPools.get(oldestKey);
        this.tenantDataPools.delete(oldestKey);
        this.migratedDbs.delete(oldestKey);
        this.migrationInFlight.delete(oldestKey);
        if (oldestDataDb) {
          void oldestDataDb.destroy().catch(() => {});
        }
      }
    }

    const tenantDb = createDb(replaceDbNameInUrl(this.baseDatabaseUrl, dbName));
    this.tenantPools.set(dbName, tenantDb);
    return tenantDb;
  }

  getDataDb(dbName: string): DbClient | undefined {
    if (!this.defaultDataDb) {
      return undefined;
    }
    if (!dbName || dbName === this.defaultDbName) {
      return this.defaultDataDb;
    }

    assertSafeDbName(dbName);

    const existing = this.tenantDataPools.get(dbName);
    if (existing) {
      this.tenantDataPools.delete(dbName);
      this.tenantDataPools.set(dbName, existing);
      return existing;
    }

    if (!this.baseDataDatabaseUrl) {
      return undefined;
    }

    const tenantDataDb = createDb(replaceDbNameInUrl(this.baseDataDatabaseUrl, dbName));
    this.tenantDataPools.set(dbName, tenantDataDb);
    return tenantDataDb;
  }

  getActiveDb(): DbClient {
    return this.storage.getStore()?.db ?? this.defaultDb;
  }

  getActiveDataDb(): DbClient | undefined {
    const store = this.storage.getStore();
    return store ? store.dataDb : this.defaultDataDb;
  }

  getActiveDbName(): string {
    return this.storage.getStore()?.dbName ?? this.defaultDbName;
  }

  runWithDb<T>(dbName: string, fn: () => T): T {
    const db = this.getDb(dbName);
    const dataDb = this.getDataDb(dbName);
    return this.storage.run({ dbName: dbName || this.defaultDbName, db, dataDb }, fn);
  }

  enterDb(dbName: string): void {
    const db = this.getDb(dbName);
    const dataDb = this.getDataDb(dbName);
    this.storage.enterWith({ dbName: dbName || this.defaultDbName, db, dataDb });
  }

  getTrackedTenantNames(): string[] {
    return Array.from(this.tenantPools.keys());
  }

  hasBaseDatabaseUrl(): boolean {
    return this.baseDatabaseUrl !== undefined;
  }

  async ensureMigrated(dbName: string, db?: DbClient): Promise<void> {
    if (!dbName || dbName === this.defaultDbName) {
      return;
    }
    assertSafeDbName(dbName);

    if (this.migratedDbs.has(dbName)) {
      return;
    }

    const inFlight = this.migrationInFlight.get(dbName);
    if (inFlight) {
      return inFlight;
    }

    const targetDb = db ?? this.getDb(dbName);
    const promise = (async (): Promise<void> => {
      try {
        await this.migrateFn(targetDb);
        this.migratedDbs.add(dbName);
      } finally {
        this.migrationInFlight.delete(dbName);
      }
    })();

    this.migrationInFlight.set(dbName, promise);
    return promise;
  }

  isMigrated(dbName: string): boolean {
    return this.migratedDbs.has(dbName);
  }

  markMigrated(dbName: string): void {
    if (dbName && dbName !== this.defaultDbName) {
      this.migratedDbs.add(dbName);
    }
  }

  clearMigrated(dbName: string): void {
    this.migratedDbs.delete(dbName);
    this.migrationInFlight.delete(dbName);
  }

  async evict(dbName: string): Promise<void> {
    this.migratedDbs.delete(dbName);
    this.migrationInFlight.delete(dbName);
    const existing = this.tenantPools.get(dbName);
    if (existing) {
      this.tenantPools.delete(dbName);
      await existing.destroy().catch(() => {});
    }
    const existingData = this.tenantDataPools.get(dbName);
    if (existingData) {
      this.tenantDataPools.delete(dbName);
      await existingData.destroy().catch(() => {});
    }
  }

  async closeAll(): Promise<void> {
    const pools = Array.from(this.tenantPools.values());
    const dataPools = Array.from(this.tenantDataPools.values());
    this.tenantPools.clear();
    this.tenantDataPools.clear();
    this.migratedDbs.clear();
    this.migrationInFlight.clear();
    await Promise.all([
      ...pools.map((pool) => pool.destroy().catch(() => {})),
      ...dataPools.map((pool) => pool.destroy().catch(() => {})),
    ]);
  }
}

export function createRoutableDbClient(defaultDb: DbClient, registry: DbPoolRegistry): DbClient {
  return new Proxy(defaultDb, {
    get(_target, prop) {
      const active = registry.getActiveDb();
      const value = Reflect.get(active, prop, active) as unknown;
      return typeof value === "function" ? value.bind(active) : value;
    },
  });
}

export function createRoutableDataDbClient(
  defaultDataDb: DbClient,
  registry: DbPoolRegistry,
): DbClient {
  return new Proxy(defaultDataDb, {
    get(_target, prop) {
      const active = registry.getActiveDataDb() ?? defaultDataDb;
      const value = Reflect.get(active, prop, active) as unknown;
      return typeof value === "function" ? value.bind(active) : value;
    },
  });
}
