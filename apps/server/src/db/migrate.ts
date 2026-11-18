import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";
import type { DbClient } from "./client.js";
import { initSysMetaMigration } from "./migrations/001_init_sys_meta.js";
import { metadataCatalogMigration } from "./migrations/002_metadata_catalog.js";

const migrations: Record<string, Migration> = {
  "001_init_sys_meta": initSysMetaMigration,
  "002_metadata_catalog": metadataCatalogMigration,
};

const staticMigrationProvider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};

export async function runMigrations(db: DbClient): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: staticMigrationProvider,
  });

  const { error, results } = await migrator.migrateToLatest();

  for (const result of results ?? []) {
    if (result.status === "Error") {
      throw new Error(`Migration "${result.migrationName}" failed`);
    }
  }

  if (error !== undefined) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}
