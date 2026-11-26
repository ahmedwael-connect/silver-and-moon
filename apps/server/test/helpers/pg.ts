import { randomBytes } from "node:crypto";
import { Client } from "pg";

export interface TestDatabaseHandle {
  readonly dbName: string;
  readonly connectionUri: string;
  getConnectionUri(): string;
  stop(): Promise<void>;
}

export interface CreateTestDatabaseOptions {
  /**
   * When true (default), clones the pre-migrated template database.
   * Pass false for migration tests that require a blank database.
   */
  migrated?: boolean;
}

function replaceDatabaseInUri(uri: string, database: string): string {
  const parsed = new URL(uri);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Provisions an isolated database inside the shared Postgres Testcontainer
 * started by Vitest globalSetup, and drops it on `stop()`.
 */
export async function createTestDatabase(
  options: CreateTestDatabaseOptions = {},
): Promise<TestDatabaseHandle> {
  const adminUri = process.env.TEST_PG_ADMIN_URI;
  if (!adminUri) {
    throw new Error(
      "TEST_PG_ADMIN_URI is not set. Ensure Vitest globalSetup (test/helpers/global-setup.ts) is active.",
    );
  }

  const migrated = options.migrated ?? true;
  const templateDb = migrated
    ? (process.env.TEST_PG_TEMPLATE_DB ?? "erp_test_template")
    : "template1";
  const dbName = `test_${randomBytes(8).toString("hex")}`;

  const adminClient = new Client({ connectionString: adminUri });
  await adminClient.connect();
  try {
    // PostgreSQL raises SQLSTATE 55006 if another worker is cloning the exact same template simultaneously.
    const maxAttempts = 50;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await adminClient.query(`CREATE DATABASE "${dbName}" TEMPLATE "${templateDb}"`);
        break;
      } catch (err) {
        if (getPgErrorCode(err) === "55006" && attempt < maxAttempts) {
          await sleep(40 + Math.floor(Math.random() * 80));
          continue;
        }
        throw err;
      }
    }
  } finally {
    await adminClient.end();
  }

  const connectionUri = replaceDatabaseInUri(adminUri, dbName);

  return {
    dbName,
    connectionUri,
    getConnectionUri(): string {
      return connectionUri;
    },
    async stop(): Promise<void> {
      const cleanupClient = new Client({ connectionString: adminUri });
      await cleanupClient.connect();
      try {
        await cleanupClient.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [dbName],
        );
        await cleanupClient.query(`DROP DATABASE IF EXISTS "${dbName}"`);
      } finally {
        await cleanupClient.end();
      }
    },
  };
}
