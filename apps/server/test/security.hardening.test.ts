import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { FORBIDDEN_DEV_TOKENS, TEST_DEV_TOKEN } from "@erp/shared";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { assertPhysicalIdentifier, ModelRuntimeCache } from "../src/data/runtime.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import {
  generateId,
  physicalColumnName,
  physicalSchemaName,
  physicalTableName,
} from "../src/metadata/ids.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

function parseDotEnvFile(filePath: string): Record<string, string> {
  const raw = readFileSync(filePath, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return out;
}

describe("M4.4b Security Hardening Carry-Overs (P01–P07)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("P01: ENABLE_DEV_AUTH is false by default and in .env.example", () => {
    const cfg = loadConfig({
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
    });
    expect(cfg.ENABLE_DEV_AUTH).toBe(false);

    const envExamplePath = resolve(REPO_ROOT, ".env.example");
    expect(existsSync(envExamplePath)).toBe(true);
    const parsedExample = parseDotEnvFile(envExamplePath);
    expect(parsedExample.ENABLE_DEV_AUTH).toBe("false");

    // Copying .env.example unchanged with NODE_ENV unset loads with dev auth disabled
    const { NODE_ENV: _omit, ...exampleEnv } = parsedExample;
    void _omit;
    const fromExample = loadConfig(exampleEnv);
    expect(fromExample.ENABLE_DEV_AUTH).toBe(false);
  });

  it("P02: ENABLE_DEV_AUTH=true without DEV_API_TOKEN fails at startup except under NODE_ENV=test", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
        ENABLE_DEV_AUTH: "true",
      }),
    ).toThrow(/DEV_API_TOKEN/);

    const testCfg = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      ENABLE_DEV_AUTH: "true",
    });
    expect(testCfg.DEV_API_TOKEN).toBe(TEST_DEV_TOKEN);
  });

  it("P03: DEV_API_TOKEN shorter than 24 chars or equal to published/example tokens fails at startup", () => {
    const base = {
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      ENABLE_DEV_AUTH: "true",
    };

    expect(() => loadConfig({ ...base, DEV_API_TOKEN: "too-short-token-23char" })).toThrow(
      /24 characters/,
    );

    for (const bad of FORBIDDEN_DEV_TOKENS) {
      expect(() => loadConfig({ ...base, DEV_API_TOKEN: bad })).toThrow(/published or placeholder/);
    }

    const ok = loadConfig({ ...base, DEV_API_TOKEN: TEST_DEV_TOKEN });
    expect(ok.DEV_API_TOKEN).toBe(TEST_DEV_TOKEN);
  });

  it("P04: remote dev auth with non-loopback HOST fails unless DEV_AUTH_ALLOW_REMOTE=true, and override fails in production", () => {
    const base = {
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      ENABLE_DEV_AUTH: "true",
      DEV_API_TOKEN: TEST_DEV_TOKEN,
      HOST: "0.0.0.0",
    };

    expect(() => loadConfig(base)).toThrow(/DEV_AUTH_ALLOW_REMOTE/);

    const allowed = loadConfig({ ...base, DEV_AUTH_ALLOW_REMOTE: "true" });
    expect(allowed.DEV_AUTH_ALLOW_REMOTE).toBe(true);

    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
        APP_ORIGIN: "https://erp.example.com",
        DEV_AUTH_ALLOW_REMOTE: "true",
      }),
    ).toThrow(/DEV_AUTH_ALLOW_REMOTE/);
  });

  it("P05: HOST defaults to 127.0.0.1 and binds 0.0.0.0 only when set explicitly", () => {
    const def = loadConfig({
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
    });
    expect(def.HOST).toBe("127.0.0.1");

    const explicit = loadConfig({
      DATABASE_URL: "postgresql://erp:erp_dev_password@localhost:5432/erp_dev",
      HOST: "0.0.0.0",
    });
    expect(explicit.HOST).toBe("0.0.0.0");
  });

  it("P06: docker-compose.yml binds Postgres port to 127.0.0.1 only", () => {
    const composeRaw = readFileSync(resolve(REPO_ROOT, "docker-compose.yml"), "utf8");
    const portLines = composeRaw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.includes(":5432"));
    expect(portLines.length).toBeGreaterThanOrEqual(1);
    for (const line of portLines) {
      expect(line).toMatch(/127\.0\.0\.1:\$\{POSTGRES_PORT:-5432\}:5432/);
    }
  });

  it("P07: assertPhysicalIdentifier passes generated names and refuses corrupt catalog rows in data runtime", async () => {
    const id = generateId();
    expect(assertPhysicalIdentifier(physicalSchemaName(id))).toBe(physicalSchemaName(id));
    expect(assertPhysicalIdentifier(physicalTableName(id))).toBe(physicalTableName(id));
    expect(assertPhysicalIdentifier(physicalColumnName(id))).toBe(physicalColumnName(id));
    expect(assertPhysicalIdentifier("created_at")).toBe("created_at");
    expect(() => assertPhysicalIdentifier('bad"; DROP TABLE _sys_apps;--')).toThrow(
      /Invalid physical identifier/,
    );

    // Seed a corrupt catalog row directly in DB and verify ModelRuntimeCache refuses to build
    const appId = generateId();
    const modelId = generateId();
    await db
      .insertInto("_sys_apps")
      .values({ id: appId, api_name: "corrupt_app", label: "Corrupt" })
      .execute();
    await db
      .insertInto("_sys_models")
      .values({
        id: modelId,
        app_id: appId,
        api_name: "corrupt_model",
        label: "Corrupt Model",
        scope: "company",
      })
      .execute();
    await db
      .insertInto("_sys_fields")
      .values({
        id: "not_hex_16_chars!",
        model_id: modelId,
        api_name: "bad_col",
        label: "Bad Col",
        type: "text",
        required: false,
        is_unique: false,
        config: {},
        position: 0,
      })
      .execute();

    const cache = new ModelRuntimeCache();
    await expect(cache.resolveByApiName(db, "corrupt_app", "corrupt_model")).rejects.toThrow(
      /Invalid physical identifier/,
    );
  });
});
