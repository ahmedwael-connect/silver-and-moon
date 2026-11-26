import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { createDb } from "../../src/db/client.js";
import { runMigrations } from "../../src/db/migrate.js";

export const TEST_TEMPLATE_DB = "erp_test_template";

function replaceDatabaseInUri(uri: string, database: string): string {
  const parsed = new URL(uri);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

export async function setup(): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer("postgres:17-alpine").start();
  const adminUri = container.getConnectionUri();

  const adminClient = new Client({ connectionString: adminUri });
  await adminClient.connect();
  try {
    await adminClient.query(`CREATE DATABASE "${TEST_TEMPLATE_DB}"`);
  } finally {
    await adminClient.end();
  }

  const templateUri = replaceDatabaseInUri(adminUri, TEST_TEMPLATE_DB);
  const templateDb = createDb(templateUri);
  try {
    await runMigrations(templateDb);
  } finally {
    await templateDb.destroy();
  }

  const finalizeClient = new Client({ connectionString: adminUri });
  await finalizeClient.connect();
  try {
    await finalizeClient.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [TEST_TEMPLATE_DB],
    );
    await finalizeClient.query(`ALTER DATABASE "${TEST_TEMPLATE_DB}" IS_TEMPLATE true`);
  } finally {
    await finalizeClient.end();
  }

  process.env.TEST_PG_ADMIN_URI = adminUri;
  process.env.TEST_PG_TEMPLATE_DB = TEST_TEMPLATE_DB;

  return async () => {
    await container.stop();
  };
}
