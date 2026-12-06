import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { CompanyService } from "../src/auth/companies.js";
import { UserService } from "../src/auth/users.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.endsWith(".ts")) {
      results.push(full);
    }
  }
  return results;
}

describe("Active Company & Data Engine Isolation (C21–C27, C29–C40)", () => {
  let container: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let users: UserService;
  let companies: CompanyService;

  let companyAId: string;
  let companyBId: string;
  let inactiveCoId: string;
  let adminToken: string;
  let memberABToken: string;
  let emptyMemberToken: string;
  let readerToken: string;

  let appId: string;
  let sharedModelId: string;
  let partnerModelId: string;
  let invoiceModelId: string;
  let partnerAId: string;
  let partnerBId: string;
  let sharedTagId: string;

  beforeAll(async () => {
    container = await createTestDatabase();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);

    users = new UserService(db, 1024);
    companies = new CompanyService(db);

    const coA = await companies.createCompany({ name: "Company A", code: "COA" });
    const coB = await companies.createCompany({ name: "Company B", code: "COB" });
    const coInactive = await companies.createCompany({ name: "Inactive Co", code: "COI" });
    await companies.updateCompany(coInactive.id, { isActive: false });
    companyAId = coA.id;
    companyBId = coB.id;
    inactiveCoId = coInactive.id;

    // Admin has access ONLY to MAIN + A (NOT B) -> used for C26 as well
    await users.createUser({
      email: "iso-admin@example.com",
      displayName: "Iso Admin",
      password: "admin-password-1234",
      roles: ["admin"],
      companyIds: [companyAId],
      defaultCompanyId: companyAId,
    });

    // Member of A (default) and B and Inactive
    await users.createUser({
      email: "iso-ab@example.com",
      displayName: "Iso AB",
      password: "user-password-1234",
      roles: ["admin"],
      companyIds: [companyAId, companyBId, inactiveCoId],
      defaultCompanyId: companyAId,
    });

    // User with NO memberships
    await users.createUser({
      email: "iso-none@example.com",
      displayName: "Iso None",
      password: "user-password-1234",
      roles: ["admin"],
      companyIds: [],
    });

    // Non-admin reader user in A and B
    await users.createUser({
      email: "iso-reader@example.com",
      displayName: "Iso Reader",
      password: "user-password-1234",
      roles: ["reader"],
      companyIds: [companyAId, companyBId],
      defaultCompanyId: companyAId,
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

    adminToken = await login("iso-admin@example.com", "admin-password-1234");
    memberABToken = await login("iso-ab@example.com", "user-password-1234");
    emptyMemberToken = await login("iso-none@example.com", "user-password-1234");
    readerToken = await login("iso-reader@example.com", "user-password-1234");

    // Create app + models via /meta HTTP API
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { apiName: "sales", label: "Sales" },
    });
    appId = appRes.json().id as string;

    const sharedRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "tag",
        label: "Tag",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true, unique: true }],
      },
    });
    sharedModelId = sharedRes.json().id as string;

    const partnerRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "partner",
        label: "Partner",
        scope: "company",
        fields: [{ apiName: "code", label: "Code", type: "text", required: true, unique: true }],
      },
    });
    partnerModelId = partnerRes.json().id as string;

    const invoiceRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true, unique: true },
          {
            apiName: "partner_id",
            label: "Partner",
            type: "many_to_one",
            config: { targetModelId: partnerModelId, onDelete: "restrict" },
          },
          {
            apiName: "tag_id",
            label: "Tag",
            type: "many_to_one",
            config: { targetModelId: sharedModelId, onDelete: "set_null" },
          },
        ],
      },
    });
    invoiceModelId = invoiceRes.json().id as string;

    // Seed base records in A, B, and shared
    const tRes = await app.inject({
      method: "POST",
      url: "/data/sales/tag",
      headers: { authorization: `Bearer ${memberABToken}` },
      payload: { name: "Global VIP" },
    });
    sharedTagId = tRes.json().data.id as string;

    const pARes = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "P-1" },
    });
    partnerAId = pARes.json().data.id as string;

    const pBRes = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
      payload: { code: "P-1" },
    });
    partnerBId = pBRes.json().data.id as string;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("C21: absent X-Company-Id uses default company", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toHaveLength(1);
    expect(res.json().data[0]?.id).toBe(partnerAId);
    expect(res.json().data[0]?.companyId).toBe(companyAId);
  });

  it("C22: valid X-Company-Id uses that company", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toHaveLength(1);
    expect(res.json().data[0]?.id).toBe(partnerBId);
    expect(res.json().data[0]?.companyId).toBe(companyBId);
  });

  it("C23: unknown or non-member X-Company-Id returns 403 COMPANY_FORBIDDEN with identical body; malformed is 400", async () => {
    const malformed = await app.inject({
      method: "GET",
      url: "/data/sales/tag", // Also verifies validation on shared models!
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": "not-a-uuid" },
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe("INVALID_COMPANY_ID");

    const unknownCo = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: {
        authorization: `Bearer ${memberABToken}`,
        "x-company-id": "00000000-0000-0000-0000-000000000000",
      },
    });
    const nonMember = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${adminToken}`, "x-company-id": companyBId },
    });

    expect(unknownCo.statusCode).toBe(403);
    expect(nonMember.statusCode).toBe(403);
    expect(unknownCo.json()).toEqual(nonMember.json());
    expect(unknownCo.json().error.code).toBe("COMPANY_FORBIDDEN");
  });

  it("C24: inactive company returns 403 COMPANY_INACTIVE", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": inactiveCoId },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("COMPANY_INACTIVE");
  });

  it("C25: user without memberships gets 403 NO_COMPANY_ACCESS on company models while shared models work", async () => {
    const coRes = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${emptyMemberToken}` },
    });
    expect(coRes.statusCode).toBe(403);
    expect(coRes.json().error.code).toBe("NO_COMPANY_ACCESS");

    const sharedRes = await app.inject({
      method: "GET",
      url: "/data/sales/tag",
      headers: { authorization: `Bearer ${emptyMemberToken}` },
    });
    expect(sharedRes.statusCode).toBe(200);
  });

  it("C26: admin without membership has no bypass and receives 403 COMPANY_FORBIDDEN", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${adminToken}`, "x-company-id": companyBId },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("COMPANY_FORBIDDEN");
  });

  it("C27: parallel requests with one session and different X-Company-Id headers each see only their own company", async () => {
    const [resA, resB] = await Promise.all([
      app.inject({
        method: "GET",
        url: "/data/sales/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      }),
      app.inject({
        method: "GET",
        url: "/data/sales/partner",
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
      }),
    ]);

    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    expect(resA.json().data.map((r: { id: string }) => r.id)).toEqual([partnerAId]);
    expect(resB.json().data.map((r: { id: string }) => r.id)).toEqual([partnerBId]);
  });

  it("C29: create sets company_id from active company, rejects companyId in body with 400, and returns companyId", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "P-BAD", companyId: companyBId },
    });
    expect(bad.statusCode).toBe(400);

    const ok = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "P-C29" },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().data.companyId).toBe(companyAId);
  });

  it("C30: list and count (withTotal) return only active company rows with stable paging", async () => {
    const listA = await app.inject({
      method: "GET",
      url: "/data/sales/partner?withTotal=true&limit=1&offset=0&sort=code",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().page.total).toBe(2);
    expect(listA.json().page.hasMore).toBe(true);

    const listB = await app.inject({
      method: "GET",
      url: "/data/sales/partner?withTotal=true",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().page.total).toBe(1);
    expect(listB.json().data[0]?.id).toBe(partnerBId);
  });

  it("C31: get, patch, delete across companies return 404 RECORD_NOT_FOUND and modify nothing", async () => {
    const getCross = await app.inject({
      method: "GET",
      url: `/data/sales/partner/${partnerBId}`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(getCross.statusCode).toBe(404);
    expect(getCross.json().error.code).toBe("RECORD_NOT_FOUND");

    const patchCross = await app.inject({
      method: "PATCH",
      url: `/data/sales/partner/${partnerBId}`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "HIJACKED" },
    });
    expect(patchCross.statusCode).toBe(404);
    expect(patchCross.json().error.code).toBe("RECORD_NOT_FOUND");

    const delCross = await app.inject({
      method: "DELETE",
      url: `/data/sales/partner/${partnerBId}`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(delCross.statusCode).toBe(404);
    expect(delCross.json().error.code).toBe("RECORD_NOT_FOUND");

    // Verify partnerB is still intact in B
    const checkB = await app.inject({
      method: "GET",
      url: `/data/sales/partner/${partnerBId}`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(checkB.statusCode).toBe(200);
    expect(checkB.json().data.code).toBe("P-1");
  });

  it("C32: hostile filters (id in, isnull, deep or/not trees) cannot widen company scope", async () => {
    const filters = [
      { field: "id", op: "in", value: [partnerBId] },
      { field: "code", op: "isnull", value: false },
      {
        or: [
          { field: "id", op: "eq", value: partnerBId },
          { not: { field: "id", op: "eq", value: partnerAId } },
        ],
      },
    ];

    for (const f of filters) {
      const encoded = encodeURIComponent(JSON.stringify(f));
      const res = await app.inject({
        method: "GET",
        url: `/data/sales/partner?filter=${encoded}`,
        headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      });
      expect(res.statusCode).toBe(200);
      const ids = (res.json().data as Array<{ id: string }>).map((r) => r.id);
      expect(ids).not.toContain(partnerBId);
    }
  });

  it("C33: relation writes reject other-company targets with 400 INVALID_REFERENCE; same-company and shared OK", async () => {
    const bad = await app.inject({
      method: "POST",
      url: "/data/sales/invoice",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { number: "INV-BAD", partner_id: partnerBId, tag_id: sharedTagId },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe("INVALID_REFERENCE");

    const ok = await app.inject({
      method: "POST",
      url: "/data/sales/invoice",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { number: "INV-1", partner_id: partnerAId, tag_id: sharedTagId },
    });
    expect(ok.statusCode).toBe(201);
  });

  it("C34: expand resolves other-company tampered targets to null while shared targets expand", async () => {
    // Insert a tampered invoice in A pointing to partnerBId via raw SQL
    const invModelRow = await db
      .selectFrom("_sys_models")
      .select(["id", "app_id"])
      .where("id", "=", invoiceModelId)
      .executeTakeFirstOrThrow();
    const invFields = await db
      .selectFrom("_sys_fields")
      .select(["id", "api_name"])
      .where("model_id", "=", invoiceModelId)
      .execute();
    const numCol = `f_${invFields.find((f) => f.api_name === "number")?.id}`;
    const pFieldId = invFields.find((f) => f.api_name === "partner_id")?.id ?? "";
    const pCol = `f_${pFieldId}`;
    const tCol = `f_${invFields.find((f) => f.api_name === "tag_id")?.id}`;

    // Temporarily drop the M11 composite FK to simulate a tampered cross-company target row in DB
    await sql`ALTER TABLE ${sql.id(`a_${invModelRow.app_id}`)}.${sql.id(`m_${invModelRow.id}`)} DROP CONSTRAINT IF EXISTS ${sql.id(`fk_${pFieldId}`)}`.execute(
      db,
    );

    const tampered = await db.executeQuery<{ id: string }>(
      sql`INSERT INTO ${sql.id(`a_${invModelRow.app_id}`)}.${sql.id(`m_${invModelRow.id}`)}
        (company_id, ${sql.id(numCol)}, ${sql.id(pCol)}, ${sql.id(tCol)})
        VALUES (${companyAId}::uuid, 'INV-TAMPER', ${partnerBId}::uuid, ${sharedTagId}::uuid)
        RETURNING id::text AS id`.compile(db),
    );
    const tamperedId = tampered.rows[0]?.id as string;

    const getRes = await app.inject({
      method: "GET",
      url: `/data/sales/invoice/${tamperedId}?expand=partner_id,tag_id`,
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.partner_id).toBeNull();
    expect(getRes.json().data.tag_id).toEqual(
      expect.objectContaining({ id: sharedTagId, name: "Global VIP" }),
    );
  });

  it("C35: shared models return identical data from every company and omit companyId", async () => {
    const resA = await app.inject({
      method: "GET",
      url: "/data/sales/tag",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    const resB = await app.inject({
      method: "GET",
      url: "/data/sales/tag",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(resA.statusCode).toBe(200);
    expect(resB.statusCode).toBe(200);
    expect(resA.json().data).toEqual(resB.json().data);
    expect("companyId" in resA.json().data[0]).toBe(false);
  });

  it("C36: uniqueness over API returns 409 UNIQUE_VIOLATION within company and 201 in another company", async () => {
    const dupA = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
      payload: { code: "P-1" },
    });
    expect(dupA.statusCode).toBe(409);
    expect(dupA.json().error.code).toBe("UNIQUE_VIOLATION");

    const okB = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
      payload: { code: "P-UNIQUE-OK" },
    });
    expect(okB.statusCode).toBe(201);
  });

  it("C37: isolation matrix covers every data operation across company A and B", async () => {
    const operations = [
      {
        name: "create",
        run: () =>
          app.inject({
            method: "POST",
            url: "/data/sales/partner",
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
            payload: { code: "P-MATRIX" },
          }),
        assert: (res: { statusCode: number; json: () => { data: { companyId: string } } }) => {
          expect(res.statusCode).toBe(201);
          expect(res.json().data.companyId).toBe(companyAId);
        },
      },
      {
        name: "get",
        run: () =>
          app.inject({
            method: "GET",
            url: `/data/sales/partner/${partnerBId}`,
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          }),
        assert: (res: { statusCode: number }) => expect(res.statusCode).toBe(404),
      },
      {
        name: "list",
        run: () =>
          app.inject({
            method: "GET",
            url: "/data/sales/partner",
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          }),
        assert: (res: { statusCode: number; json: () => { data: Array<{ id: string }> } }) => {
          expect(res.statusCode).toBe(200);
          expect(res.json().data.map((r) => r.id)).not.toContain(partnerBId);
        },
      },
      {
        name: "count",
        run: () =>
          app.inject({
            method: "GET",
            url: "/data/sales/partner?withTotal=true",
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          }),
        assert: (res: {
          statusCode: number;
          json: () => { data: unknown[]; page: { total: number } };
        }) => {
          expect(res.statusCode).toBe(200);
          expect(res.json().page.total).toBe(res.json().data.length);
        },
      },
      {
        name: "update",
        run: () =>
          app.inject({
            method: "PATCH",
            url: `/data/sales/partner/${partnerBId}`,
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
            payload: { code: "P-MUTATED" },
          }),
        assert: (res: { statusCode: number }) => expect(res.statusCode).toBe(404),
      },
      {
        name: "delete",
        run: () =>
          app.inject({
            method: "DELETE",
            url: `/data/sales/partner/${partnerBId}`,
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          }),
        assert: (res: { statusCode: number }) => expect(res.statusCode).toBe(404),
      },
      {
        name: "expand",
        run: () =>
          app.inject({
            method: "GET",
            url: "/data/sales/invoice?expand=partner_id",
            headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
          }),
        assert: (res: {
          statusCode: number;
          json: () => { data: Array<{ partner_id: { id: string } | null }> };
        }) => {
          expect(res.statusCode).toBe(200);
          for (const row of res.json().data) {
            if (row.partner_id !== null) {
              expect(row.partner_id.id).not.toBe(partnerBId);
            }
          }
        },
      },
    ];

    for (const op of operations) {
      const res = await op.run();
      op.assert(res);
    }
  });

  it("C38: architecture test proves nothing outside data/ and metadata/ queries model tables directly", () => {
    const srcRoot = join(process.cwd(), "src");
    const files = walkTsFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(srcRoot, file).replace(/\\/g, "/");
      if (rel.startsWith("data/") || rel.startsWith("metadata/")) {
        continue;
      }
      const content = readFileSync(file, "utf8");
      if (
        content.includes("physicalTableName") ||
        content.includes("physicalSchemaName") ||
        content.includes("tableRefSql") ||
        /\bm_[0-9a-f]{16}\b/.test(content)
      ) {
        violations.push(rel);
      }
    }

    expect(violations).toEqual([]);
  });

  it("C39: permissions matrix remains unchanged and global on company models", async () => {
    // Reader has no permission on partner yet -> 403 PERMISSION_DENIED
    const denied = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${readerToken}`, "x-company-id": companyAId },
    });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe("PERMISSION_DENIED");

    // Grant reader read-only permission
    const grant = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        role: "reader",
        modelId: partnerModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(grant.statusCode).toBe(200);

    const readOk = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${readerToken}`, "x-company-id": companyAId },
    });
    expect(readOk.statusCode).toBe(200);

    const writeDenied = await app.inject({
      method: "POST",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${readerToken}`, "x-company-id": companyAId },
      payload: { code: "READER-NO" },
    });
    expect(writeDenied.statusCode).toBe(403);
  });

  it("C40: rebuild on company model holding data keeps company_id and rows of both companies and data API follows immediately", async () => {
    const modelRes = await app.inject({
      method: "GET",
      url: `/meta/models/${partnerModelId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const model = modelRes.json() as {
      apiName: string;
      label: string;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
      }>;
    };

    const desiredSpec = {
      apiName: model.apiName,
      label: model.label,
      fields: [
        ...model.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
        })),
        {
          clientKey: "tier",
          apiName: "tier",
          label: "Tier",
          type: "text",
          required: true,
          backfillValue: "standard",
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${partnerModelId}/plan`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${partnerModelId}/apply`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { planHash: planRes.json().planHash, desiredSpec },
    });
    expect(applyRes.statusCode).toBe(200);

    const listA = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyAId },
    });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().data[0]?.tier).toBe("standard");
    expect(listA.json().data[0]?.companyId).toBe(companyAId);

    const listB = await app.inject({
      method: "GET",
      url: "/data/sales/partner",
      headers: { authorization: `Bearer ${memberABToken}`, "x-company-id": companyBId },
    });
    expect(listB.statusCode).toBe(200);
    expect(listB.json().data[0]?.tier).toBe("standard");
    expect(listB.json().data[0]?.companyId).toBe(companyBId);
  });
});
