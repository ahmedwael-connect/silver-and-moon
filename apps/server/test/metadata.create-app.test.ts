import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataError } from "../src/metadata/errors.js";
import { findAppByApiName } from "../src/metadata/repository.js";
import { MetadataService } from "../src/metadata/service.js";

describe("MetadataService.createApp (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let service: MetadataService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    service = new MetadataService(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  async function schemaExists(schemaName: string): Promise<boolean> {
    const row = await db
      .selectFrom("information_schema.schemata" as never)
      .select("schema_name" as never)
      .where("schema_name" as never, "=", schemaName as never)
      .executeTakeFirst();
    return row !== undefined;
  }

  it("creates app catalog row and Postgres schema in one transaction", async () => {
    const app = await service.createApp({ apiName: "inventory", label: "Inventory" });
    expect(app.physicalSchema).toBe(`a_${app.id}`);
    expect(await schemaExists(app.physicalSchema)).toBe(true);

    const fetched = await findAppByApiName(db, "inventory");
    expect(fetched?.id).toBe(app.id);
  });

  it("rejects duplicate api_name with APP_NAME_TAKEN and leaves no orphan schema", async () => {
    const before = await db
      .selectFrom("information_schema.schemata" as never)
      .select("schema_name" as never)
      .where("schema_name" as never, "like", "a_%" as never)
      .execute();

    await expect(
      service.createApp({ apiName: "inventory", label: "Duplicate" }),
    ).rejects.toMatchObject({
      code: "APP_NAME_TAKEN",
    } satisfies Partial<MetadataError>);

    const after = await db
      .selectFrom("information_schema.schemata" as never)
      .select("schema_name" as never)
      .where("schema_name" as never, "like", "a_%" as never)
      .execute();

    expect(after.length).toBe(before.length);
  });

  it("rolls back both catalog row and schema on forced failure after catalog insert", async () => {
    await expect(
      service.createApp(
        { apiName: "rollback_app", label: "Rollback App" },
        {
          onAfterCatalogInsert: async () => {
            throw new Error("Simulated DDL failure");
          },
        },
      ),
    ).rejects.toThrow("Simulated DDL failure");

    expect(await findAppByApiName(db, "rollback_app")).toBeNull();
    const schemas = await db
      .selectFrom("information_schema.schemata" as never)
      .select("schema_name" as never)
      .where("schema_name" as never, "like", "a_%" as never)
      .execute();
    // Only the "inventory" app from the first test should exist.
    expect(schemas.length).toBe(1);
  });
});
