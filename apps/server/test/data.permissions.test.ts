import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { PermissionService } from "../src/data/permissions.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { MetadataService } from "../src/metadata/service.js";

describe("DEV_USERS config validation (unit)", () => {
  it("rejects malformed DEV_USERS JSON and invalid role names", () => {
    expect(() =>
      loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/db", DEV_USERS: "{bad" }),
    ).toThrow(/DEV_USERS must be valid JSON/);

    expect(() =>
      loadConfig({
        DATABASE_URL: "postgres://u:p@localhost:5432/db",
        DEV_USERS: JSON.stringify([{ token: "t1", id: "u1", roles: ["Bad-Role!"] }]),
      }),
    ).toThrow(/DEV_USERS/);

    const valid = loadConfig({
      DATABASE_URL: "postgres://u:p@localhost:5432/db",
      DEV_USERS: JSON.stringify([{ token: "t1", id: "u1", roles: ["viewer", "editor"] }]),
    });
    expect(valid.DEV_USERS).toEqual([{ token: "t1", id: "u1", roles: ["viewer", "editor"] }]);
  });
});

describe("Permissions & /meta/permissions admin routes (integration)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let meta: MetadataService;
  let perms: PermissionService;

  const ADMIN_TOKEN = "admin-tok";
  const DEV_USERS = [
    { token: "tok-none", id: "u-none", roles: ["guest"] },
    { token: "tok-read", id: "u-read", roles: ["reader"] },
    { token: "tok-create", id: "u-create", roles: ["creator"] },
    { token: "tok-update", id: "u-update", roles: ["updater"] },
    { token: "tok-delete", id: "u-delete", roles: ["deleter"] },
    { token: "tok-combo", id: "u-combo", roles: ["reader", "creator"] },
  ];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    meta = new MetadataService(db);
    perms = new PermissionService(db);
  }, 60_000);

  afterAll(async () => {
    await db?.destroy();
    await container?.stop();
  });

  it("D26 & D27 & D28 & D33: /meta and /meta/permissions require admin token, handle CRUD & validation", async () => {
    const app = await buildApp({
      db,
      devApiToken: ADMIN_TOKEN,
      devUsers: DEV_USERS,
      logLevel: "silent",
    });
    const erpApp = await meta.createApp({ apiName: "perm_app", label: "Perm App" });
    const model = await meta.createModel(erpApp.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });

    // D26: no token / unknown token -> 401
    const noTok = await app.inject({ method: "GET", url: "/meta/permissions" });
    expect(noTok.statusCode).toBe(401);
    const badTok = await app.inject({
      method: "GET",
      url: "/meta/permissions",
      headers: { authorization: "Bearer wrong" },
    });
    expect(badTok.statusCode).toBe(401);

    // D28: non-admin -> 403 on /meta/apps and /meta/permissions
    const nonAdminMeta = await app.inject({
      method: "GET",
      url: "/meta/apps",
      headers: { authorization: "Bearer tok-none" },
    });
    expect(nonAdminMeta.statusCode).toBe(403);
    const nonAdminPerms = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: "Bearer tok-none" },
      payload: {
        role: "guest",
        modelId: model.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(nonAdminPerms.statusCode).toBe(403);

    // D33: invalid role name -> 400; unknown model -> 404
    const badRole = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "Bad Role",
        modelId: model.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(badRole.statusCode).toBe(400);

    const unknownModel = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "reader",
        modelId: "mod_does_not_exist",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(unknownModel.statusCode).toBe(404);

    // D27 & D33: upsert idempotent, list, delete
    const put1 = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "reader",
        modelId: model.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(put1.statusCode).toBe(200);
    expect(put1.json()).toMatchObject({ role: "reader", modelId: model.id, canRead: true });

    const put2 = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "reader",
        modelId: model.id,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(put2.statusCode).toBe(200);

    const list = await app.inject({
      method: "GET",
      url: `/meta/permissions?role=reader&modelId=${model.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);

    const del = await app.inject({
      method: "DELETE",
      url: `/meta/permissions?role=reader&modelId=${model.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(del.statusCode).toBe(204);

    const listAfter = await app.inject({
      method: "GET",
      url: `/meta/permissions?role=reader&modelId=${model.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listAfter.json()).toEqual([]);

    await app.close();
  });

  it("D29 & D30 & D31 & D32: enforces per-action, per-model, union of roles, and immediate grant/revoke", async () => {
    const erpApp = await meta.createApp({ apiName: "matrix_app", label: "Matrix App" });
    const product = await meta.createModel(erpApp.id, {
      apiName: "product",
      label: "Product",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    const stockMove = await meta.createModel(erpApp.id, {
      apiName: "stock_move",
      label: "Stock Move",
      scope: "shared",
      scope: "shared",
      fields: [{ apiName: "ref", label: "Ref", type: "text", required: true }],
    });

    await perms.upsertPermission({
      role: "reader",
      modelId: product.id,
      canRead: true,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
    });
    await perms.upsertPermission({
      role: "creator",
      modelId: product.id,
      canRead: false,
      canCreate: true,
      canUpdate: false,
      canDelete: false,
    });
    await perms.upsertPermission({
      role: "updater",
      modelId: product.id,
      canRead: false,
      canCreate: false,
      canUpdate: true,
      canDelete: false,
    });
    await perms.upsertPermission({
      role: "deleter",
      modelId: product.id,
      canRead: false,
      canCreate: false,
      canUpdate: false,
      canDelete: true,
    });

    // D29: per-action matrix
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader"] }, product.id, "read"),
    ).resolves.toBeUndefined();
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader"] }, product.id, "create"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    await expect(
      perms.assertPermission({ id: "u", roles: ["creator"] }, product.id, "create"),
    ).resolves.toBeUndefined();
    await expect(
      perms.assertPermission({ id: "u", roles: ["creator"] }, product.id, "read"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
    await expect(
      perms.assertPermission({ id: "u", roles: ["updater"] }, product.id, "update"),
    ).resolves.toBeUndefined();
    await expect(
      perms.assertPermission({ id: "u", roles: ["deleter"] }, product.id, "delete"),
    ).resolves.toBeUndefined();

    // D30: per model
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader"] }, stockMove.id, "read"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });

    // D31: union of roles
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader", "creator"] }, product.id, "read"),
    ).resolves.toBeUndefined();
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader", "creator"] }, product.id, "create"),
    ).resolves.toBeUndefined();
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader", "creator"] }, product.id, "delete"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });

    // D32: immediate revoke
    await perms.deletePermission("reader", product.id);
    await expect(
      perms.assertPermission({ id: "u", roles: ["reader"] }, product.id, "read"),
    ).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
  });
});
