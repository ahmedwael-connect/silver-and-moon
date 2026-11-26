import {
  AdminCompanyListResponseSchema,
  AdminUserDetailResponseSchema,
  AdminUserListResponseSchema,
  CompanyMemberListResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const SECRET_MARKERS = [
  "passwordHash",
  "password_hash",
  "scrypt",
  "token_hash",
  "tokenHash",
  "erp_session",
  "admin-secret-pw-1234",
  "reader-secret-pw-1234",
];

function assertNoSecretsInPayload(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const marker of SECRET_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

describe("M4.5a Admin Users & Companies Backend Gate (U01–U05)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;
  let companies: CompanyService;
  let adminToken: string;
  let readerToken: string;
  let mainCompanyId: string;
  let branchCompanyId: string;
  let aliceId: string;
  let bobId: string;
  let charlieId: string;
  let queryCount = 0;

  beforeAll(async () => {
    container = await createTestDatabase();
    const rawDb = createDb(container.getConnectionUri());
    db = rawDb.withPlugin({
      transformQuery(args) {
        queryCount += 1;
        return args.node;
      },
      transformResult(args) {
        return Promise.resolve(args.result);
      },
    });

    users = new UserService(db, 1024);
    companies = new CompanyService(db);

    const existingCompanies = await companies.listCompanies();
    const main = existingCompanies.find((c) => c.code === "MAIN");
    expect(main).toBeDefined();
    mainCompanyId = main?.id ?? "";

    const branch = await companies.createCompany({ name: "Branch Office", code: "BR1" });
    branchCompanyId = branch.id;

    const admin = await users.createUser({
      email: "admin@example.com",
      displayName: "Zara Admin",
      password: "admin-secret-pw-1234",
      roles: ["admin"],
      companyIds: [mainCompanyId, branchCompanyId],
      defaultCompanyId: mainCompanyId,
    });
    expect(admin.id).toBeTruthy();

    const alice = await users.createUser({
      email: "alice@example.com",
      displayName: "Alice Manager",
      password: "reader-secret-pw-1234",
      roles: ["manager", "sales"],
      companyIds: [mainCompanyId, branchCompanyId],
      defaultCompanyId: branchCompanyId,
    });
    aliceId = alice.id;

    const bob = await users.createUser({
      email: "bob_analyst@example.com",
      displayName: "bob_100% analyst",
      password: "reader-secret-pw-1234",
      roles: ["reader"],
      companyIds: [mainCompanyId],
      defaultCompanyId: mainCompanyId,
    });
    bobId = bob.id;

    const charlie = await users.createUser({
      email: "charlie@example.com",
      displayName: "Charlie Inactive",
      password: "reader-secret-pw-1234",
      roles: ["reader"],
      companyIds: [branchCompanyId],
      defaultCompanyId: branchCompanyId,
    });
    charlieId = charlie.id;
    await users.updateUser(charlieId, { isActive: false });

    app = await buildApp({
      db,
      scryptN: 1024,
      logLevel: "silent",
    });

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin@example.com", password: "admin-secret-pw-1234" },
    });
    expect(adminLogin.statusCode).toBe(200);
    adminToken = adminLogin.json().token as string;

    const readerLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "bob_analyst@example.com", password: "reader-secret-pw-1234" },
    });
    expect(readerLogin.statusCode).toBe(200);
    readerToken = readerLogin.json().token as string;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("U01: GET /admin/users supports search, isActive, paging, stable order, bounded queries, zero secrets, and admin auth", async () => {
    // 401 anonymous & 403 non-admin
    const anonRes = await app.inject({ method: "GET", url: "/admin/users" });
    expect(anonRes.statusCode).toBe(401);

    const forbiddenRes = await app.inject({
      method: "GET",
      url: "/admin/users",
      headers: { authorization: `Bearer ${readerToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Full list with total + query count check (at most 3 queries for list + auth session lookup)
    queryCount = 0;
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/users?withTotal=true",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listRes.statusCode).toBe(200);
    const parsed = AdminUserListResponseSchema.parse(listRes.json());
    assertNoSecretsInPayload(listRes.json());

    // Stable order: lower(displayName), then id
    expect(parsed.data.map((u) => u.displayName)).toEqual([
      "Alice Manager",
      "bob_100% analyst",
      "Charlie Inactive",
      "Zara Admin",
    ]);
    expect(parsed.page).toEqual({ limit: 50, offset: 0, hasMore: false, total: 4 });

    const aliceRow = parsed.data.find((u) => u.id === aliceId);
    expect(aliceRow?.roles).toEqual(["manager", "sales"]);
    expect(aliceRow?.companies).toEqual([
      { id: branchCompanyId, code: "BR1", name: "Branch Office", isDefault: true },
      { id: mainCompanyId, code: "MAIN", name: "Main Company", isDefault: false },
    ]);

    // Verify bounded query count directly on service (<= 3 queries)
    queryCount = 0;
    await users.listAdminUsers({ withTotal: "true", limit: "50", offset: "0" });
    expect(queryCount).toBeLessThanOrEqual(3);

    // Case-insensitive search on email and displayName, escaping % and _
    const searchName = await app.inject({
      method: "GET",
      url: "/admin/users?q=ALICE",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(AdminUserListResponseSchema.parse(searchName.json()).data.map((u) => u.id)).toEqual([
      aliceId,
    ]);

    const searchEscaped = await app.inject({
      method: "GET",
      url: "/admin/users?q=bob_100%25",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(AdminUserListResponseSchema.parse(searchEscaped.json()).data.map((u) => u.id)).toEqual([
      bobId,
    ]);

    // isActive filter
    const inactiveRes = await app.inject({
      method: "GET",
      url: "/admin/users?isActive=false&withTotal=true",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const inactiveBody = AdminUserListResponseSchema.parse(inactiveRes.json());
    expect(inactiveBody.data.map((u) => u.id)).toEqual([charlieId]);
    expect(inactiveBody.page.total).toBe(1);

    // Paging with hasMore
    const page1 = await app.inject({
      method: "GET",
      url: "/admin/users?limit=2&offset=0&withTotal=true",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const p1Body = AdminUserListResponseSchema.parse(page1.json());
    expect(p1Body.data).toHaveLength(2);
    expect(p1Body.page).toEqual({ limit: 2, offset: 0, hasMore: true, total: 4 });

    const page2 = await app.inject({
      method: "GET",
      url: "/admin/users?limit=2&offset=2&withTotal=true",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const p2Body = AdminUserListResponseSchema.parse(page2.json());
    expect(p2Body.data).toHaveLength(2);
    expect(p2Body.page).toEqual({ limit: 2, offset: 2, hasMore: false, total: 4 });
  });

  it("U02: Invalid paging and filter query parameters return 400 VALIDATION_FAILED with field details", async () => {
    const badQueries = [
      "limit=201",
      "limit=0",
      "limit=-5",
      "limit=abc",
      "limit=1.5",
      "offset=-1",
      "offset=nope",
      "withTotal=maybe",
    ];

    for (const qs of badQueries) {
      const usersRes = await app.inject({
        method: "GET",
        url: `/admin/users?${qs}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(usersRes.statusCode).toBe(400);
      expect(usersRes.json().error.code).toBe("VALIDATION_FAILED");
      expect(Array.isArray(usersRes.json().error.details)).toBe(true);
      expect(usersRes.json().error.details.length).toBeGreaterThan(0);

      const membersRes = await app.inject({
        method: "GET",
        url: `/admin/companies/${mainCompanyId}/members?${qs}`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(membersRes.statusCode).toBe(400);
      expect(membersRes.json().error.code).toBe("VALIDATION_FAILED");
      expect(Array.isArray(membersRes.json().error.details)).toBe(true);
      expect(membersRes.json().error.details.length).toBeGreaterThan(0);
    }

    const badActive = await app.inject({
      method: "GET",
      url: "/admin/users?isActive=yes",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(badActive.statusCode).toBe(400);
    expect(badActive.json().error.code).toBe("VALIDATION_FAILED");
    expect(badActive.json().error.details[0].field).toBe("isActive");
  });

  it("U03: GET /admin/users/:id returns full user DTO, 404 USER_NOT_FOUND for unknown id, and enforces admin auth", async () => {
    expect((await app.inject({ method: "GET", url: `/admin/users/${aliceId}` })).statusCode).toBe(
      401,
    );
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/admin/users/${aliceId}`,
          headers: { authorization: `Bearer ${readerToken}` },
        })
      ).statusCode,
    ).toBe(403);

    const res = await app.inject({
      method: "GET",
      url: `/admin/users/${aliceId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = AdminUserDetailResponseSchema.parse(res.json());
    assertNoSecretsInPayload(res.json());
    expect(parsed.data.email).toBe("alice@example.com");
    expect(parsed.data.roles).toEqual(["manager", "sales"]);
    expect(parsed.data.companies).toHaveLength(2);

    const missing = await app.inject({
      method: "GET",
      url: "/admin/users/00000000-0000-0000-0000-000000000000",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("USER_NOT_FOUND");

    const invalidUuid = await app.inject({
      method: "GET",
      url: "/admin/users/not-a-uuid",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(invalidUuid.statusCode).toBe(404);
    expect(invalidUuid.json().error.code).toBe("USER_NOT_FOUND");
  });

  it("U04: GET /admin/companies returns accurate memberCount including inactive users and updates after membership changes", async () => {
    expect((await app.inject({ method: "GET", url: "/admin/companies" })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: "/admin/companies",
          headers: { authorization: `Bearer ${readerToken}` },
        })
      ).statusCode,
    ).toBe(403);

    const beforeRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(beforeRes.statusCode).toBe(200);
    const before = AdminCompanyListResponseSchema.parse(beforeRes.json());
    const mainBefore = before.data.find((c) => c.id === mainCompanyId);
    const branchBefore = before.data.find((c) => c.id === branchCompanyId);
    // MAIN: admin + alice + bob = 3; BR1: admin + alice + charlie (inactive) = 3
    expect(mainBefore?.memberCount).toBe(3);
    expect(branchBefore?.memberCount).toBe(3);

    // Add bob to BR1 -> BR1 count becomes 4
    const updateRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${bobId}/companies`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { companyIds: [mainCompanyId, branchCompanyId], defaultCompanyId: mainCompanyId },
    });
    expect(updateRes.statusCode).toBe(200);

    const afterRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const after = AdminCompanyListResponseSchema.parse(afterRes.json());
    expect(after.data.find((c) => c.id === branchCompanyId)?.memberCount).toBe(4);
  });

  it("U05: GET /admin/companies/:id/members returns paged read-only members, 404 COMPANY_NOT_FOUND, and bounded query count", async () => {
    expect(
      (await app.inject({ method: "GET", url: `/admin/companies/${branchCompanyId}/members` }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `/admin/companies/${branchCompanyId}/members`,
          headers: { authorization: `Bearer ${readerToken}` },
        })
      ).statusCode,
    ).toBe(403);

    queryCount = 0;
    const membersDirect = await companies.listCompanyMembers(branchCompanyId, {
      limit: "2",
      offset: "0",
      withTotal: "true",
    });
    expect(queryCount).toBeLessThanOrEqual(3);
    expect(membersDirect.data).toHaveLength(2);
    expect(membersDirect.page).toEqual({ limit: 2, offset: 0, hasMore: true, total: 4 });

    const res = await app.inject({
      method: "GET",
      url: `/admin/companies/${branchCompanyId}/members?withTotal=true`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = CompanyMemberListResponseSchema.parse(res.json());
    assertNoSecretsInPayload(res.json());

    // Ordered by lower(displayName), id: Alice, bob, Charlie (inactive), Zara
    expect(parsed.data.map((m) => m.displayName)).toEqual([
      "Alice Manager",
      "bob_100% analyst",
      "Charlie Inactive",
      "Zara Admin",
    ]);
    expect(parsed.data.find((m) => m.userId === aliceId)?.isDefault).toBe(true);
    expect(parsed.data.find((m) => m.userId === charlieId)?.isActive).toBe(false);

    const notFound = await app.inject({
      method: "GET",
      url: "/admin/companies/00000000-0000-0000-0000-000000000000/members",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json().error.code).toBe("COMPANY_NOT_FOUND");

    const invalidId = await app.inject({
      method: "GET",
      url: "/admin/companies/not-a-uuid/members",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(invalidId.statusCode).toBe(404);
    expect(invalidId.json().error.code).toBe("COMPANY_NOT_FOUND");
  });
});
