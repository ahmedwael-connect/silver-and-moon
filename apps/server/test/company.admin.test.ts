import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

describe("Companies & Memberships (C15–C20, C28)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let users: UserService;
  let app: FastifyInstance;
  let adminToken: string;
  let readerToken: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    users = new UserService(db, 1024);
    await users.createUser({
      email: "co-admin@example.com",
      displayName: "Company Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });
    await users.createUser({
      email: "co-reader@example.com",
      displayName: "Company Reader",
      password: "reader-password-1234",
      roles: ["reader"],
    });

    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "dev-admin-token",
      devUsers: [
        { token: "dev-all-co", id: "dev-all", roles: ["reader"] },
        { token: "dev-sub-co", id: "dev-sub", roles: ["reader"], companies: ["CAIRO"] },
      ],
      scryptN: 1024,
      logLevel: "silent",
    });

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "co-admin@example.com", password: "admin-password-1234" },
    });
    adminToken = adminLogin.json().token as string;

    const readerLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "co-reader@example.com", password: "reader-password-1234" },
    });
    readerToken = readerLogin.json().token as string;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("C15: create company validates name/code, enforces case-insensitive unique code, and is admin-only", async () => {
    const nonAdmin = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${readerToken}` },
      payload: { name: "Forbidden Co", code: "FORBID" },
    });
    expect(nonAdmin.statusCode).toBe(403);

    const badCode = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Bad Code Co", code: "bad code!" },
    });
    expect(badCode.statusCode).toBe(400);

    const created = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Cairo Branch", code: "cairo" },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().data.code).toBe("CAIRO");
    expect(created.json().data.name).toBe("Cairo Branch");

    const dup = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Cairo Duplicate", code: "Cairo" },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe("COMPANY_CODE_TAKEN");

    const event = await db
      .selectFrom("_sys_auth_events")
      .select("event")
      .where("event", "=", "company_created")
      .executeTakeFirst();
    expect(event?.event).toBe("company_created");
  });

  it("C16: update company renames, deactivates, blocks deactivating last active company, and rejects parentId", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const companies = listRes.json().data as Array<{ id: string; code: string; isActive: boolean }>;
    const mainCo = companies.find((c) => c.code === "MAIN");
    const cairoCo = companies.find((c) => c.code === "CAIRO");
    expect(mainCo).toBeDefined();
    expect(cairoCo).toBeDefined();
    if (!mainCo || !cairoCo) {
      return;
    }

    const withParent = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${cairoCo.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Cairo HQ", parentId: mainCo.id },
    });
    expect(withParent.statusCode).toBe(400);

    const renamed = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${cairoCo.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Cairo HQ", isActive: false },
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json().data.name).toBe("Cairo HQ");
    expect(renamed.json().data.isActive).toBe(false);

    // Only MAIN remains active -> deactivating MAIN must fail with 409 LAST_COMPANY
    const lastCoRes = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${mainCo.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: false },
    });
    expect(lastCoRes.statusCode).toBe(409);
    expect(lastCoRes.json().error.code).toBe("LAST_COMPANY");

    // Re-activate Cairo for subsequent tests
    const reactivate = await app.inject({
      method: "PATCH",
      url: `/admin/companies/${cairoCo.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { isActive: true },
    });
    expect(reactivate.statusCode).toBe(200);
  });

  it("C17: there is no delete company route", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const cairoCo = (listRes.json().data as Array<{ id: string; code: string }>).find(
      (c) => c.code === "CAIRO",
    );
    expect(cairoCo).toBeDefined();

    const delRes = await app.inject({
      method: "DELETE",
      url: `/admin/companies/${cairoCo?.id}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect([404, 405]).toContain(delRes.statusCode);
  });

  it("C18: replace memberships enforces single default in set, rejects unknown company, and allows empty set", async () => {
    const dubaiRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: "Alpha Dubai", code: "DUBAI" },
    });
    expect(dubaiRes.statusCode).toBe(201);
    const dubaiId = dubaiRes.json().data.id as string;

    const listRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const companies = listRes.json().data as Array<{ id: string; code: string }>;
    const mainId = companies.find((c) => c.code === "MAIN")?.id as string;
    const cairoId = companies.find((c) => c.code === "CAIRO")?.id as string;

    const targetUser = await users.createUser({
      email: "member-test@example.com",
      displayName: "Member Test",
      password: "member-password-1234",
      roles: ["reader"],
    });

    // Default not in set -> 400
    const badDefault = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [mainId], defaultCompanyId: dubaiId },
    });
    expect(badDefault.statusCode).toBe(400);

    // Unknown company -> 404 COMPANY_NOT_FOUND
    const unknownCo = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: ["00000000-0000-0000-0000-000000000000"] },
    });
    expect(unknownCo.statusCode).toBe(404);
    expect(unknownCo.json().error.code).toBe("COMPANY_NOT_FOUND");

    // Set [MAIN, CAIRO] with explicit default CAIRO
    const set1 = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [mainId, cairoId], defaultCompanyId: cairoId },
    });
    expect(set1.statusCode).toBe(200);
    const m1 = set1.json().data as Array<{ id: string; isDefault: boolean }>;
    expect(m1.filter((m) => m.isDefault)).toHaveLength(1);
    expect(m1.find((m) => m.id === cairoId)?.isDefault).toBe(true);

    // Replace with [DUBAI, MAIN] omitting defaultCompanyId -> old default (CAIRO) gone, picks first by name (Alpha Dubai)
    const set2 = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [mainId, dubaiId] },
    });
    expect(set2.statusCode).toBe(200);
    const m2 = set2.json().data as Array<{ id: string; code: string; isDefault: boolean }>;
    expect(m2.filter((m) => m.isDefault)).toHaveLength(1);
    expect(m2.find((m) => m.code === "DUBAI")?.isDefault).toBe(true);

    // Empty set allowed
    const setEmpty = await app.inject({
      method: "PUT",
      url: `/admin/users/${targetUser.id}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [] },
    });
    expect(setEmpty.statusCode).toBe(200);
    expect(setEmpty.json().data).toEqual([]);
  });

  it("C19: createUser without companyIds joins oldest active company as default; explicit list honored", async () => {
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const companies = listRes.json().data as Array<{ id: string; code: string }>;
    const mainId = companies.find((c) => c.code === "MAIN")?.id as string;
    const cairoId = companies.find((c) => c.code === "CAIRO")?.id as string;

    const uDefault = await users.createUser({
      email: "u-default@example.com",
      displayName: "U Default",
      password: "user-password-1234",
      roles: ["reader"],
    });
    const login1 = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: uDefault.email, password: "user-password-1234" },
    });
    const me1 = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${login1.json().token as string}` },
    });
    expect(me1.json().companies).toEqual([
      expect.objectContaining({ id: mainId, code: "MAIN", isDefault: true }),
    ]);

    const uExplicit = await users.createUser({
      email: "u-explicit@example.com",
      displayName: "U Explicit",
      password: "user-password-1234",
      roles: ["reader"],
      companyIds: [mainId, cairoId],
      defaultCompanyId: cairoId,
    });
    const login2 = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: uExplicit.email, password: "user-password-1234" },
    });
    const me2 = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${login2.json().token as string}` },
    });
    const me2Cos = me2.json().companies as Array<{ id: string; isDefault: boolean }>;
    expect(me2Cos).toHaveLength(2);
    expect(me2Cos.find((c) => c.id === cairoId)?.isDefault).toBe(true);
    expect(me2Cos.find((c) => c.id === mainId)?.isDefault).toBe(false);
  });

  it("C20: /auth/me lists memberships with isDefault", async () => {
    const meRes = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().companies).toEqual([
      expect.objectContaining({
        code: "MAIN",
        name: "Main Company",
        isDefault: true,
      }),
    ]);
  });

  it("C28: dev users have implicit membership in all active companies unless companies restricts them", async () => {
    const devAllMe = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: "Bearer dev-all-co" },
    });
    expect(devAllMe.statusCode).toBe(200);
    const allCos = devAllMe.json().companies as Array<{ code: string; isDefault: boolean }>;
    expect(allCos.map((c) => c.code)).toContain("MAIN");
    expect(allCos.map((c) => c.code)).toContain("CAIRO");
    expect(allCos.find((c) => c.code === "MAIN")?.isDefault).toBe(true);

    const devSubMe = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: "Bearer dev-sub-co" },
    });
    expect(devSubMe.statusCode).toBe(200);
    expect(devSubMe.json().companies).toEqual([
      expect.objectContaining({ code: "CAIRO", isDefault: true }),
    ]);
  });
});
