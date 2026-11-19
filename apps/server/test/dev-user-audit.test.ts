import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("M4.2 Carry-over X02 — Dev user auth events and audit IDs", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let users: UserService;
  let app: FastifyInstance;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    users = new UserService(db, 1024);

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

  it("X02: company admin actions by a dev user write auth events without error", async () => {
    // 1. POST /admin/companies as dev-admin
    const createCoRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: "Bearer dev-admin-token" },
      payload: { name: "Alexandria Branch", code: "ALEX" },
    });
    expect(createCoRes.statusCode).toBe(201);
    const alexId = createCoRes.json().data.id as string;

    // 2. PATCH /admin/companies/:id as dev-admin
    const patchCoRes = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${alexId}`,
      headers: { authorization: "Bearer dev-admin-token" },
      payload: { name: "Alexandria HQ" },
    });
    expect(patchCoRes.statusCode).toBe(200);

    // 3. Create user via /admin/users and update memberships via PUT /admin/users/:id/companies as dev-admin
    const createUserRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: "Bearer dev-admin-token" },
      payload: {
        email: "dev-target@example.com",
        displayName: "Dev Target",
        password: "target-password-1234",
        roles: ["reader"],
      },
    });
    expect(createUserRes.statusCode).toBe(201);
    const targetUserId = createUserRes.json().data.id as string;

    const setMembershipsRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUserId}/companies`,
      headers: { authorization: "Bearer dev-admin-token" },
      payload: { companyIds: [alexId], defaultCompanyId: alexId },
    });
    expect(setMembershipsRes.statusCode).toBe(200);

    // 4. POST /auth/logout and POST /auth/logout-all as dev-admin
    const logoutRes = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { authorization: "Bearer dev-admin-token" },
    });
    expect(logoutRes.statusCode).toBe(200);

    const logoutAllRes = await app.inject({
      method: "POST",
      url: "/auth/logout-all",
      headers: { authorization: "Bearer dev-admin-token" },
    });
    expect(logoutAllRes.statusCode).toBe(200);

    // Verify _sys_auth_events rows written by dev-admin
    const events = await db
      .selectFrom("_sys_auth_events")
      .select(["event", "user_id", "detail"])
      .orderBy("at", "asc")
      .execute();

    const createdEvent = events.find((e) => e.event === "company_created");
    expect(createdEvent).toBeDefined();
    expect(createdEvent?.user_id).toBeNull();
    expect(createdEvent?.detail).toMatchObject({
      actorId: "dev-admin",
      code: "ALEX",
    });

    const updatedEvent = events.find((e) => e.event === "company_updated");
    expect(updatedEvent).toBeDefined();
    expect(updatedEvent?.user_id).toBeNull();
    expect(updatedEvent?.detail).toMatchObject({
      actorId: "dev-admin",
      code: "ALEX",
    });

    const membershipEvent = events.find((e) => e.event === "membership_changed");
    expect(membershipEvent).toBeDefined();
    expect(membershipEvent?.user_id).toBe(targetUserId);
    expect(membershipEvent?.detail).toMatchObject({
      actorId: "dev-admin",
    });

    const logoutEvent = events.find((e) => e.event === "logout");
    expect(logoutEvent).toBeDefined();
    expect(logoutEvent?.user_id).toBeNull();
    expect(logoutEvent?.detail).toMatchObject({
      actorId: "dev-admin",
    });

    const logoutAllEvent = events.find((e) => e.event === "logout_all");
    expect(logoutAllEvent).toBeDefined();
    expect(logoutAllEvent?.user_id).toBeNull();
    expect(logoutAllEvent?.detail).toMatchObject({
      actorId: "dev-admin",
    });
    expect(users).toBeDefined();
  });
});
