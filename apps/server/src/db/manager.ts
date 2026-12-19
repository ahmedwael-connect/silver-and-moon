import { createHash, timingSafeEqual } from "node:crypto";
import {
  CreateDatabaseInputSchema,
  type DatabasePublicListResponseDto,
  type DatabaseSummaryDto,
  DbManagerListInputSchema,
  DeleteDatabaseInputSchema,
  PLATFORM_VERSION,
  RESERVED_DB_NAMES,
} from "@erp/shared";
import { sql } from "kysely";
import { Pool } from "pg";
import { CompanyService } from "../auth/companies.js";
import { DEFAULT_SCRYPT_N } from "../auth/password.js";
import { UserService } from "../auth/users.js";
import type { AttachmentStorage } from "../attachments/storage.js";
import { createDb, type DbClient } from "./client.js";
import { DbManagerError } from "./errors.js";
import { runMigrations } from "./migrate.js";
import {
  assertSafeDbName,
  type DbPoolRegistry,
  deriveDbAdminUrl,
  isValidTenantDbName,
  replaceDbNameInUrl,
} from "./pool-registry.js";

const DEFAULT_MAX_FAILURES = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;

export class MasterPasswordRateLimiter {
  private readonly attempts = new Map<string, number[]>();
  private readonly maxFailures: number;
  private readonly windowMs: number;

  constructor(maxFailures = DEFAULT_MAX_FAILURES, windowMs = DEFAULT_WINDOW_MS) {
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
  }

  check(ip: string): void {
    const now = Date.now();
    const recent = (this.attempts.get(ip) ?? []).filter((ts) => now - ts < this.windowMs);
    if (recent.length === 0) {
      this.attempts.delete(ip);
      return;
    }
    this.attempts.set(ip, recent);
    if (recent.length >= this.maxFailures) {
      const oldest = recent[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      throw new DbManagerError(
        "TOO_MANY_ATTEMPTS",
        "Too many invalid master password attempts; please try again later",
        retryAfterSeconds,
      );
    }
  }

  recordFailure(ip: string): void {
    const now = Date.now();
    const recent = (this.attempts.get(ip) ?? []).filter((ts) => now - ts < this.windowMs);
    recent.push(now);
    this.attempts.set(ip, recent);
  }

  reset(ip: string): void {
    this.attempts.delete(ip);
  }
}

export interface DbManagerServiceOptions {
  poolRegistry: DbPoolRegistry;
  enabled: boolean;
  masterPassword?: string;
  adminUrl?: string;
  baseDatabaseUrl?: string;
  dbFilter?: string;
  scryptN?: number;
  rateLimiter?: MasterPasswordRateLimiter;
  publicListTtlMs?: number;
  attachmentStorage?: AttachmentStorage;
}

const DEFAULT_PUBLIC_LIST_TTL_MS = 5_000;

export class DbManagerService {
  private readonly poolRegistry: DbPoolRegistry;
  public readonly enabled: boolean;
  private readonly masterPassword: string | undefined;
  private readonly adminUrl: string | undefined;
  private readonly baseDatabaseUrl: string | undefined;
  private readonly dbFilterRegex: RegExp | undefined;
  private readonly scryptN: number;
  private readonly rateLimiter: MasterPasswordRateLimiter;
  private readonly publicListTtlMs: number;
  private readonly attachmentStorage: AttachmentStorage | undefined;
  private adminPool: Pool | null = null;
  private publicListCache: {
    value: DatabasePublicListResponseDto;
    expiresAt: number;
  } | null = null;
  private publicListInFlight: Promise<DatabasePublicListResponseDto> | null = null;

  constructor(options: DbManagerServiceOptions) {
    this.poolRegistry = options.poolRegistry;
    this.enabled = options.enabled;
    this.masterPassword = options.masterPassword;
    this.baseDatabaseUrl = options.baseDatabaseUrl;
    this.adminUrl =
      options.adminUrl ??
      (options.baseDatabaseUrl ? deriveDbAdminUrl(options.baseDatabaseUrl) : undefined);
    this.dbFilterRegex = options.dbFilter ? new RegExp(options.dbFilter) : undefined;
    this.scryptN = options.scryptN ?? DEFAULT_SCRYPT_N;
    this.rateLimiter = options.rateLimiter ?? new MasterPasswordRateLimiter();
    this.publicListTtlMs = options.publicListTtlMs ?? DEFAULT_PUBLIC_LIST_TTL_MS;
    this.attachmentStorage = options.attachmentStorage;
  }

  invalidatePublicCache(): void {
    this.publicListCache = null;
  }

  private getAdminPool(): Pool {
    if (!this.adminUrl) {
      throw new DbManagerError(
        "DB_MANAGER_DISABLED",
        "Database admin connection URL is not configured",
      );
    }
    if (!this.adminPool) {
      this.adminPool = new Pool({
        connectionString: this.adminUrl,
        connectionTimeoutMillis: 3000,
        max: 2,
      });
      this.adminPool.on("error", () => {});
    }
    return this.adminPool;
  }

  async close(): Promise<void> {
    if (this.adminPool) {
      const pool = this.adminPool;
      this.adminPool = null;
      await pool.end().catch(() => {});
    }
  }

  verifyMasterPassword(providedPassword: string, ip: string): void {
    if (!this.enabled || !this.masterPassword) {
      throw new DbManagerError("DB_MANAGER_DISABLED", "Database manager is disabled");
    }
    this.rateLimiter.check(ip);

    const providedDigest = createHash("sha256").update(providedPassword, "utf8").digest();
    const expectedDigest = createHash("sha256").update(this.masterPassword, "utf8").digest();
    if (!timingSafeEqual(providedDigest, expectedDigest)) {
      this.rateLimiter.recordFailure(ip);
      throw new DbManagerError("DB_MASTER_PASSWORD_INVALID", "Invalid master password");
    }
    this.rateLimiter.reset(ip);
  }

  private extractMasterPasswordFromRaw(rawInput: unknown): string {
    if (typeof rawInput === "object" && rawInput !== null && "masterPassword" in rawInput) {
      const val = (rawInput as { masterPassword: unknown }).masterPassword;
      if (typeof val === "string") {
        return val;
      }
    }
    return "";
  }

  private async listAllNonTemplateDatabases(): Promise<string[]> {
    if (!this.adminUrl) {
      return [this.poolRegistry.defaultDbName];
    }
    const pool = this.getAdminPool();
    const res = await pool.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname ASC",
    );
    return res.rows.map((row) => row.datname);
  }

  private async hasSysMeta(db: DbClient): Promise<boolean> {
    try {
      const res = await sql<{
        reg: string | null;
      }>`SELECT to_regclass('public._sys_meta') AS reg`.execute(db);
      return res.rows[0]?.reg !== null && res.rows[0]?.reg !== undefined;
    } catch {
      return false;
    }
  }

  private async inspectDatabase(dbName: string): Promise<DatabaseSummaryDto | null> {
    if ((RESERVED_DB_NAMES as readonly string[]).includes(dbName)) {
      return null;
    }
    const isDefault = dbName === this.poolRegistry.defaultDbName;
    if (!isDefault && !isValidTenantDbName(dbName)) {
      return null;
    }

    let db: DbClient;
    let shouldDestroy = false;
    if (isDefault) {
      db = this.poolRegistry.defaultDb;
    } else if (this.baseDatabaseUrl) {
      db = createDb(replaceDbNameInUrl(this.baseDatabaseUrl, dbName));
      shouldDestroy = true;
    } else {
      return null;
    }

    try {
      const isSm = await this.hasSysMeta(db);
      if (!isSm) {
        return null;
      }

      let companyCount = 0;
      let userCount = 0;
      try {
        const compRes = await sql<{
          cnt: number;
        }>`SELECT count(*)::int AS cnt FROM _sys_companies`.execute(db);
        companyCount = compRes.rows[0]?.cnt ?? 0;
      } catch {
        companyCount = 0;
      }
      try {
        const userRes = await sql<{
          cnt: number;
        }>`SELECT count(*)::int AS cnt FROM _sys_users`.execute(db);
        userCount = userRes.rows[0]?.cnt ?? 0;
      } catch {
        userCount = 0;
      }

      return {
        name: dbName,
        isDefault,
        platformVersion: PLATFORM_VERSION,
        companyCount,
        userCount,
      };
    } finally {
      if (shouldDestroy) {
        await db.destroy().catch(() => {});
      }
    }
  }

  private matchesFilter(dbName: string): boolean {
    if (!this.dbFilterRegex) {
      return true;
    }
    return this.dbFilterRegex.test(dbName);
  }

  async listPublicDatabases(): Promise<DatabasePublicListResponseDto> {
    const now = Date.now();
    if (this.publicListCache && this.publicListCache.expiresAt > now) {
      return this.publicListCache.value;
    }
    if (this.publicListInFlight) {
      return this.publicListInFlight;
    }

    const load = async (): Promise<DatabasePublicListResponseDto> => {
      const candidateNames = await this.listAllNonTemplateDatabases();
      const visible: string[] = [];

      for (const name of candidateNames) {
        if ((RESERVED_DB_NAMES as readonly string[]).includes(name)) {
          continue;
        }
        if (name !== this.poolRegistry.defaultDbName && !isValidTenantDbName(name)) {
          continue;
        }
        if (!this.matchesFilter(name)) {
          continue;
        }
        const summary = await this.inspectDatabase(name);
        if (summary) {
          visible.push(summary.name);
        }
      }

      const defaultDatabase = visible.includes(this.poolRegistry.defaultDbName)
        ? this.poolRegistry.defaultDbName
        : (visible[0] ?? null);

      const value: DatabasePublicListResponseDto = {
        databases: visible,
        defaultDatabase,
        enabled: this.enabled,
      };
      this.publicListCache = {
        value,
        expiresAt: Date.now() + this.publicListTtlMs,
      };
      return value;
    };

    this.publicListInFlight = load().finally(() => {
      this.publicListInFlight = null;
    });
    return this.publicListInFlight;
  }

  async isVisibleDatabase(dbName: string): Promise<boolean> {
    if (dbName === this.poolRegistry.defaultDbName) {
      return true;
    }
    if (!isValidTenantDbName(dbName) || !this.matchesFilter(dbName)) {
      return false;
    }
    const list = await this.listPublicDatabases();
    return list.databases.includes(dbName);
  }

  async listManagedDatabases(rawInput: unknown, ip: string): Promise<DatabaseSummaryDto[]> {
    const providedPassword = this.extractMasterPasswordFromRaw(rawInput);
    this.verifyMasterPassword(providedPassword, ip);
    DbManagerListInputSchema.parse(rawInput);

    const candidateNames = await this.listAllNonTemplateDatabases();
    const summaries: DatabaseSummaryDto[] = [];
    for (const name of candidateNames) {
      const summary = await this.inspectDatabase(name);
      if (summary) {
        summaries.push(summary);
      }
    }
    return summaries;
  }

  async createDatabase(rawInput: unknown, ip: string): Promise<DatabaseSummaryDto> {
    const providedPassword = this.extractMasterPasswordFromRaw(rawInput);
    this.verifyMasterPassword(providedPassword, ip);

    if (typeof rawInput === "object" && rawInput !== null && "dbName" in rawInput) {
      const rawName = (rawInput as { dbName: unknown }).dbName;
      if (typeof rawName === "string") {
        assertSafeDbName(rawName.trim());
      }
    }

    const input = CreateDatabaseInputSchema.parse(rawInput);
    const safeDbName = assertSafeDbName(input.dbName);

    if (!this.baseDatabaseUrl) {
      throw new DbManagerError(
        "DB_MANAGER_DISABLED",
        "Base database URL is required to initialize a new database",
      );
    }

    const adminPool = this.getAdminPool();
    const existing = await adminPool.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datname = $1",
      [safeDbName],
    );
    if (existing.rows.length > 0) {
      throw new DbManagerError("DB_ALREADY_EXISTS", `Database "${safeDbName}" already exists`);
    }

    // safeDbName is strictly validated by assertSafeDbName (/^[a-z][a-z0-9_]{1,40}$/)
    await adminPool.query(`CREATE DATABASE "${safeDbName}"`);

    const newDb = createDb(replaceDbNameInUrl(this.baseDatabaseUrl, safeDbName));
    try {
      await runMigrations(newDb);
      const targetCode = (input.companyCode ?? "MAIN").trim().toUpperCase();
      const targetName = (input.companyName ?? "Main Company").trim();
      const updatedCompany = await newDb
        .updateTable("_sys_companies")
        .set({
          code: targetCode,
          name: targetName,
          is_active: true,
        })
        .where(sql<boolean>`UPPER(code) = 'MAIN'`)
        .returning(["id"])
        .executeTakeFirst();

      const companyId =
        updatedCompany?.id ??
        (
          await new CompanyService(newDb).createCompany({
            code: targetCode,
            name: targetName,
          })
        ).id;

      const userService = new UserService(newDb, this.scryptN);
      await userService.createUser({
        email: input.adminEmail,
        displayName: input.adminDisplayName ?? "Administrator",
        password: input.adminPassword,
        roles: ["admin"],
        companyIds: [companyId],
        defaultCompanyId: companyId,
      });

      this.invalidatePublicCache();

      return {
        name: safeDbName,
        isDefault: false,
        platformVersion: PLATFORM_VERSION,
        companyCount: 1,
        userCount: 1,
      };
    } catch (err) {
      await newDb.destroy().catch(() => {});
      await adminPool
        .query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
          [safeDbName],
        )
        .catch(() => {});
      await adminPool.query(`DROP DATABASE IF EXISTS "${safeDbName}"`).catch(() => {});
      throw err;
    } finally {
      await newDb.destroy().catch(() => {});
    }
  }

  async deleteDatabase(rawInput: unknown, ip: string): Promise<{ deleted: string }> {
    const providedPassword = this.extractMasterPasswordFromRaw(rawInput);
    this.verifyMasterPassword(providedPassword, ip);

    if (typeof rawInput === "object" && rawInput !== null && "dbName" in rawInput) {
      const rawName = (rawInput as { dbName: unknown }).dbName;
      if (typeof rawName === "string") {
        assertSafeDbName(rawName.trim());
      }
    }

    const input = DeleteDatabaseInputSchema.parse(rawInput);
    const safeDbName = assertSafeDbName(input.dbName);

    if (safeDbName !== input.confirmDbName) {
      throw new DbManagerError(
        "DB_CONFIRMATION_MISMATCH",
        "Database name confirmation does not match",
      );
    }

    if (
      safeDbName === this.poolRegistry.defaultDbName ||
      (RESERVED_DB_NAMES as readonly string[]).includes(safeDbName)
    ) {
      throw new DbManagerError(
        "DB_DELETE_PROTECTED",
        `Database "${safeDbName}" is protected and cannot be deleted`,
      );
    }

    const adminPool = this.getAdminPool();
    const existing = await adminPool.query<{ datname: string }>(
      "SELECT datname FROM pg_database WHERE datname = $1",
      [safeDbName],
    );
    if (existing.rows.length === 0) {
      throw new DbManagerError("DB_NOT_FOUND", `Database "${safeDbName}" was not found`);
    }

    const summary = await this.inspectDatabase(safeDbName);
    if (!summary) {
      throw new DbManagerError(
        "DB_DELETE_PROTECTED",
        `Refusing to delete non-Silver & Moon database "${safeDbName}"`,
      );
    }

    await this.poolRegistry.evict(safeDbName);
    await adminPool.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [safeDbName],
    );
    await adminPool.query(`DROP DATABASE "${safeDbName}"`);
    await this.attachmentStorage?.deletePrefix?.(safeDbName).catch(() => {});
    this.invalidatePublicCache();

    return { deleted: safeDbName };
  }
}
