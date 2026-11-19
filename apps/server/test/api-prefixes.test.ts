import { API_PREFIXES } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp, getRegisteredRoutePrefixes } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("M4.3 Carry-over X03 — Server API route prefixes", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "dev-admin-token",
      scryptN: 1024,
      logLevel: "silent",
    });
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("X03: every top-level route prefix registered by the server is in API_PREFIXES", () => {
    const registered = getRegisteredRoutePrefixes(app);
    expect(registered.size).toBeGreaterThan(0);

    const allowed = new Set<string>(API_PREFIXES);
    for (const prefix of registered) {
      expect(
        allowed.has(prefix),
        `Unregistered API prefix "${prefix}" missing from API_PREFIXES`,
      ).toBe(true);
    }
    for (const prefix of API_PREFIXES) {
      expect(
        registered.has(prefix),
        `API_PREFIXES entry "${prefix}" has no registered routes`,
      ).toBe(true);
    }
  });
});
