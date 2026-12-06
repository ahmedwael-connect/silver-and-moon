import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { API_PREFIXES, FORBIDDEN_DEV_TOKENS, TEST_DEV_TOKEN } from "@erp/shared";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import { UserService } from "../src/auth/users.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import { createDb } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";
import { verifyModel } from "../src/metadata/verify.js";
import { createTestDatabase } from "./helpers/pg.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "../../..");

function replaceDatabaseInUri(uri: string, database: string): string {
  const parsed = new URL(uri);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

describe("M4.6 Self-Hosting Package (O01-O06)", () => {
  it("O01: deploy/Caddyfile routes every API_PREFIXES entry to server:3001 and provides SPA fallback", () => {
    const caddyfile = fs.readFileSync(path.join(REPO_ROOT, "deploy/Caddyfile"), "utf8");
    expect(caddyfile).toContain("reverse_proxy server:3001");
    expect(caddyfile).toContain("try_files {path} /index.html");

    for (const prefix of API_PREFIXES) {
      expect(caddyfile).toContain(`${prefix} `);
      expect(caddyfile).toContain(`${prefix}/*`);
    }
  });

  it("O02: scripts/init-prod-env.mjs generates 0600 .env.prod with strong password and refuses overwrite without --force", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sm-init-env-"));
    try {
      const domainEnv = path.join(tmpDir, ".env.domain");
      execFileSync(
        process.execPath,
        [
          path.join(REPO_ROOT, "scripts/init-prod-env.mjs"),
          "--domain",
          "erp.example.com",
          "--out",
          domainEnv,
        ],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );

      const stat = fs.statSync(domainEnv);
      expect(stat.mode & 0o777).toBe(0o600);

      const content = fs.readFileSync(domainEnv, "utf8");
      expect(content).toContain("SITE_ADDRESS=erp.example.com");
      expect(content).toContain("APP_ORIGIN=https://erp.example.com");
      expect(content).toContain("COOKIE_SECURE=true");

      const pwMatch = /^POSTGRES_PASSWORD=(.+)$/m.exec(content);
      expect(pwMatch?.[1]).toBeDefined();
      expect((pwMatch?.[1] ?? "").length).toBeGreaterThanOrEqual(32);

      // Refuses overwrite without --force
      const refused = spawnSync(
        process.execPath,
        [
          path.join(REPO_ROOT, "scripts/init-prod-env.mjs"),
          "--local",
          "--http-port",
          "8080",
          "--out",
          domainEnv,
        ],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );
      expect(refused.status).not.toBe(0);
      expect(refused.stderr).toContain("Refusing to overwrite");

      // Succeeds with --force
      execFileSync(
        process.execPath,
        [
          path.join(REPO_ROOT, "scripts/init-prod-env.mjs"),
          "--local",
          "--http-port",
          "8080",
          "--out",
          domainEnv,
          "--force",
        ],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );
      const localContent = fs.readFileSync(domainEnv, "utf8");
      expect(localContent).toContain("SITE_ADDRESS=http://localhost");
      expect(localContent).toContain("APP_ORIGIN=http://localhost:8080");
      expect(localContent).toContain("COOKIE_SECURE=false");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("O03: compiled production artifacts run under node --conditions=production and admin-create CLI works without tsx", async () => {
    const sharedDist = path.join(REPO_ROOT, "packages/shared/dist/index.js");
    const serverDist = path.join(REPO_ROOT, "apps/server/dist/index.js");
    const cliDist = path.join(REPO_ROOT, "apps/server/dist/cli/admin-create.js");

    expect(fs.existsSync(sharedDist)).toBe(true);
    expect(fs.existsSync(serverDist)).toBe(true);
    expect(fs.existsSync(cliDist)).toBe(true);

    const testDb = await createTestDatabase();
    const db = createDb(testDb.connectionUri);
    try {
      const res = spawnSync(
        process.execPath,
        [
          "--conditions=production",
          cliDist,
          "--email",
          "prod-cli@example.com",
          "--name",
          "Prod Admin",
          "--password-stdin",
        ],
        {
          cwd: REPO_ROOT,
          input: "StrongProdCliPass123!\n",
          encoding: "utf8",
          env: {
            ...process.env,
            NODE_ENV: "test",
            DATABASE_URL: testDb.connectionUri,
            SCRYPT_N: "1024",
          },
        },
      );

      expect(res.status).toBe(0);
      expect(res.stdout).toContain("Created admin user");

      const user = await db
        .selectFrom("_sys_users")
        .select(["id", "email", "display_name"])
        .where("email", "=", "prod-cli@example.com")
        .executeTakeFirst();
      expect(user).toBeDefined();
      expect(user?.display_name).toBe("Prod Admin");

      const role = await db
        .selectFrom("_sys_user_roles")
        .select(["role"])
        .where("user_id", "=", user?.id ?? "")
        .executeTakeFirst();
      expect(role?.role).toBe("admin");
    } finally {
      await db.destroy();
      await testDb.stop();
    }
  }, 15_000);

  it("O04: pg_dump custom archive and pg_restore preserve catalog, dynamic tables, records, users, and verifyModel passes cleanly", async () => {
    const container = await new PostgreSqlContainer("postgres:17-alpine").start();
    const sourceUri = container.getConnectionUri();
    const sourceDb = createDb(sourceUri);
    let restoredDb: ReturnType<typeof createDb> | null = null;

    try {
      await runMigrations(sourceDb);

      const users = new UserService(sourceDb, 1024);
      const admin = await users.createUser({
        email: "backup-admin@example.com",
        displayName: "Backup Admin",
        password: "BackupAdminPass123!",
        roles: ["admin"],
      });

      const meta = new MetadataService(sourceDb);
      const app = await meta.createApp({ apiName: "crm", label: "CRM" }, admin.id);
      const model = await meta.createModel(
        app.id,
        {
          apiName: "contact",
          label: "Contact",
          scope: "company",
          fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
        },
        admin.id,
      );

      const mainCompany = await sourceDb
        .selectFrom("_sys_companies")
        .select(["id"])
        .where("code", "=", "MAIN")
        .executeTakeFirstOrThrow();

      const records = new RecordService(sourceDb, new ModelRuntimeCache());
      const created = await records.createRecord(
        "crm",
        "contact",
        { name: "Alice Backup" },
        admin.id,
        undefined,
        mainCompany.id,
      );

      const dumpPath = "/tmp/sm-o04.dump";
      const dumpRes = await container.exec([
        "pg_dump",
        "-U",
        container.getUsername(),
        "-d",
        container.getDatabase(),
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "-f",
        dumpPath,
      ]);
      expect(dumpRes.exitCode).toBe(0);

      const listRes = await container.exec(["pg_restore", "--list", dumpPath]);
      expect(listRes.exitCode).toBe(0);
      expect(listRes.output).toContain("_sys_models");

      const restoredDbName = "restored_silver_moon";
      const adminClient = new Client({ connectionString: sourceUri });
      await adminClient.connect();
      try {
        await adminClient.query(`CREATE DATABASE "${restoredDbName}"`);
      } finally {
        await adminClient.end();
      }

      const restoreRes = await container.exec([
        "pg_restore",
        "--no-owner",
        "--no-privileges",
        "-U",
        container.getUsername(),
        "-d",
        restoredDbName,
        dumpPath,
      ]);
      expect(restoreRes.exitCode).toBe(0);

      const restoredUri = replaceDatabaseInUri(sourceUri, restoredDbName);
      restoredDb = createDb(restoredUri);
      await runMigrations(restoredDb);

      const restoredRecords = new RecordService(restoredDb, new ModelRuntimeCache());
      const fetched = await restoredRecords.getRecord(
        "crm",
        "contact",
        created.id,
        undefined,
        mainCompany.id,
      );
      expect(fetched.name).toBe("Alice Backup");

      const restoredUser = await restoredDb
        .selectFrom("_sys_users")
        .select(["email"])
        .where("email", "=", "backup-admin@example.com")
        .executeTakeFirst();
      expect(restoredUser?.email).toBe("backup-admin@example.com");

      const verification = await verifyModel(restoredDb, model.id);
      expect(verification.clean).toBe(true);
    } finally {
      if (restoredDb) {
        await restoredDb.destroy();
      }
      await sourceDb.destroy();
      await container.stop();
    }
  }, 60_000);

  it("O05: docker-compose.prod.yml enforces production security invariants and silver-moon-* container naming", () => {
    const compose = fs.readFileSync(path.join(REPO_ROOT, "docker-compose.prod.yml"), "utf8");
    expect(compose).toContain("container_name: silver-moon-postgres");
    expect(compose).toContain("container_name: silver-moon-server");
    expect(compose).toContain("container_name: silver-moon-caddy");
    expect(compose).toContain('NODE_ENV: "production"');
    expect(compose).toContain('ENABLE_DEV_AUTH: "false"');
    expect(compose).toContain('DEV_AUTH_ALLOW_REMOTE: "false"');
    expect(compose).toContain('TRUST_PROXY: "true"');
    expect(compose).toContain('HOST: "0.0.0.0"');
    expect(compose).toContain("restart: unless-stopped");
    expect(compose).toContain("healthcheck:");

    // Postgres must never publish host ports in production compose
    const postgresSection = compose.split("  server:")[0] ?? "";
    expect(postgresSection).not.toContain("ports:");
    expect(postgresSection).not.toContain("5432:5432");
  });

  it("O06: open-source hygiene files, AGPL-3.0 LICENSE, and DEPLOY.md exist with zero leaked secrets or placeholders", () => {
    const license = fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8");
    expect(license).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
    expect(license).toContain("Version 3, 19 November 2007");

    const requiredFiles = [
      "README.md",
      "CONTRIBUTING.md",
      "SECURITY.md",
      "CODE_OF_CONDUCT.md",
      "docs/DEPLOY.md",
      ".env.prod.example",
      "Dockerfile",
      ".dockerignore",
      "scripts/backup.sh",
      "scripts/restore.sh",
    ];

    for (const relPath of requiredFiles) {
      const fullPath = path.join(REPO_ROOT, relPath);
      expect(fs.existsSync(fullPath), `${relPath} must exist`).toBe(true);
      const content = fs.readFileSync(fullPath, "utf8");
      expect(content).not.toContain(TEST_DEV_TOKEN);
      for (const forbidden of FORBIDDEN_DEV_TOKENS) {
        expect(content).not.toContain(forbidden);
      }
    }

    const prodExample = fs.readFileSync(path.join(REPO_ROOT, ".env.prod.example"), "utf8");
    expect(prodExample).not.toContain("erp_dev_password");
  });
});
