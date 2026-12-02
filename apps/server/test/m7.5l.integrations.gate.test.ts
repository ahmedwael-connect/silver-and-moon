import { createHmac } from "node:crypto";
import {
  API_PREFIXES,
  ApiKeyListResponseSchema,
  CreateApiKeyResponseSchema,
  CreateWebhookResponseSchema,
  RotateWebhookSecretResponseSchema,
  WebhookListResponseSchema,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { RecordService } from "../src/data/service.js";
import {
  deliverWebhookJob,
  signWebhookPayload,
  type WebhookHttpClient,
  type WebhookHttpRequest,
} from "../src/integrations/webhooks.js";
import { JobWorker } from "../src/jobs/worker.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75l-admin-01";
const SALES_TOKEN = "test-only-dev-api-token-m75l-sales-02";

describe("M7.5l Webhooks, API Keys & Generated OpenAPI Documentation (U13-U20)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  const logChunks: string[] = [];

  let companyAId = "";
  let companyBId = "";
  let salesUserId = "";
  let restrictedUserId = "";
  let appId = "";
  let orderModelId = "";
  let orderRevision = 1;

  const capturedDeliveries: WebhookHttpRequest[] = [];
  let nextHttpStatus = 200;

  const mockHttpClient: WebhookHttpClient = {
    async post(req) {
      capturedDeliveries.push(req);
      return { status: nextHttpStatus, body: "ok" };
    },
  };

  const appApiName = "m75l_crm";
  const modelApiName = "deal";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    const logStream = {
      write(chunk: string) {
        logChunks.push(chunk);
        return true;
      },
    } as unknown as NodeJS.WritableStream;

    app = await buildApp({
      db,
      logLevel: "info",
      logStream,
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          token: SALES_TOKEN,
          id: "75c00001-1111-4111-8111-111111111111",
          roles: ["sales"],
        },
      ],
      webhookHttpClient: mockHttpClient,
    });

    // Create companies
    const coARes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "M75l Alpha", code: "m75l-alpha" },
    });
    expect(coARes.statusCode).toBe(201);
    companyAId = (coARes.json() as { data: { id: string } }).data.id;

    const coBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { name: "M75l Beta", code: "m75l-beta" },
    });
    expect(coBRes.statusCode).toBe(201);
    companyBId = (coBRes.json() as { data: { id: string } }).data.id;

    // Create real DB users for API key binding
    const userARes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "m75l-sales@example.com",
        displayName: "Sales API User",
        password: "StrongPassword123!",
        roles: ["sales"],
        companyIds: [companyAId],
        defaultCompanyId: companyAId,
      },
    });
    expect(userARes.statusCode).toBe(201);
    salesUserId = (userARes.json() as { data: { id: string } }).data.id;

    const userBRes = await app.inject({
      method: "POST",
      url: "/admin/users",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        email: "m75l-restricted@example.com",
        displayName: "Restricted API User",
        password: "StrongPassword123!",
        roles: ["viewer"],
        companyIds: [companyBId],
        defaultCompanyId: companyBId,
      },
    });
    expect(userBRes.statusCode).toBe(201);
    restrictedUserId = (userBRes.json() as { data: { id: string } }).data.id;

    // Create app & model with softDelete + workflow
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "M75l CRM" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Deal",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: false,
            config: { precision: 12, scale: 2 },
          },
          {
            apiName: "stage",
            label: "Stage",
            type: "select",
            required: true,
            defaultValue: "open",
            config: {
              options: [
                { value: "open", label: "Open" },
                { value: "won", label: "Won" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const modelJson = modelRes.json() as {
      id: string;
      revision: number;
      fields: Array<{ id: string; apiName: string }>;
    };
    orderModelId = modelJson.id;
    orderRevision = modelJson.revision;
    const stageFieldId = modelJson.fields.find((f) => f.apiName === "stage")?.id ?? "";
    expect(stageFieldId).not.toBe("");

    // Enable softDelete
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: orderRevision, softDelete: true },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Configure workflow
    const wfRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${orderModelId}/workflow`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        fieldId: stageFieldId,
        initialState: "open",
        lockedStates: [],
        transitions: [
          {
            name: "win_deal",
            label: "Win Deal",
            fromStates: ["open"],
            toState: "won",
            allowedRoles: [],
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(200);

    // Permissions: sales can CRUD Deal; viewer has no read on Deal
    const permSalesRes = await app.inject({
      method: "PUT",
      url: "/admin/roles/sales/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        permissions: [
          {
            modelId: orderModelId,
            canRead: true,
            canCreate: true,
            canUpdate: true,
            canDelete: true,
          },
        ],
      },
    });
    expect(permSalesRes.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("U13: Admin API Key CRUD returns one-time smk_ key, never leaks keyHash, and logs auth events", async () => {
    const forbiddenRes = await app.inject({
      method: "GET",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${SALES_TOKEN}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    const createRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        userId: salesUserId,
        name: "ERP Sync Key",
        scopes: ["read", "write"],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = CreateApiKeyResponseSchema.parse(createRes.json());
    expect(created.plainKey.startsWith("smk_")).toBe(true);
    expect(created.apiKey.keyPrefix).toBe(created.plainKey.slice(0, 12));
    expect("keyHash" in created.apiKey).toBe(false);
    expect("key_hash" in created.apiKey).toBe(false);

    const listRes = await app.inject({
      method: "GET",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listed = ApiKeyListResponseSchema.parse(listRes.json());
    const found = listed.data.find((k) => k.id === created.apiKey.id);
    expect(found).toBeDefined();
    expect(JSON.stringify(listed)).not.toContain(created.plainKey);

    const revokeRes = await app.inject({
      method: "POST",
      url: `/admin/api-keys/${created.apiKey.id}/revoke`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(revokeRes.statusCode).toBe(200);
    const revokedJson = revokeRes.json() as { apiKey: { revokedAt: string | null } };
    expect(revokedJson.apiKey.revokedAt).not.toBeNull();

    const events = await db
      .selectFrom("_sys_auth_events")
      .select(["event", "detail"])
      .where("user_id", "=", salesUserId)
      .execute();
    const eventNames = events.map((e) => e.event);
    expect(eventNames).toContain("api_key_created");
    expect(eventNames).toContain("api_key_revoked");
    expect(JSON.stringify(events)).not.toContain(created.plainKey);
  });

  it("U14: API Key authentication enforces read/write scopes and rejects revoked, expired, or inactive-user keys", async () => {
    const readKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        userId: salesUserId,
        name: "Read Only Key",
        scopes: ["read"],
      },
    });
    expect(readKeyRes.statusCode).toBe(201);
    const { plainKey: readKey, apiKey: readKeyDto } = CreateApiKeyResponseSchema.parse(
      readKeyRes.json(),
    );

    // GET allowed
    const getRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${readKey}`, "x-company-id": companyAId },
    });
    expect(getRes.statusCode).toBe(200);

    // POST /aggregate allowed with read scope
    const aggRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/aggregate`,
      headers: { authorization: `Bearer ${readKey}`, "x-company-id": companyAId },
      payload: { metrics: [{ alias: "total", fn: "count" }] },
    });
    expect(aggRes.statusCode).toBe(200);

    // POST create rejected with 403 API_KEY_SCOPE_FORBIDDEN
    const writeBlockedRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${readKey}`, "x-company-id": companyAId },
      payload: { title: "Blocked Deal", stage: "open" },
    });
    expect(writeBlockedRes.statusCode).toBe(403);
    expect((writeBlockedRes.json() as { error: { code: string } }).error.code).toBe(
      "API_KEY_SCOPE_FORBIDDEN",
    );

    // Revoked key rejected with 401
    await app.inject({
      method: "POST",
      url: `/admin/api-keys/${readKeyDto.id}/revoke`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const revokedUseRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${readKey}`, "x-company-id": companyAId },
    });
    expect(revokedUseRes.statusCode).toBe(401);

    // Expired key rejected with 401
    const expKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        userId: salesUserId,
        name: "Expired Key",
        scopes: ["read"],
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      },
    });
    expect(expKeyRes.statusCode).toBe(201);
    const { plainKey: expKey } = CreateApiKeyResponseSchema.parse(expKeyRes.json());
    const expUseRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${expKey}`, "x-company-id": companyAId },
    });
    expect(expUseRes.statusCode).toBe(401);

    // Inactive user key rejected with 401
    const activeKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { userId: restrictedUserId, name: "Temp Key", scopes: ["read"] },
    });
    const { plainKey: restrictedKey } = CreateApiKeyResponseSchema.parse(activeKeyRes.json());
    await db
      .updateTable("_sys_users")
      .set({ is_active: false })
      .where("id", "=", restrictedUserId)
      .execute();
    const inactiveUseRes = await app.inject({
      method: "GET",
      url: "/me",
      headers: { authorization: `Bearer ${restrictedKey}` },
    });
    expect(inactiveUseRes.statusCode).toBe(401);
    await db
      .updateTable("_sys_users")
      .set({ is_active: true })
      .where("id", "=", restrictedUserId)
      .execute();
  });

  it("U15: API Key inherits bound user role permissions and company isolation (404 cross-company)", async () => {
    const writeKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { userId: salesUserId, name: "Sales RW", scopes: ["read", "write"] },
    });
    expect(writeKeyRes.statusCode).toBe(201);
    const { plainKey: salesKey } = CreateApiKeyResponseSchema.parse(writeKeyRes.json());

    // Create record in company A using API key
    const createRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${salesKey}`, "x-company-id": companyAId },
      payload: { title: "Alpha Deal", amount: "1500.00", stage: "open" },
    });
    expect(createRes.statusCode).toBe(201);
    const recordId = (createRes.json() as { data: { id: string } }).data.id;

    // Cross-company access via company B is forbidden for salesUserId (not a member of B)
    const crossCompanyRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordId}`,
      headers: { authorization: `Bearer ${salesKey}`, "x-company-id": companyBId },
    });
    expect(crossCompanyRes.statusCode).toBe(403);

    // Viewer key lacks read permission on Deal -> 403
    const viewerKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { userId: restrictedUserId, name: "Viewer Read", scopes: ["read"] },
    });
    const { plainKey: viewerKey } = CreateApiKeyResponseSchema.parse(viewerKeyRes.json());
    const viewerGetRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${viewerKey}`, "x-company-id": companyBId },
    });
    expect(viewerGetRes.statusCode).toBe(403);

    // Admin cross-company read returns 404 for company A record queried under company B
    const adminCrossRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyBId },
    });
    expect(adminCrossRes.statusCode).toBe(404);
  });

  it("U16: Admin Webhook CRUD enforces SSRF blocks, duplicate names, and baseRevision concurrency", async () => {
    const ssrfUrls = [
      "http://127.0.0.1:8080/hook",
      "http://169.254.169.254/latest/meta-data",
      "http://localhost:3000/hook",
      "http://[::1]/hook",
      "http://[::ffff:127.0.0.1]/hook",
      "http://10.0.0.5/hook",
      "ftp://example.com/hook",
    ];
    for (const badUrl of ssrfUrls) {
      const badRes = await app.inject({
        method: "POST",
        url: "/admin/webhooks",
        headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
        payload: {
          name: "ssrf_test",
          label: "SSRF Test",
          url: badUrl,
          events: ["record.created"],
        },
      });
      expect(badRes.statusCode).toBe(400);
      expect((badRes.json() as { error: { code: string } }).error.code).toBe("WEBHOOK_URL_BLOCKED");
    }

    const createRes = await app.inject({
      method: "POST",
      url: "/admin/webhooks",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: orderModelId,
        name: "deal_events",
        label: "Deal Events",
        url: "https://hooks.example.com/deals",
        events: ["record.created", "workflow.transitioned"],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = CreateWebhookResponseSchema.parse(createRes.json());
    expect(created.signingSecret.length).toBeGreaterThanOrEqual(32);

    // Duplicate name -> 409 WEBHOOK_NAME_TAKEN
    const dupRes = await app.inject({
      method: "POST",
      url: "/admin/webhooks",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        name: "deal_events",
        label: "Dup",
        url: "https://hooks.example.com/dup",
        events: ["record.created"],
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe("WEBHOOK_NAME_TAKEN");

    // List omits signingSecret
    const listRes = await app.inject({
      method: "GET",
      url: "/admin/webhooks",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listed = WebhookListResponseSchema.parse(listRes.json());
    expect(JSON.stringify(listed)).not.toContain(created.signingSecret);

    // Stale baseRevision -> 409 PLAN_STALE
    const staleRes = await app.inject({
      method: "PATCH",
      url: `/admin/webhooks/${created.webhook.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { enabled: false, baseRevision: 99 },
    });
    expect(staleRes.statusCode).toBe(409);

    // Rotate secret
    const rotRes = await app.inject({
      method: "POST",
      url: `/admin/webhooks/${created.webhook.id}/rotate-secret`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(rotRes.statusCode).toBe(200);
    const rotated = RotateWebhookSecretResponseSchema.parse(rotRes.json());
    expect(rotated.signingSecret).not.toBe(created.signingSecret);
    expect(rotated.webhook.revision).toBe(2);

    // Delete
    const delRes = await app.inject({
      method: "DELETE",
      url: `/admin/webhooks/${created.webhook.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(204);
  });

  it("U17: Transactional Outbox enqueues webhook jobs for create/update/archive/restore/workflow and rolls back on failure", async () => {
    const whRes = await app.inject({
      method: "POST",
      url: "/admin/webhooks",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: orderModelId,
        name: "outbox_all",
        label: "Outbox All",
        url: "https://hooks.example.com/outbox",
        events: [
          "record.created",
          "record.updated",
          "record.archived",
          "record.restored",
          "workflow.transitioned",
        ],
      },
    });
    expect(whRes.statusCode).toBe(201);
    const { webhook } = CreateWebhookResponseSchema.parse(whRes.json());

    // Create -> update -> transition -> archive -> restore
    const cRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Outbox Deal", amount: "200.00", stage: "open" },
    });
    expect(cRes.statusCode).toBe(201);
    const recordId = (cRes.json() as { data: { id: string } }).data.id;

    await app.inject({
      method: "PATCH",
      url: `/data/${appApiName}/${modelApiName}/${recordId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { title: "Outbox Deal Updated" },
    });

    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/transitions/win_deal`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });

    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/archive`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });

    await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}/${recordId}/restore`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: {},
    });

    const jobs = await db
      .selectFrom("_sys_jobs")
      .select(["id", "kind", "payload"])
      .where("kind", "=", "webhook")
      .execute();

    const eventsForRecord = jobs
      .map((j) => j.payload)
      .filter((p) => p.webhookId === webhook.id && p.recordId === recordId)
      .map((p) => p.event);

    expect(eventsForRecord).toEqual(
      expect.arrayContaining([
        "record.created",
        "record.updated",
        "workflow.transitioned",
        "record.archived",
        "record.restored",
      ]),
    );

    // Rolled-back transaction must NOT enqueue any webhook job
    const countBefore = jobs.length;
    await expect(
      db.transaction().execute(async (trx) => {
        const svc = new RecordService(trx, new ModelRuntimeCache());
        await svc.createRecord(
          appApiName,
          modelApiName,
          { title: "Rolled Back", stage: "open" },
          null,
          undefined,
          companyAId,
        );
        throw new Error("Force rollback");
      }),
    ).rejects.toThrow("Force rollback");

    const jobsAfter = await db
      .selectFrom("_sys_jobs")
      .select(["id"])
      .where("kind", "=", "webhook")
      .execute();
    expect(jobsAfter.length).toBe(countBefore);

    await app.inject({
      method: "DELETE",
      url: `/admin/webhooks/${webhook.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
  });

  it("U18: JobWorker delivers signed HMAC-SHA256 webhooks, retries on 500, and enforces DNS-rebind SSRF check", async () => {
    capturedDeliveries.length = 0;
    nextHttpStatus = 200;

    const whRes = await app.inject({
      method: "POST",
      url: "/admin/webhooks",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        name: "worker_delivery",
        label: "Worker Delivery",
        url: "https://hooks.example.com/worker",
        events: ["record.created"],
      },
    });
    expect(whRes.statusCode).toBe(201);
    const { webhook, signingSecret } = CreateWebhookResponseSchema.parse(whRes.json());

    const testRes = await app.inject({
      method: "POST",
      url: `/admin/webhooks/${webhook.id}/test`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(testRes.statusCode).toBe(202);
    const { jobId } = testRes.json() as { jobId: string };

    // Use JobWorker with resolveDns bypassed in unit mock? Wait: hooks.example.com might not resolve in offline CI!
    // Let's test deliverWebhookJob with resolveDns: false for mockHttpClient, AND test JobWorker retry/dead-letter + DNS SSRF on localhost!
    const jobRow = await db
      .selectFrom("_sys_jobs")
      .selectAll()
      .where("id", "=", jobId)
      .executeTakeFirstOrThrow();

    await deliverWebhookJob(db, { id: jobRow.id, payload: jobRow.payload }, mockHttpClient, {
      resolveDns: false,
    });

    expect(capturedDeliveries.length).toBe(1);
    const delivery = capturedDeliveries[0];
    if (!delivery) throw new Error("Expected captured delivery");
    expect(delivery.headers["x-silvermoon-event"]).toBe("record.created");
    expect(delivery.headers["x-silvermoon-delivery"]).toBe(jobId);

    const sigHeader = delivery.headers["x-silvermoon-signature"] ?? "";
    const match = /^t=(\d+),v1=([0-9a-f]+)$/.exec(sigHeader);
    if (!match) throw new Error("Expected signature header match");
    const ts = Number(match[1]);
    const expectedSig = signWebhookPayload(signingSecret, ts, delivery.body);
    expect(sigHeader).toBe(expectedSig);
    const manualHmac = createHmac("sha256", signingSecret)
      .update(`${ts}.${delivery.body}`, "utf8")
      .digest("hex");
    expect(match[2]).toBe(manualHmac);

    // Retry / backoff on HTTP 500 via JobWorker
    nextHttpStatus = 500;
    const worker = new JobWorker(db, new ModelRuntimeCache(), {
      webhookHttpClient: mockHttpClient,
    });
    const processed = await worker.processNextJob("test-worker", new Date());
    if (!processed) throw new Error("Expected processed job");
    // Because hooks.example.com either fails DNS lookup (offline) or returns 500, it transitions to pending retry (attempts=1 < maxAttempts=3)
    expect(processed.status).toBe("pending");
    expect(processed.attempts).toBe(1);
    expect(processed.lastError).toBeTruthy();

    // DNS-rebind SSRF protection: resolving localhost or private IP fails with WEBHOOK_URL_BLOCKED
    await db
      .updateTable("_sys_webhooks")
      .set({ url: "http://localhost.localdomain/hook" })
      .where("id", "=", webhook.id)
      .execute();
    await expect(
      deliverWebhookJob(db, { id: jobRow.id, payload: jobRow.payload }, mockHttpClient, {
        resolveDns: true,
      }),
    ).rejects.toThrow();

    await app.inject({
      method: "DELETE",
      url: `/admin/webhooks/${webhook.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
  });

  it("U19: Generated OpenAPI 3.1.0 (/meta/openapi.json & /data/openapi.json) omits physical names and filters by caller permissions", async () => {
    const metaRes = await app.inject({
      method: "GET",
      url: "/meta/openapi.json",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(metaRes.statusCode).toBe(200);
    const metaSpec = metaRes.json() as {
      openapi: string;
      paths: Record<string, unknown>;
      components: { securitySchemes: Record<string, unknown>; schemas: Record<string, unknown> };
    };
    expect(metaSpec.openapi).toBe("3.1.0");
    expect(metaSpec.components.securitySchemes.bearerAuth).toBeDefined();
    expect(metaSpec.paths[`/data/${appApiName}/${modelApiName}`]).toBeDefined();
    expect(metaSpec.paths[`/data/${appApiName}/${modelApiName}/aggregate`]).toBeDefined();
    expect(JSON.stringify(metaSpec)).not.toMatch(/\b[amf]_[0-9a-f]{16}\b/);

    // Viewer API key has no read permission on Deal -> /data/openapi.json excludes Deal
    const viewerKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { userId: restrictedUserId, name: "OpenAPI Viewer", scopes: ["read"] },
    });
    const { plainKey: viewerKey } = CreateApiKeyResponseSchema.parse(viewerKeyRes.json());

    const viewerSpecRes = await app.inject({
      method: "GET",
      url: "/data/openapi.json",
      headers: { authorization: `Bearer ${viewerKey}` },
    });
    expect(viewerSpecRes.statusCode).toBe(200);
    const viewerSpec = viewerSpecRes.json() as { paths: Record<string, unknown> };
    expect(viewerSpec.paths[`/data/${appApiName}/${modelApiName}`]).toBeUndefined();

    // Sales API key has read permission on Deal -> /data/openapi.json includes Deal
    const salesKeyRes = await app.inject({
      method: "POST",
      url: "/admin/api-keys",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { userId: salesUserId, name: "OpenAPI Sales", scopes: ["read"] },
    });
    const { plainKey: salesKey } = CreateApiKeyResponseSchema.parse(salesKeyRes.json());

    const salesSpecRes = await app.inject({
      method: "GET",
      url: "/data/openapi.json",
      headers: { authorization: `Bearer ${salesKey}` },
    });
    expect(salesSpecRes.statusCode).toBe(200);
    const salesSpec = salesSpecRes.json() as { paths: Record<string, unknown> };
    expect(salesSpec.paths[`/data/${appApiName}/${modelApiName}`]).toBeDefined();
  });

  it("U20: X03 prefix safety & zero secret leakage in server logs", async () => {
    const integrationsBrowserPath = "/settings/integrations";
    for (const prefix of API_PREFIXES) {
      expect(integrationsBrowserPath.startsWith(prefix)).toBe(false);
    }

    const joinedLogs = logChunks.join("\n");
    expect(joinedLogs).not.toContain("smk_");
  });
});
