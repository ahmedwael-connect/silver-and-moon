import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("UserService & bootstrap CLI (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let users: UserService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    users = new UserService(db, 1024);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("A17: createUser normalizes email to lowercase, rejects duplicate (any case) with EMAIL_TAKEN, and never returns hash", async () => {
    const created = await users.createUser({
      email: "  Alice.Smith@Example.COM ",
      displayName: "Alice",
      password: "super-secret-password-123",
      roles: ["reader"],
    });

    expect(created.email).toBe("alice.smith@example.com");
    expect("password_hash" in created).toBe(false);
    expect("passwordHash" in created).toBe(false);

    const listed = await users.listUsers();
    expect(listed.some((u) => u.id === created.id)).toBe(true);
    for (const u of listed) {
      expect("password_hash" in u).toBe(false);
      expect("passwordHash" in u).toBe(false);
    }

    await expect(
      users.createUser({
        email: "ALICE.SMITH@example.com",
        displayName: "Dup",
        password: "another-secret-password",
        roles: [],
      }),
    ).rejects.toMatchObject({ code: "EMAIL_TAKEN", statusCode: 409 });
  });

  it("A19: last-admin protection blocks deactivating or demoting the last active admin, allows when another active admin exists", async () => {
    const admin1 = await users.createUser({
      email: "admin1@example.com",
      displayName: "Admin 1",
      password: "admin-1-password-123",
      roles: ["admin"],
    });

    await expect(users.updateUser(admin1.id, { isActive: false })).rejects.toMatchObject({
      code: "LAST_ADMIN",
      statusCode: 409,
    });
    await expect(users.updateUser(admin1.id, { roles: ["reader"] })).rejects.toMatchObject({
      code: "LAST_ADMIN",
      statusCode: 409,
    });

    const admin2 = await users.createUser({
      email: "admin2@example.com",
      displayName: "Admin 2",
      password: "admin-2-password-123",
      roles: ["admin"],
    });

    // Now admin1 can be demoted because admin2 is an active admin
    const demoted = await users.updateUser(admin1.id, { roles: ["reader"] });
    expect(demoted.roles).toEqual(["reader"]);

    // admin2 is now the last active admin
    await expect(users.updateUser(admin2.id, { isActive: false })).rejects.toMatchObject({
      code: "LAST_ADMIN",
      statusCode: 409,
    });
  });

  it("A22: bootstrap CLI creates an admin from stdin password, refuses duplicate email, and never echoes password", async () => {
    const serverDir = resolve(process.cwd());
    const secret = "cli-bootstrap-secret-999";

    const res = spawnSync(
      "pnpm",
      [
        "admin:create",
        "--email",
        "cli-admin@example.com",
        "--name",
        "CLI Admin",
        "--password-stdin",
      ],
      {
        cwd: serverDir,
        input: `${secret}\n`,
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: container.getConnectionUri(),
          SCRYPT_N: "1024",
        },
      },
    );

    expect(res.status).toBe(0);
    expect(res.stdout).not.toContain(secret);
    expect(res.stderr).not.toContain(secret);
    expect(res.stdout).toContain("cli-admin@example.com");

    const all = await users.listUsers();
    const cliUser = all.find((u) => u.email === "cli-admin@example.com");
    expect(cliUser?.roles).toEqual(["admin"]);

    // Duplicate email fails non-zero
    const dup = spawnSync(
      "pnpm",
      ["admin:create", "--email", "cli-admin@example.com", "--password-stdin"],
      {
        cwd: serverDir,
        input: `${secret}\n`,
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: container.getConnectionUri(),
          SCRYPT_N: "1024",
        },
      },
    );
    expect(dup.status).not.toBe(0);
    expect(dup.stderr).not.toContain(secret);
  });
});
