import { CatalogResponseSchema, ERROR_CODES } from "@erp/shared";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { AUTH_ERROR_STATUS } from "../src/auth/errors.js";
import { UserService } from "../src/auth/users.js";
import { CatalogService } from "../src/data/catalog.js";
import { DATA_ERROR_STATUS } from "../src/data/errors.js";
import { PermissionService } from "../src/data/permissions.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";
import { ERROR_HTTP_STATUS } from "../src/metadata/errors.js";
import { applyModelChange } from "../src/metadata/rebuild/executor.js";
import { planModelChange } from "../src/metadata/rebuild/planner.js";
import { MetadataService } from "../src/metadata/service.js";

describe("Runtime Catalog & ERROR_CODES (K01–K11)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let meta: MetadataService;
  let perms: PermissionService;
  let users: UserService;

  let adminToken: string;
  let noRoleToken: string;
  let multiRoleToken: string;

  let invAppId: string;
  let categoryModelId: string;
  let productModelId: string;
  let hiddenModelId: string;
  let archivedModelId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    meta = new MetadataService(db);
    perms = new PermissionService(db);
    users = new UserService(db, 1024);

    await users.createUser({
      email: "cat-admin@example.com",
      displayName: "Cat Admin",
      password: "admin-password-1234",
      roles: ["admin"],
    });
    await users.createUser({
      email: "cat-none@example.com",
      displayName: "Cat None",
      password: "user-password-1234",
      roles: ["guest_no_perms"],
    });
    await users.createUser({
      email: "cat-multi@example.com",
      displayName: "Cat Multi",
      password: "user-password-1234",
      roles: ["sales_reader", "sales_creator"],
    });

    app = await buildApp({
      db,
      enableDevAuth: false,
      scryptN: 1024,
      logLevel: "silent",
    });

    const login = async (email: string, password: string): Promise<string> => {
      const res = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email, password },
      });
      return res.json().token as string;
    };

    adminToken = await login("cat-admin@example.com", "admin-password-1234");
    noRoleToken = await login("cat-none@example.com", "user-password-1234");
    multiRoleToken = await login("cat-multi@example.com", "user-password-1234");

    const invApp = await meta.createApp({ apiName: "inventory", label: "Inventory" });
    invAppId = invApp.id;

    const category = await meta.createModel(invAppId, {
      apiName: "category",
      label: "Category",
      scope: "shared",
      fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
    });
    categoryModelId = category.id;

    const product = await meta.createModel(invAppId, {
      apiName: "product",
      label: "Product",
      scope: "company",
      fields: [
        { apiName: "sku", label: "SKU", type: "text", required: true, unique: true },
        {
          apiName: "price",
          label: "Price",
          type: "decimal",
          config: { precision: 10, scale: 2 },
        },
        {
          apiName: "status",
          label: "Status",
          type: "select",
          config: {
            options: [
              { value: "draft", label: "Draft" },
              { value: "active", label: "Active" },
            ],
          },
        },
        {
          apiName: "category",
          label: "Category",
          type: "many_to_one",
          config: { targetModelId: categoryModelId, onDelete: "restrict" },
        },
        {
          apiName: "legacy_note",
          label: "Legacy Note",
          type: "text",
        },
      ],
    });
    productModelId = product.id;

    // Archive legacy_note field via M2
    const dropSpec = {
      apiName: product.apiName,
      label: product.label,
      fields: product.fields
        .filter((f) => f.apiName !== "legacy_note")
        .map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
    };
    const dropPlan = await planModelChange(db, productModelId, dropSpec);
    await applyModelChange(db, productModelId, dropSpec, dropPlan.planHash, "destructive");

    const hidden = await meta.createModel(invAppId, {
      apiName: "cost_sheet",
      label: "Cost Sheet",
      scope: "company",
      fields: [{ apiName: "amount", label: "Amount", type: "number" }],
    });
    hiddenModelId = hidden.id;

    const archived = await meta.createModel(invAppId, {
      apiName: "obsolete",
      label: "Obsolete",
      scope: "shared",
      fields: [{ apiName: "title", label: "Title", type: "text" }],
    });
    archivedModelId = archived.id;
    const archPlan = await planModelChange(db, archivedModelId, { archive: true });
    await applyModelChange(
      db,
      archivedModelId,
      { archive: true },
      archPlan.planHash,
      "destructive",
    );

    // Permissions for multi-role user:
    // - product: read via sales_reader + create via sales_creator (category NOT readable!)
    // - cost_sheet: create only (NO read -> must be omitted!)
    await perms.upsertPermission({
      role: "sales_reader",
      modelId: productModelId,
      canRead: true,
      canCreate: false,
      canUpdate: false,
      canDelete: false,
    });
    await perms.upsertPermission({
      role: "sales_creator",
      modelId: productModelId,
      canRead: false,
      canCreate: true,
      canUpdate: false,
      canDelete: false,
    });
    await perms.upsertPermission({
      role: "sales_creator",
      modelId: hiddenModelId,
      canRead: false,
      canCreate: true,
      canUpdate: false,
      canDelete: false,
    });
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("K01: returns 401 without a session or token", async () => {
    const res = await app.inject({ method: "GET", url: "/catalog" });
    expect(res.statusCode).toBe(401);
  });

  it("K02: archived apps, models, and fields never appear", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = CatalogResponseSchema.parse(res.json());
    const inv = parsed.apps.find((a) => a.apiName === "inventory");
    expect(inv).toBeDefined();
    expect(inv?.models.map((m) => m.apiName)).not.toContain("obsolete");
    const prod = inv?.models.find((m) => m.apiName === "product");
    expect(prod?.fields.map((f) => f.apiName)).not.toContain("legacy_note");
  });

  it("K03: default deny gives empty catalog for user with no permission rows while admin sees all active models", async () => {
    const noneRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${noRoleToken}` },
    });
    expect(noneRes.statusCode).toBe(200);
    const noneBody = noneRes.json() as {
      apps: unknown[];
      baseCurrencyCode: string;
      currencies: unknown[];
      fiscalLockDate: string | null;
    };
    expect(noneBody.apps).toEqual([]);
    expect(noneBody.baseCurrencyCode).toBe("EGP");
    expect(Array.isArray(noneBody.currencies)).toBe(true);
    expect(noneBody.fiscalLockDate).toBeNull();

    const adminRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminRes.statusCode).toBe(200);
    const inv = adminRes.json().apps.find((a: { apiName: string }) => a.apiName === "inventory");
    expect(inv.models.map((m: { apiName: string }) => m.apiName)).toEqual([
      "category",
      "product",
      "cost_sheet",
    ]);
  });

  it("K04: permissions are union across caller roles and unreadable models are omitted even if create is granted", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${multiRoleToken}` },
    });
    expect(res.statusCode).toBe(200);
    const parsed = CatalogResponseSchema.parse(res.json());
    const inv = parsed.apps.find((a) => a.apiName === "inventory");
    expect(inv?.models.map((m) => m.apiName)).toEqual(["product"]);
    expect(inv?.models[0]?.permissions).toEqual({
      read: true,
      create: true,
      update: false,
      delete: false,
    });
  });

  it("K05: field definitions include apiName, label, type, required, unique, config, and position ordered by position", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const parsed = CatalogResponseSchema.parse(res.json());
    const prod = parsed.apps
      .find((a) => a.apiName === "inventory")
      ?.models.find((m) => m.apiName === "product");
    expect(prod?.fields.map((f) => f.apiName)).toEqual(["sku", "price", "status", "category"]);
    expect(prod?.fields.map((f) => f.position)).toEqual([0, 1, 2, 3]);
    expect(prod?.fields[1]?.config).toEqual({ precision: 10, scale: 2 });
    expect(prod?.fields[2]?.config).toEqual({
      options: [
        { value: "draft", label: "Draft" },
        { value: "active", label: "Active" },
      ],
    });
  });

  it("K06: relations include target app/model api names and targetReadable=false when caller cannot read target", async () => {
    const multiRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${multiRoleToken}` },
    });
    const multiCat = CatalogResponseSchema.parse(multiRes.json());
    const catFieldMulti = multiCat.apps[0]?.models[0]?.fields.find((f) => f.apiName === "category");
    expect(catFieldMulti?.relation).toEqual({
      app: "inventory",
      model: "category",
      targetReadable: false,
    });

    const adminRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const adminCat = CatalogResponseSchema.parse(adminRes.json());
    const prodAdmin = adminCat.apps
      .find((a) => a.apiName === "inventory")
      ?.models.find((m) => m.apiName === "product");
    const catFieldAdmin = prodAdmin?.fields.find((f) => f.apiName === "category");
    expect(catFieldAdmin?.relation).toEqual({
      app: "inventory",
      model: "category",
      targetReadable: true,
    });
  });

  it("K07: revision changes after M2 apply and ETag / If-None-Match returns 304 when unchanged", async () => {
    const first = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(first.statusCode).toBe(200);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);

    const notModified = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}`, "if-none-match": etag },
    });
    expect(notModified.statusCode).toBe(304);

    // Apply a metadata-only label change to bump product revision
    const prodBefore = await meta.getModel(productModelId);
    const spec = {
      apiName: prodBefore.apiName,
      label: "Product Catalog",
      fields: prodBefore.fields.map((f) => ({
        id: f.id,
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.unique,
        config: f.config,
      })),
    };
    const plan = await planModelChange(db, productModelId, spec);
    await applyModelChange(db, productModelId, spec, plan.planHash);

    const second = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}`, "if-none-match": etag },
    });
    expect(second.statusCode).toBe(200);
    expect(second.headers.etag).not.toBe(etag);
    const updatedProd = second
      .json()
      .apps[0].models.find((m: { apiName: string }) => m.apiName === "product");
    expect(updatedProd.revision).toBe(prodBefore.revision + 1);
  });

  it("K08: scope is present on every model", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const parsed = CatalogResponseSchema.parse(res.json());
    for (const a of parsed.apps) {
      for (const m of a.models) {
        expect(["shared", "company"]).toContain(m.scope);
      }
    }
  });

  it("K09: response contains no physical names (a_/m_/f_) and no internal 16-hex IDs", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const raw = res.body;
    expect(raw).not.toMatch(/\b[amf]_[0-9a-f]{16}\b/);
    expect(raw).not.toContain(invAppId);
    expect(raw).not.toContain(categoryModelId);
    expect(raw).not.toContain(productModelId);
    expect(raw).not.toContain("targetModelId");
  });

  it("K10: executes at most 4 database queries with 1 model and with 30+ models", async () => {
    const svc = new CatalogService(db);

    const countQueries = async (): Promise<number> => {
      let count = 0;
      const origExecuteQuery = db.executeQuery.bind(db);
      (db as unknown as { executeQuery: typeof db.executeQuery }).executeQuery = ((q) => {
        count += 1;
        return origExecuteQuery(q);
      }) as typeof db.executeQuery;
      try {
        await svc.getCatalog({ id: "u1", roles: ["sales_reader"] });
      } finally {
        (db as unknown as { executeQuery: typeof db.executeQuery }).executeQuery = origExecuteQuery;
      }
      return count;
    };

    const qBefore = await countQueries();
    expect(qBefore).toBeLessThanOrEqual(4);

    // Seed 30 additional models
    for (let i = 0; i < 30; i++) {
      await meta.createModel(invAppId, {
        apiName: `extra_model_${i}`,
        label: `Extra ${i}`,
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text" }],
      });
    }

    const qAfter = await countQueries();
    expect(qAfter).toBeLessThanOrEqual(4);
  });

  it("K11: every server error code is present in shared ERROR_CODES", () => {
    const codeSet = new Set<string>(ERROR_CODES);
    for (const code of Object.keys(ERROR_HTTP_STATUS)) {
      expect(codeSet.has(code)).toBe(true);
    }
    for (const code of Object.keys(DATA_ERROR_STATUS)) {
      expect(codeSet.has(code)).toBe(true);
    }
    for (const code of Object.keys(AUTH_ERROR_STATUS)) {
      expect(codeSet.has(code)).toBe(true);
    }
  });
});
