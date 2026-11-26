import {
  AdminAuthEventListResponseSchema,
  AdminRoleListResponseSchema,
  GlobalChangeLogListResponseSchema,
  ReplaceRolePermissionsResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { AuthEventLogger } from "../src/auth/events.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { MetadataService } from "../src/metadata/service.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { applyArchiveModel, planArchiveModel } from "../src/metadata/rebuild/modelOps.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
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
  "leaked-secret-value",
  "super-secret-cookie",
];

function assertNoSecrets(payload: unknown): void {
  const serialized = JSON.stringify(payload);
  for (const marker of SECRET_MARKERS) {
    expect(serialized).not.toContain(marker);
  }
}

describe("M4.5b Admin Roles, Change Log & Security Log Backend Gate (U06–U12)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;
  let metadata: MetadataService;
  let eventLogger: AuthEventLogger;
  let adminCookie: string;
  let readerCookie: string;
  let adminUserId: string;
  let salesAppId: string;
  let crmAppId: string;
  let orderModelId: string;
  let orderCodeFieldId: string;
  let contactModelId: string;
  let contactNameFieldId: string;
  let archivedModelId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    app = await buildApp({
      db,
      logLevel: "silent",
      scryptN: 1024,
      appOrigin: "http://127.0.0.1:5173",
    });
    users = new UserService(db, 1024);
    metadata = new MetadataService(db);
    eventLogger = new AuthEventLogger(db);

    const mainCompany = await db
      .selectFrom("_sys_companies")
      .select("id")
      .where("code", "=", "MAIN")
      .executeTakeFirstOrThrow();

    const admin = await users.createUser({
      email: "admin-u06@example.com",
      displayName: "Admin U06",
      password: "admin-secret-pw-1234",
      roles: ["admin"],
      companyIds: [mainCompany.id],
    });
    adminUserId = admin.id;

    await users.createUser({
      email: "reader-u06@example.com",
      displayName: "Reader U06",
      password: "reader-secret-pw-1234",
      roles: ["user_only_role"],
      companyIds: [mainCompany.id],
    });

    const adminLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "admin-u06@example.com", password: "admin-secret-pw-1234" },
    });
    adminCookie = `erp_session=${adminLogin.cookies.find((c) => c.name === "erp_session")?.value ?? ""}`;

    const readerLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { email: "reader-u06@example.com", password: "reader-secret-pw-1234" },
    });
    readerCookie = `erp_session=${readerLogin.cookies.find((c) => c.name === "erp_session")?.value ?? ""}`;

    const salesApp = await metadata.createApp({ apiName: "sales", label: "Sales" });
    const crmApp = await metadata.createApp({ apiName: "crm", label: "CRM" });
    salesAppId = salesApp.id;
    crmAppId = crmApp.id;

    const orderModel = await metadata.createModel(salesAppId, {
      apiName: "sales_order",
      label: "Sales Order",
      scope: "company",
      fields: [{ apiName: "code", label: "Code", type: "text", required: true }],
    });
    orderModelId = orderModel.id;
    orderCodeFieldId = orderModel.fields[0]?.id ?? "";

    const contactModel = await metadata.createModel(crmAppId, {
      apiName: "contact",
      label: "Contact",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    contactModelId = contactModel.id;
    contactNameFieldId = contactModel.fields[0]?.id ?? "";

    const tempModel = await metadata.createModel(crmAppId, {
      apiName: "temp_item",
      label: "Temp Item",
      scope: "shared",
      fields: [{ apiName: "title", label: "Title", type: "text", required: false }],
    });
    archivedModelId = tempModel.id;
    const archivePlan = await planArchiveModel(db, archivedModelId);
    await applyArchiveModel(db, archivedModelId, archivePlan.planHash, "destructive", {
      appliedBy: adminUserId,
    });

    // Seed a permission-only role
    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: {
        role: "perm_only_role",
        modelId: orderModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await container.stop();
  });

  it("U06: GET /admin/roles returns admin first plus permission-only and user-only roles with counts", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/admin/roles",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(res.statusCode).toBe(200);
    const body = AdminRoleListResponseSchema.parse(res.json());
    expect(body.data[0]?.role).toBe("admin");
    expect(body.data[0]?.isBuiltIn).toBe(true);
    expect(body.data[0]?.userCount).toBe(1);

    const permOnly = body.data.find((r) => r.role === "perm_only_role");
    expect(permOnly).toEqual({
      role: "perm_only_role",
      isBuiltIn: false,
      userCount: 0,
      modelCount: 1,
    });

    const userOnly = body.data.find((r) => r.role === "user_only_role");
    expect(userOnly).toEqual({
      role: "user_only_role",
      isBuiltIn: false,
      userCount: 1,
      modelCount: 0,
    });
  });

  it("U07: PUT /admin/roles/:role/permissions atomically replaces matrix, clears when empty, and rolls back on bad modelId", async () => {
    const put1 = await app.inject({
      method: "PUT",
      url: "/admin/roles/sales_rep/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: {
        permissions: [
          {
            modelId: orderModelId,
            canRead: true,
            canCreate: true,
            canUpdate: false,
            canDelete: false,
          },
          {
            modelId: contactModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(put1.statusCode).toBe(200);
    const parsed1 = ReplaceRolePermissionsResponseSchema.parse(put1.json());
    expect(parsed1.role).toBe("sales_rep");
    expect(parsed1.permissions).toHaveLength(2);

    // Invalid/archived modelId must fail with 404 and leave previous permissions intact
    const badPut = await app.inject({
      method: "PUT",
      url: "/admin/roles/sales_rep/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: {
        permissions: [
          {
            modelId: archivedModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(badPut.statusCode).toBe(404);
    expect(badPut.json().error.code).toBe("MODEL_NOT_FOUND");

    const afterRollback = await app.inject({
      method: "GET",
      url: "/meta/permissions?role=sales_rep",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(afterRollback.statusCode).toBe(200);
    expect(afterRollback.json()).toHaveLength(2);

    // Clearing all permissions removes all rows cleanly
    const clearPut = await app.inject({
      method: "PUT",
      url: "/admin/roles/sales_rep/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: { permissions: [] },
    });
    expect(clearPut.statusCode).toBe(200);
    expect(ReplaceRolePermissionsResponseSchema.parse(clearPut.json()).permissions).toHaveLength(0);
  });

  it("U08: PUT /admin/roles/admin/permissions returns 403 ADMIN_ROLE_PROTECTED and non-admin gets 403 on all endpoints", async () => {
    const adminProtect = await app.inject({
      method: "PUT",
      url: "/admin/roles/admin/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: { permissions: [] },
    });
    expect(adminProtect.statusCode).toBe(403);
    expect(adminProtect.json().error.code).toBe("ADMIN_ROLE_PROTECTED");

    for (const req of [
      { method: "GET" as const, url: "/admin/roles" },
      {
        method: "PUT" as const,
        url: "/admin/roles/sales_rep/permissions",
        payload: { permissions: [] },
      },
      { method: "GET" as const, url: "/admin/change-log" },
      { method: "GET" as const, url: "/admin/auth-events" },
    ]) {
      const res = await app.inject({
        ...req,
        headers: { cookie: readerCookie, origin: "http://127.0.0.1:5173" },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it("U09: PUT /admin/roles/:role/permissions records permissions_updated event in _sys_auth_events", async () => {
    const res = await app.inject({
      method: "PUT",
      url: "/admin/roles/auditor_role/permissions",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
      payload: {
        permissions: [
          {
            modelId: orderModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);

    const eventsRes = await app.inject({
      method: "GET",
      url: "/admin/auth-events?event=permissions_updated&limit=5",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(eventsRes.statusCode).toBe(200);
    const parsed = AdminAuthEventListResponseSchema.parse(eventsRes.json());
    const match = parsed.data.find((e) => e.detail.role === "auditor_role");
    expect(match).toBeDefined();
    expect(match?.detail.modelCount).toBe(1);
    expect(match?.detail.actorId).toBe(adminUserId);
  });

  it("U10: GET /admin/change-log supports paging and filters, orders newest-first, and exposes zero SQL or physical names", async () => {
    const spec1 = {
      apiName: "sales_order",
      label: "Sales Order",
      fields: [
        {
          id: orderCodeFieldId,
          apiName: "code",
          label: "Code",
          type: "text" as const,
          required: true,
        },
        {
          clientKey: "notes_1",
          apiName: "notes",
          label: "Notes",
          type: "text" as const,
          required: false,
        },
      ],
    };
    const plan1 = await planModelChange(db, orderModelId, spec1);
    await applyModelChange(db, orderModelId, spec1, plan1.planHash, "safe", {
      appliedBy: adminUserId,
    });

    const spec2 = {
      apiName: "contact",
      label: "Contact",
      fields: [
        {
          id: contactNameFieldId,
          apiName: "name",
          label: "Name",
          type: "text" as const,
          required: true,
        },
        {
          clientKey: "phone_1",
          apiName: "phone",
          label: "Phone",
          type: "text" as const,
          required: false,
        },
      ],
    };
    const plan2 = await planModelChange(db, contactModelId, spec2);
    await applyModelChange(db, contactModelId, spec2, plan2.planHash, "safe", {
      appliedBy: adminUserId,
    });

    const listRes = await app.inject({
      method: "GET",
      url: `/admin/change-log?appId=${salesAppId}&limit=10&withTotal=true`,
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(listRes.statusCode).toBe(200);
    const parsed = GlobalChangeLogListResponseSchema.parse(listRes.json());
    expect(parsed.page.total).toBeGreaterThanOrEqual(1);
    expect(parsed.data.every((entry) => entry.appId === salesAppId)).toBe(true);

    const allRes = await app.inject({
      method: "GET",
      url: "/admin/change-log?limit=20&withTotal=true",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(allRes.statusCode).toBe(200);
    const allParsed = GlobalChangeLogListResponseSchema.parse(allRes.json());
    for (let i = 1; i < allParsed.data.length; i += 1) {
      const prev = allParsed.data[i - 1];
      const curr = allParsed.data[i];
      expect(new Date(prev?.appliedAt ?? 0).getTime()).toBeGreaterThanOrEqual(
        new Date(curr?.appliedAt ?? 0).getTime(),
      );
    }

    const rawText = JSON.stringify(allParsed);
    expect(rawText).not.toMatch(/\bALTER TABLE\b/i);
    expect(rawText).not.toMatch(/\b[amf]_[0-9a-f]{16}\b/);
  });

  it("U11: GET /admin/auth-events supports paging and filters and rejects bad params with 400 VALIDATION_FAILED", async () => {
    const filtered = await app.inject({
      method: "GET",
      url: "/admin/auth-events?event=login_ok&email=admin-u06&withTotal=true&limit=5",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(filtered.statusCode).toBe(200);
    const parsed = AdminAuthEventListResponseSchema.parse(filtered.json());
    expect(parsed.data.length).toBeGreaterThanOrEqual(1);
    expect(parsed.data.every((e) => e.event === "login_ok")).toBe(true);

    const bad = await app.inject({
      method: "GET",
      url: "/admin/auth-events?from=2026-12-01&to=2026-01-01&event=not_real",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(bad.statusCode).toBe(400);
    const badJson = bad.json();
    expect(badJson.error.code).toBe("VALIDATION_FAILED");
    expect(Array.isArray(badJson.error.details)).toBe(true);
  });

  it("U12: GET /admin/auth-events strips sensitive detail keys and serializes zero secrets", async () => {
    await eventLogger.record({
      event: "login_failed",
      email: "probe@example.com",
      ip: "127.0.0.1",
      detail: {
        reason: "bad_password",
        password: "leaked-secret-value",
        tokenHash: "leaked-secret-value",
        cookie: "super-secret-cookie",
      },
    });

    const res = await app.inject({
      method: "GET",
      url: "/admin/auth-events?limit=50&withTotal=true",
      headers: { cookie: adminCookie, origin: "http://127.0.0.1:5173" },
    });
    expect(res.statusCode).toBe(200);
    const parsed = AdminAuthEventListResponseSchema.parse(res.json());
    assertNoSecrets(parsed);
    const probe = parsed.data.find((e) => e.email === "probe@example.com");
    expect(probe?.detail).toEqual({ reason: "bad_password" });
  });
});
