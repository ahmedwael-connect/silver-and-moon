import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Auth + Data API integration", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    const users = new UserService(db, 1024);
    await users.createUser({
      email: "boss@example.com",
      displayName: "Boss",
      password: "boss-password-1234",
      roles: ["admin"],
    });
    await users.createUser({
      email: "reader@example.com",
      displayName: "Reader",
      password: "reader-password-1234",
      roles: ["reader"],
    });

    app = await buildApp({
      db,
      enableDevAuth: false,
      appOrigin: "https://erp.example.com",
      scryptN: 1024,
      logLevel: "silent",
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("A26: session user sets createdBy to UUID, DB read-only role is denied writes, and DB admin role has full access", async () => {
    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "boss@example.com", password: "boss-password-1234" },
    });
    const adminAuth = adminLogin.json() as { token: string; user: { id: string } };

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: { apiName: "crm", label: "CRM" },
    });
    const appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: {
        scope: "shared",
        apiName: "lead",
        label: "Lead",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    const modelId = (modelRes.json() as { id: string }).id;

    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: {
        role: "reader",
        modelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });

    // Admin creates record -> createdBy is admin UUID
    const created = await app.inject({
      method: "POST",
      url: "/data/crm/lead",
      headers: { authorization: `Bearer ${adminAuth.token}` },
      payload: { name: "Acme" },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as { data: { createdBy: string } }).data.createdBy).toBe(
      adminAuth.user.id,
    );

    // DB reader role can read, denied write
    const readerLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "reader@example.com", password: "reader-password-1234" },
    });
    const readerToken = (readerLogin.json() as { token: string }).token;

    expect(
      (
        await app.inject({
          method: "GET",
          url: "/data/crm/lead",
          headers: { authorization: `Bearer ${readerToken}` },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/data/crm/lead",
          headers: { authorization: `Bearer ${readerToken}` },
          payload: { name: "Blocked" },
        })
      ).statusCode,
    ).toBe(403);
  });
});
