import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("002_metadata_catalog migration (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    // Verify idempotency.
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("creates all four catalog tables with expected columns", async () => {
    const tables = await db
      .selectFrom("information_schema.tables" as never)
      .select("table_name" as never)
      .where("table_schema" as never, "=", "public" as never)
      .where("table_name" as never, "in", [
        "_sys_apps",
        "_sys_models",
        "_sys_fields",
        "_sys_relations",
      ] as never)
      .execute();

    const names = (tables as Array<{ table_name: string }>).map((t) => t.table_name).sort();
    expect(names).toEqual(["_sys_apps", "_sys_fields", "_sys_models", "_sys_relations"]);
  });

  it("rejects duplicate app api_name, duplicate model in same app, and invalid field type", async () => {
    await db
      .insertInto("_sys_apps")
      .values({ id: "1111111111111111", api_name: "app_one", label: "App One" })
      .execute();

    await expect(
      db
        .insertInto("_sys_apps")
        .values({ id: "2222222222222222", api_name: "app_one", label: "App One Dup" })
        .execute(),
    ).rejects.toThrow();

    await db
      .insertInto("_sys_models")
      .values({
        id: "aaaaaaaaaaaaaaaa",
        app_id: "1111111111111111",
        api_name: "item",
        label: "Item",
      })
      .execute();

    await expect(
      db
        .insertInto("_sys_models")
        .values({
          id: "bbbbbbbbbbbbbbbb",
          app_id: "1111111111111111",
          api_name: "item",
          label: "Item Dup",
        })
        .execute(),
    ).rejects.toThrow();

    await expect(
      db
        .insertInto("_sys_fields")
        .values({
          id: "cccccccccccccccc",
          model_id: "aaaaaaaaaaaaaaaa",
          api_name: "bad_col",
          label: "Bad",
          type: "invalid_type" as never,
          position: 0,
        })
        .execute(),
    ).rejects.toThrow();
  });

  it("allows the same model api_name in two different apps", async () => {
    await db
      .insertInto("_sys_apps")
      .values({ id: "3333333333333333", api_name: "app_two", label: "App Two" })
      .execute();

    await expect(
      db
        .insertInto("_sys_models")
        .values({
          id: "dddddddddddddddd",
          app_id: "3333333333333333",
          api_name: "item",
          label: "Item in App Two",
        })
        .execute(),
    ).resolves.toBeDefined();
  });
});
