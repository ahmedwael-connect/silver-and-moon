import { PLATFORM_VERSION } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("GET /health and migrations (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("runs migrations idempotently and returns db: up on /health", async () => {
    await runMigrations(db);
    // Running migrations twice must not error.
    await runMigrations(db);

    const row = await db
      .selectFrom("_sys_meta")
      .select(["key", "value"])
      .where("key", "=", "schema_version")
      .executeTakeFirst();

    expect(row).toEqual({ key: "schema_version", value: "1" });

    const app = await buildApp({ db, logLevel: "silent" });
    try {
      const response = await app.inject({
        method: "GET",
        url: "/health",
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        status: "ok",
        db: "up",
        version: PLATFORM_VERSION,
      });
    } finally {
      await app.close();
    }
  });

  it("returns db: down without crashing when database is unreachable", async () => {
    const unreachableDb = createDb("postgresql://erp:erp@127.0.0.1:59999/erp_dev");
    const app = await buildApp({ db: unreachableDb, logLevel: "silent" });

    try {
      const response = await app.inject({
        method: "GET",
        url: "/health",
      });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        status: "ok",
        db: "down",
        version: PLATFORM_VERSION,
      });
    } finally {
      await app.close();
      await unreachableDb.destroy();
    }
  });

  it("formats errors with the standard { error: { code, message } } shape", async () => {
    const app = await buildApp({ db, logLevel: "silent" });
    app.get("/boom", async () => {
      throw new Error("unexpected failure");
    });

    try {
      const response = await app.inject({
        method: "GET",
        url: "/boom",
      });

      expect(response.statusCode).toBe(500);
      expect(response.json()).toEqual({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "Internal server error",
        },
      });
    } finally {
      await app.close();
    }
  });
});
