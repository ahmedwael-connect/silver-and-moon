import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { runMigrations } from "../src/db/migrate.js";

const AUTH_HEADERS = { authorization: "Bearer dev-admin-token" };

describe("Optimistic Concurrency & If-Match (R01–R06)", () => {
  let container: StartedPostgreSqlContainer;
  let db: DbClient;
  let app: FastifyInstance;
  let mainCompanyId: string;
  let branchCompanyId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    db = createDb(container.getConnectionUri());
    await runMigrations(db);
    app = await buildApp({
      db,
      enableDevAuth: true,
      devApiToken: "dev-admin-token",
      scryptN: 1024,
      logLevel: "silent",
    });

    const coList = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: AUTH_HEADERS,
    });
    mainCompanyId = (coList.json().data as Array<{ id: string; code: string }>).find(
      (c) => c.code === "MAIN",
    )?.id as string;

    const branchRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: AUTH_HEADERS,
      payload: { name: "Branch R", code: "BR_R" },
    });
    branchCompanyId = branchRes.json().data.id as string;

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: AUTH_HEADERS,
      payload: { apiName: "sales_r", label: "Sales R" },
    });
    const appId = appRes.json().id as string;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: AUTH_HEADERS,
      payload: {
        apiName: "order",
        label: "Order",
        scope: "company",
        fields: [{ apiName: "title", label: "Title", type: "text", required: true }],
      },
    });
    expect(modelRes.statusCode).toBe(201);
  });

  afterAll(async () => {
    await app?.close();
    await db?.destroy();
    await container?.stop();
  });

  it("R01: matching If-Match succeeds on PATCH and DELETE and PATCH returns a new updatedAt", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Order 1" },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data as { id: string; updatedAt: string };

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/data/sales_r/order/${created.id}`,
      headers: {
        ...AUTH_HEADERS,
        "x-company-id": mainCompanyId,
        "if-match": `"${created.updatedAt}"`,
      },
      payload: { title: "Order 1 Updated" },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = patchRes.json().data as { title: string; updatedAt: string };
    expect(updated.title).toBe("Order 1 Updated");
    expect(updated.updatedAt).not.toBe(created.updatedAt);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/data/sales_r/order/${created.id}`,
      headers: {
        ...AUTH_HEADERS,
        "x-company-id": mainCompanyId,
        "if-match": `"${updated.updatedAt}"`,
      },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("R02: stale If-Match returns 412 RECORD_CHANGED on PATCH and DELETE leaving record unchanged", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Order 2" },
    });
    const created = createRes.json().data as { id: string; updatedAt: string };

    // First update advances updatedAt
    const patch1 = await app.inject({
      method: "PATCH",
      url: `/data/sales_r/order/${created.id}`,
      headers: {
        ...AUTH_HEADERS,
        "x-company-id": mainCompanyId,
        "if-match": `"${created.updatedAt}"`,
      },
      payload: { title: "Order 2 V2" },
    });
    expect(patch1.statusCode).toBe(200);

    // Stale PATCH fails with 412 RECORD_CHANGED
    const stalePatch = await app.inject({
      method: "PATCH",
      url: `/data/sales_r/order/${created.id}`,
      headers: {
        ...AUTH_HEADERS,
        "x-company-id": mainCompanyId,
        "if-match": `"${created.updatedAt}"`,
      },
      payload: { title: "Stale Overwrite" },
    });
    expect(stalePatch.statusCode).toBe(412);
    expect(stalePatch.json().error.code).toBe("RECORD_CHANGED");

    // Stale DELETE fails with 412 RECORD_CHANGED
    const staleDelete = await app.inject({
      method: "DELETE",
      url: `/data/sales_r/order/${created.id}`,
      headers: {
        ...AUTH_HEADERS,
        "x-company-id": mainCompanyId,
        "if-match": `"${created.updatedAt}"`,
      },
    });
    expect(staleDelete.statusCode).toBe(412);
    expect(staleDelete.json().error.code).toBe("RECORD_CHANGED");

    // Record still has V2 title
    const getRes = await app.inject({
      method: "GET",
      url: `/data/sales_r/order/${created.id}`,
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.title).toBe("Order 2 V2");
  });

  it("R03: malformed If-Match returns 400 and absent If-Match keeps last-write-wins behaviour", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Order 3" },
    });
    const created = createRes.json().data as { id: string; updatedAt: string };

    // Malformed headers (unquoted, not ISO datetime)
    for (const badHeader of ["not-quoted", `"not-a-date"`, `"2026-03-15T10:00:00"`, `""`]) {
      const badPatch = await app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": badHeader,
        },
        payload: { title: "Bad" },
      });
      expect(badPatch.statusCode).toBe(400);

      const badDelete = await app.inject({
        method: "DELETE",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": badHeader,
        },
      });
      expect(badDelete.statusCode).toBe(400);
    }

    // Absent If-Match -> last write wins
    const lwwPatch = await app.inject({
      method: "PATCH",
      url: `/data/sales_r/order/${created.id}`,
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Order 3 LWW" },
    });
    expect(lwwPatch.statusCode).toBe(200);
    expect(lwwPatch.json().data.title).toBe("Order 3 LWW");
  });

  it("R04: If-Match against another company record returns 404 without leaking existence", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Main Secret Order" },
    });
    const created = createRes.json().data as { id: string; updatedAt: string };

    // Attempt PATCH and DELETE from branchCompanyId with matching OR stale If-Match -> 404 (never 412)
    for (const ifMatch of [`"${created.updatedAt}"`, `"2000-01-01T00:00:00.000Z"`]) {
      const patchOther = await app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": branchCompanyId,
          "if-match": ifMatch,
        },
        payload: { title: "Hijack" },
      });
      expect(patchOther.statusCode).toBe(404);
      expect(patchOther.json().error.code).toBe("RECORD_NOT_FOUND");

      const delOther = await app.inject({
        method: "DELETE",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": branchCompanyId,
          "if-match": ifMatch,
        },
      });
      expect(delOther.statusCode).toBe(404);
      expect(delOther.json().error.code).toBe("RECORD_NOT_FOUND");
    }
  });

  it("R05: 20 rapid sequential updates produce strictly monotonic updatedAt and reject earlier If-Match values", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Rapid 0" },
    });
    const first = createRes.json().data as { id: string; updatedAt: string };
    const seenTimestamps: string[] = [first.updatedAt];

    let currentUpdatedAt = first.updatedAt;
    for (let i = 1; i <= 20; i++) {
      const res = await app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${first.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": `"${currentUpdatedAt}"`,
        },
        payload: { title: `Rapid ${i}` },
      });
      expect(res.statusCode).toBe(200);
      const nextUpdatedAt = res.json().data.updatedAt as string;
      expect(Date.parse(nextUpdatedAt)).toBeGreaterThan(Date.parse(currentUpdatedAt));
      seenTimestamps.push(nextUpdatedAt);
      currentUpdatedAt = nextUpdatedAt;
    }

    // Every earlier timestamp (0..19) is rejected with 412
    for (let i = 0; i < seenTimestamps.length - 1; i++) {
      const staleRes = await app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${first.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": `"${seenTimestamps[i]}"`,
        },
        payload: { title: "Should fail" },
      });
      expect(staleRes.statusCode).toBe(412);
    }
  });

  it("R06: two concurrent PATCHes with the same If-Match let exactly one succeed and return 412 for the other", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/data/sales_r/order",
      headers: { ...AUTH_HEADERS, "x-company-id": mainCompanyId },
      payload: { title: "Race Target" },
    });
    const created = createRes.json().data as { id: string; updatedAt: string };

    const [resA, resB] = await Promise.all([
      app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": `"${created.updatedAt}"`,
        },
        payload: { title: "Winner A" },
      }),
      app.inject({
        method: "PATCH",
        url: `/data/sales_r/order/${created.id}`,
        headers: {
          ...AUTH_HEADERS,
          "x-company-id": mainCompanyId,
          "if-match": `"${created.updatedAt}"`,
        },
        payload: { title: "Winner B" },
      }),
    ]);

    const statuses = [resA.statusCode, resB.statusCode].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 412]);
  });
});
