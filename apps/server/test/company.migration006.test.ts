import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "kysely";
import { Migrator, type Migration, type MigrationProvider } from "kysely/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { initSysMetaMigration } from "../src/db/migrations/001_init_sys_meta.js";
import { metadataCatalogMigration } from "../src/db/migrations/002_metadata_catalog.js";
import { rebuildSupportMigration } from "../src/db/migrations/003_rebuild_support.js";
import { permissionsMigration } from "../src/db/migrations/004_permissions.js";
import { authMigration } from "../src/db/migrations/005_auth.js";
import { multiCompanyMigration } from "../src/db/migrations/006_multi_company.js";
import { hashPassword } from "../src/auth/password.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";

const MIGRATIONS_TO_005: Record<string, Migration> = {
  "001_init_sys_meta": initSysMetaMigration,
  "002_metadata_catalog": metadataCatalogMigration,
  "003_rebuild_support": rebuildSupportMigration,
  "004_permissions": permissionsMigration,
  "005_auth": authMigration,
};

const providerTo005: MigrationProvider = {
  async getMigrations() {
    return MIGRATIONS_TO_005;
  },
};

describe("Migration 006 (C06, C14)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());

    const migrator005 = new Migrator({ db, provider: providerTo005 });
    const { error } = await migrator005.migrateToLatest();
    if (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("C06: pre-existing models created before 006 become shared with no company_id and continue working", async () => {
    const metadata = new MetadataService(db);
    const app = await metadata.createApp({ apiName: "legacy_app", label: "Legacy App" });
    const appRow = await db
      .selectFrom("_sys_apps")
      .select("id")
      .where("id", "=", app.id)
      .executeTakeFirstOrThrow();
    expect(appRow.id).toBe(app.id);

    // Create a model table under 005 schema (without scope column on _sys_models)
    const modelId = "0123456789abcdef";
    const fieldId = "fedcba9876543210";
    await sql`
      INSERT INTO _sys_models (id, app_id, api_name, label, status, revision)
      VALUES (${modelId}, ${app.id}, 'legacy_item', 'Legacy Item', 'active', 1)
    `.execute(db);
    await sql`
      INSERT INTO _sys_fields (id, model_id, api_name, label, type, required, is_unique, config, position, status)
      VALUES (${fieldId}, ${modelId}, 'title', 'Title', 'text', true, false, '{}'::jsonb, 0, 'active')
    `.execute(db);
    await sql
      .raw(
        `CREATE TABLE "a_${app.id}"."m_${modelId}" (
          "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          "created_at" timestamptz NOT NULL DEFAULT now(),
          "updated_at" timestamptz NOT NULL DEFAULT now(),
          "created_by" text,
          "updated_by" text,
          "f_${fieldId}" text NOT NULL
        )`,
      )
      .execute(db);

    await runMigrations(db);

    const modelRow = await db
      .selectFrom("_sys_models")
      .select(["id", "scope"])
      .where("id", "=", modelId)
      .executeTakeFirstOrThrow();
    expect(modelRow.scope).toBe("shared");

    const cols = await sql<{ column_name: string }>`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = ${`a_${app.id}`}
        AND table_name = ${`m_${modelId}`}
    `.execute(db);
    expect(cols.rows.map((r) => r.column_name)).not.toContain("company_id");

    const report = await verifyModel(db, modelId);
    expect(report.clean).toBe(true);

    // Also verify new model creation works after 006
    const freshModel = await metadata.createModel(app.id, {
      apiName: "fresh_item",
      label: "Fresh Item",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "code", label: "Code", type: "text" }],
    });
    expect(freshModel.scope).toBe("shared");
  });

  it("C14: migration seeds MAIN, backfills existing users with one default, enforces partial unique index, and is idempotent", async () => {
    // Re-seed an existing user before testing idempotency / backfill on a fresh 005->006 DB
    const freshContainer = await new PostgreSqlContainer("postgres:17-alpine").start();
    const freshDb = createDb(freshContainer.getConnectionUri());

    try {
      const migrator005 = new Migrator({ db: freshDb, provider: providerTo005 });
      const { error } = await migrator005.migrateToLatest();
      if (error) {
        throw error instanceof Error ? error : new Error(String(error));
      }

      const pwHash = await hashPassword("seed-password-1234", 1024);
      const user = await freshDb
        .insertInto("_sys_users")
        .values({
          email: "preexisting@example.com",
          display_name: "Preexisting",
          password_hash: pwHash,
          is_active: true,
        })
        .returning("id")
        .executeTakeFirstOrThrow();

      await runMigrations(freshDb);
      // Verify idempotency by running up() a second time
      await multiCompanyMigration.up(freshDb);

      const mainCompany = await freshDb
        .selectFrom("_sys_companies")
        .select(["id", "name", "code", "is_active"])
        .where("code", "=", "MAIN")
        .executeTakeFirstOrThrow();

      expect(mainCompany.name).toBe("Main Company");
      expect(mainCompany.code).toBe("MAIN");
      expect(mainCompany.is_active).toBe(true);

      const memberships = await freshDb
        .selectFrom("_sys_user_companies")
        .select(["user_id", "company_id", "is_default"])
        .where("user_id", "=", user.id)
        .execute();

      expect(memberships).toHaveLength(1);
      expect(memberships[0]?.company_id).toBe(mainCompany.id);
      expect(memberships[0]?.is_default).toBe(true);

      // Verify one-default-per-user partial unique index is enforced
      const secondCompany = await freshDb
        .insertInto("_sys_companies")
        .values({ name: "Branch", code: "BRANCH", is_active: true })
        .returning("id")
        .executeTakeFirstOrThrow();

      await expect(
        freshDb
          .insertInto("_sys_user_companies")
          .values({ user_id: user.id, company_id: secondCompany.id, is_default: true })
          .execute(),
      ).rejects.toThrow();
    } finally {
      await freshDb.destroy();
      await freshContainer.stop();
    }
  }, 60_000);
});
