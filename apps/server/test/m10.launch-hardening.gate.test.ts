import {
  ChangeOwnPasswordInputSchema,
  PLATFORM_VERSION,
  PRINT_DOCUMENT_CSP,
  UserSessionListResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { SESSION_COOKIE_NAME } from "../src/auth/provider.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m10-admin-01";
const APP_ORIGIN = "http://localhost:5173";

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const h of headers) {
    const match = new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`).exec(h);
    if (match?.[1]) {
      return `${SESSION_COOKIE_NAME}=${match[1]}`;
    }
  }
  throw new Error("Missing erp_session Set-Cookie header");
}

describe("M10 Launch Hardening & Self-Service Account Security Gate (O07-O12)", () => {
  let pg: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let companyId: string;
  let aliceId: string;
  let bobId: string;

  beforeAll(async () => {
    pg = await createTestDatabase();
    db = createDb(pg.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      appOrigin: APP_ORIGIN,
      cookieSecure: false,
      scryptN: 1024,
      enableDevAuth: true,
      devUsers: [{ token: ADMIN_TOKEN, id: "dev-admin-m10", roles: ["admin"] }],
    });
    await app.ready();

    const compRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "ALPHA", name: "Alpha Corp" },
    });
    expect(compRes.statusCode).toBe(201);
    companyId = (compRes.json() as { data: { id: string } }).data.id;

    const users = new UserService(db, 1024);
    const alice = await users.createUser({
      email: "alice.m10@example.com",
      displayName: "Alice M10",
      password: "InitialPassword!123",
      roles: ["admin", "user"],
      companyIds: [companyId],
      defaultCompanyId: companyId,
    });
    aliceId = alice.id;

    const bob = await users.createUser({
      email: "bob.m10@example.com",
      displayName: "Bob M10",
      password: "BobPassword!1234",
      roles: ["user"],
      companyIds: [companyId],
      defaultCompanyId: companyId,
    });
    bobId = bob.id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await pg.stop();
  });

  async function loginAs(email: string, password: string, userAgent: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { "user-agent": userAgent },
      payload: { email, password },
    });
    expect(res.statusCode).toBe(200);
    return extractSessionCookie(res.headers["set-cookie"]);
  }

  it("O07: Server onSend sets security headers and preserves PRINT_DOCUMENT_CSP on print HTML responses", async () => {
    const healthRes = await app.inject({ method: "GET", url: "/health" });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(healthRes.headers["x-frame-options"]).toBe("DENY");
    expect(healthRes.headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(healthRes.headers["permissions-policy"]).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(healthRes.headers["content-security-policy"]).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );

    // Create a minimal app/model/record/print-template to verify PRINT_DOCUMENT_CSP is preserved
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: "m10_print", label: "M10 Print" },
    });
    expect(appRes.statusCode).toBe(201);
    const appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "note",
        label: "Note",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelId = (modelRes.json() as { id: string }).id;

    const permRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "admin",
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: true,
      },
    });
    expect(permRes.statusCode).toBe(200);

    const recRes = await app.inject({
      method: "POST",
      url: "/data/m10_print/note",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
      payload: { title: "Hello Print" },
    });
    expect(recRes.statusCode).toBe(201);
    const recordId = (recRes.json() as { data: { id: string } }).data.id;

    const tplRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "basic_note",
        label: "Basic Note",
        htmlBody: "<h1>{{record.title}}</h1>",
        css: "h1 { color: black; }",
      },
    });
    expect(tplRes.statusCode).toBe(201);

    const printHtmlRes = await app.inject({
      method: "GET",
      url: `/data/m10_print/note/${recordId}/print/basic_note?format=html`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyId },
    });
    expect(printHtmlRes.statusCode).toBe(200);
    expect(printHtmlRes.headers["content-security-policy"]).toBe(PRINT_DOCUMENT_CSP);
    expect(printHtmlRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(printHtmlRes.headers["x-frame-options"]).toBe("DENY");
  });

  it('O08: GET /health returns "version": "1.0.0"', async () => {
    expect(PLATFORM_VERSION).toBe("1.0.0");
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: "ok",
      db: "up",
      version: "1.0.0",
    });
  });

  it("O09: GET /me/sessions returns active non-expired sessions ordered by created_at DESC with isCurrent and zero token_hash", async () => {
    const cookie1 = await loginAs("alice.m10@example.com", "InitialPassword!123", "Agent-One");
    await new Promise((r) => setTimeout(r, 15));
    const cookie2 = await loginAs("alice.m10@example.com", "InitialPassword!123", "Agent-Two");

    // Insert an expired session for Alice to verify it is excluded
    await db
      .insertInto("_sys_sessions")
      .values({
        token_hash: "expired_hash_000000000000000000000000000000000000000000000000",
        user_id: aliceId,
        created_at: new Date(Date.now() - 86_400_000),
        last_used_at: new Date(Date.now() - 86_400_000),
        expires_at: new Date(Date.now() - 1_000),
        ip: "127.0.0.1",
        user_agent: "Expired-Agent",
      })
      .execute();

    const res = await app.inject({
      method: "GET",
      url: "/me/sessions",
      headers: { cookie: cookie2 },
    });
    expect(res.statusCode).toBe(200);
    const body = UserSessionListResponseSchema.parse(res.json());
    expect(body.data.length).toBeGreaterThanOrEqual(2);
    expect(body.data.some((s) => s.userAgent === "Expired-Agent")).toBe(false);
    expect(body.data[0]?.userAgent).toBe("Agent-Two");
    expect(body.data[0]?.isCurrent).toBe(true);
    const first = body.data.find((s) => s.userAgent === "Agent-One");
    expect(first?.isCurrent).toBe(false);

    // Ensure token_hash never appears in the JSON payload
    const rawText = JSON.stringify(res.json());
    expect(rawText).not.toContain("token_hash");
    expect(rawText).not.toContain("tokenHash");

    // Clean up cookie1 check
    const me1 = await app.inject({
      method: "GET",
      url: "/me",
      headers: { cookie: cookie1 },
    });
    expect(me1.statusCode).toBe(200);
  });

  it("O10: DELETE /me/sessions/others revokes all other sessions, keeps current valid, and logs sessions_revoked", async () => {
    const cookieA = await loginAs("alice.m10@example.com", "InitialPassword!123", "Keep-Me");
    const cookieB = await loginAs("alice.m10@example.com", "InitialPassword!123", "Revoke-Me");

    const delRes = await app.inject({
      method: "DELETE",
      url: "/me/sessions/others",
      headers: { cookie: cookieA, origin: APP_ORIGIN },
    });
    expect(delRes.statusCode).toBe(200);
    expect((delRes.json() as { ok: boolean; revokedCount: number }).ok).toBe(true);
    expect((delRes.json() as { ok: boolean; revokedCount: number }).revokedCount).toBeGreaterThan(
      0,
    );

    const meA = await app.inject({ method: "GET", url: "/me", headers: { cookie: cookieA } });
    expect(meA.statusCode).toBe(200);

    const meB = await app.inject({ method: "GET", url: "/me", headers: { cookie: cookieB } });
    expect(meB.statusCode).toBe(401);

    const events = await db
      .selectFrom("_sys_auth_events")
      .select(["event", "user_id"])
      .where("user_id", "=", aliceId)
      .where("event", "=", "sessions_revoked")
      .execute();
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  it("O11: DELETE /me/sessions/:sessionId revokes one owned session and returns 404 for unknown or another user's session", async () => {
    const aliceCookie1 = await loginAs("alice.m10@example.com", "InitialPassword!123", "Alice-1");
    const aliceCookie2 = await loginAs("alice.m10@example.com", "InitialPassword!123", "Alice-2");
    const bobCookie = await loginAs("bob.m10@example.com", "BobPassword!1234", "Bob-1");

    const bobSessionsRes = await app.inject({
      method: "GET",
      url: "/me/sessions",
      headers: { cookie: bobCookie },
    });
    const bobSessionId = UserSessionListResponseSchema.parse(bobSessionsRes.json()).data[0]?.id;
    expect(bobSessionId).toBeDefined();

    // Alice cannot revoke Bob's session -> 404
    const crossRes = await app.inject({
      method: "DELETE",
      url: `/me/sessions/${bobSessionId}`,
      headers: { cookie: aliceCookie1, origin: APP_ORIGIN },
    });
    expect(crossRes.statusCode).toBe(404);

    // Non-existent session -> 404
    const missingRes = await app.inject({
      method: "DELETE",
      url: "/me/sessions/nonexistent-id-0000",
      headers: { cookie: aliceCookie1, origin: APP_ORIGIN },
    });
    expect(missingRes.statusCode).toBe(404);

    // Alice revokes Alice-2
    const aliceSessionsRes = await app.inject({
      method: "GET",
      url: "/me/sessions",
      headers: { cookie: aliceCookie1 },
    });
    const aliceSessions = UserSessionListResponseSchema.parse(aliceSessionsRes.json()).data;
    const targetSession = aliceSessions.find((s) => s.userAgent === "Alice-2");
    expect(targetSession).toBeDefined();

    const revokeRes = await app.inject({
      method: "DELETE",
      url: `/me/sessions/${targetSession?.id}`,
      headers: { cookie: aliceCookie1, origin: APP_ORIGIN },
    });
    expect(revokeRes.statusCode).toBe(200);

    // Alice-2 is now 401; Alice-1 and Bob-1 are still 200
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: aliceCookie2 } }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: aliceCookie1 } }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: bobCookie } })).statusCode,
    ).toBe(200);
    expect(bobId).toBeTruthy();
  });

  it("O12: POST /me/password validates currentPassword/policy, rotates session cookie, revokes other sessions, and logs password_changed", async () => {
    const cookieCurrent = await loginAs(
      "alice.m10@example.com",
      "InitialPassword!123",
      "Alice-Current",
    );
    const cookieOther = await loginAs(
      "alice.m10@example.com",
      "InitialPassword!123",
      "Alice-Other",
    );

    // Wrong current password -> 401 INVALID_CREDENTIALS
    const badRes = await app.inject({
      method: "POST",
      url: "/me/password",
      headers: { cookie: cookieCurrent, origin: APP_ORIGIN },
      payload: ChangeOwnPasswordInputSchema.parse({
        currentPassword: "WrongPassword!999",
        newPassword: "NewStrongPassword!456",
      }),
    });
    expect(badRes.statusCode).toBe(401);
    expect((badRes.json() as { error: { code: string } }).error.code).toBe("INVALID_CREDENTIALS");

    // Weak password (short) -> 400
    const weakRes = await app.inject({
      method: "POST",
      url: "/me/password",
      headers: { cookie: cookieCurrent, origin: APP_ORIGIN },
      payload: {
        currentPassword: "InitialPassword!123",
        newPassword: "short",
      },
    });
    expect(weakRes.statusCode).toBe(400);

    // Valid password change
    const okRes = await app.inject({
      method: "POST",
      url: "/me/password",
      headers: { cookie: cookieCurrent, origin: APP_ORIGIN },
      payload: ChangeOwnPasswordInputSchema.parse({
        currentPassword: "InitialPassword!123",
        newPassword: "NewStrongPassword!456",
      }),
    });
    expect(okRes.statusCode).toBe(200);
    const rotatedCookie = extractSessionCookie(okRes.headers["set-cookie"]);
    expect(rotatedCookie).not.toBe(cookieCurrent);

    // Old current cookie and other cookie are both revoked
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: cookieCurrent } }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: cookieOther } }))
        .statusCode,
    ).toBe(401);

    // Rotated cookie works
    expect(
      (await app.inject({ method: "GET", url: "/me", headers: { cookie: rotatedCookie } }))
        .statusCode,
    ).toBe(200);

    // New password logs in; old password fails
    const oldLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "alice.m10@example.com", password: "InitialPassword!123" },
    });
    expect(oldLogin.statusCode).toBe(401);

    const newCookie = await loginAs(
      "alice.m10@example.com",
      "NewStrongPassword!456",
      "Alice-NewLogin",
    );
    expect(newCookie).toContain(`${SESSION_COOKIE_NAME}=`);

    const events = await db
      .selectFrom("_sys_auth_events")
      .select(["event", "user_id"])
      .where("user_id", "=", aliceId)
      .where("event", "=", "password_changed")
      .execute();
    expect(events.length).toBeGreaterThanOrEqual(1);
  });
});
