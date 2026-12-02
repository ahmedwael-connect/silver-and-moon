import {
  GlobalSearchResponseSchema,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchText,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { CompiledQuery } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75j-admin-01";
const VIEWER_TOKEN = "test-only-dev-api-token-m75j-viewer-02";
const OTHER_CO_TOKEN = "test-only-dev-api-token-m75j-otherco-03";

const VIEWER_USER_ID = "75a00001-1111-4111-8111-111111111111";
const OTHER_CO_USER_ID = "75a00002-2222-4222-8222-222222222222";

describe("M7.5j Arabic-Aware Full-Text & Fuzzy Search + Global Search (D91-D98)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";

  const crmApp = "m75j_crm";
  const invApp = "m75j_inv";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: VIEWER_TOKEN, id: VIEWER_USER_ID, roles: ["viewer_75j"], companies: ["CO_A_75J"] },
        {
          token: OTHER_CO_TOKEN,
          id: OTHER_CO_USER_ID,
          roles: ["viewer_75j"],
          companies: ["CO_B_75J"],
        },
      ],
    });

    const coA = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "CO_A_75J", name: "Company A 75j" },
    });
    expect(coA.statusCode).toBe(201);
    companyAId = (coA.json() as { data: { id: string } }).data.id;

    const coB = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "CO_B_75J", name: "Company B 75j" },
    });
    expect(coB.statusCode).toBe(201);
    companyBId = (coB.json() as { data: { id: string } }).data.id;

    // Create two apps: m75j_crm (contact, metric_only) and m75j_inv (item, secret_note)
    const crmRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: crmApp, label: "CRM 75j" },
    });
    expect(crmRes.statusCode).toBe(201);
    const crmAppId = (crmRes.json() as { id: string }).id;

    const invRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: invApp, label: "Inventory 75j" },
    });
    expect(invRes.statusCode).toBe(201);
    const invAppId = (invRes.json() as { id: string }).id;

    const contactModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${crmAppId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "contact",
        label: "Contact",
        scope: "company",
        fields: [
          { apiName: "full_name", label: "Full Name", type: "text", required: true },
          { apiName: "city", label: "City", type: "text", required: false },
          { apiName: "priority", label: "Priority", type: "number", required: false },
        ],
      },
    });
    expect(contactModelRes.statusCode).toBe(201);
    const contactModelJson = contactModelRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    const contactModelId = contactModelJson.id;
    const fullNameFieldId = contactModelJson.fields.find((f) => f.apiName === "full_name")?.id;
    expect(fullNameFieldId).toBeDefined();

    // Enable softDelete + displayField on contact
    const settingsRes = await app.inject({
      method: "PUT",
      url: `/meta/models/${contactModelId}/settings`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { baseRevision: 1, softDelete: true, displayFieldId: fullNameFieldId },
    });
    expect(settingsRes.statusCode).toBe(200);

    // Model with no text fields
    const metricModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${crmAppId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "metric_only",
        label: "Metric Only",
        scope: "company",
        fields: [{ apiName: "count", label: "Count", type: "number", required: true }],
      },
    });
    expect(metricModelRes.statusCode).toBe(201);

    // Readable item model in invApp
    const itemModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${invAppId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "item",
        label: "Item",
        scope: "company",
        fields: [
          { apiName: "sku_name", label: "SKU Name", type: "text", required: true },
          { apiName: "notes", label: "Notes", type: "text", required: false },
        ],
      },
    });
    expect(itemModelRes.statusCode).toBe(201);
    const itemModelId = (itemModelRes.json() as { id: string }).id;

    // Unreadable secret_note model in invApp
    const secretModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${invAppId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "secret_note",
        label: "Secret Note",
        scope: "company",
        fields: [{ apiName: "secret_text", label: "Secret Text", type: "text", required: true }],
      },
    });
    expect(secretModelRes.statusCode).toBe(201);

    // Grant viewer_75j read permission on contact & item only (NOT secret_note)
    const perm1 = await app.inject({
      method: "PUT",
      url: "/admin/roles/viewer_75j/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        permissions: [
          {
            modelId: contactModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
          {
            modelId: itemModelId,
            canRead: true,
            canCreate: false,
            canUpdate: false,
            canDelete: false,
          },
        ],
      },
    });
    expect(perm1.statusCode).toBe(200);

    // Seed records in Company A
    const createContact = async (
      payload: Record<string, unknown>,
      companyId = companyAId,
    ): Promise<string> => {
      const r = await app.inject({
        method: "POST",
        url: `/data/${crmApp}/contact`,
        headers: {
          authorization: `Bearer ${ADMIN_TOKEN}`,
          "x-company-id": companyId,
        },
        payload,
      });
      expect(r.statusCode).toBe(201);
      return (r.json() as { id: string }).id;
    };

    await createContact({ full_name: "أَحْمَدُ المِصْرِيّ", city: "القاهرة", priority: 10 });
    await createContact({ full_name: "مـحـمـد إبرآهيم", city: "الإسكندرية", priority: 20 });
    await createContact({ full_name: "مستشفى الرؤية", city: "مؤتة", priority: 30 });
    await createContact({ full_name: "Café Résumé", city: "Alexandria", priority: 40 });
    await createContact({ full_name: "Alexandira Harbor", city: "Coast", priority: 50 });

    const archivedId = await createContact({
      full_name: "Archived Cairo Contact",
      city: "القاهرة",
      priority: 99,
    });
    await app.inject({
      method: "DELETE",
      url: `/data/${crmApp}/contact/${archivedId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });

    // Seed record in Company B
    await createContact({ full_name: "Company B Secret Cairo", city: "القاهرة" }, companyBId);

    // Seed item in Company A
    await app.inject({
      method: "POST",
      url: `/data/${invApp}/item`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { sku_name: "قلم حبر أزرق", notes: "Alexandria branch supply" },
    });

    // Seed secret_note in Company A
    await app.inject({
      method: "POST",
      url: `/data/${invApp}/secret_note`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { secret_text: "Alexandria classified memo" },
    });

    // Seed metric_only in Company A
    await app.inject({
      method: "POST",
      url: `/data/${crmApp}/metric_only`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      payload: { count: 42 },
    });
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D91: Arabic normalization search matches Alef, Taa Marbuta, Alef Maqsura, Hamza, Tashkeel, and Tatweel variants", async () => {
    const queries = [
      { q: "احمد", expectMatch: "أَحْمَدُ المِصْرِيّ" },
      { q: "القاهره", expectMatch: "أَحْمَدُ المِصْرِيّ" },
      { q: "محمد ابراهيم", expectMatch: "مـحـمـد إبرآهيم" },
      { q: "مستشفي الرويه", expectMatch: "مستشفى الرؤية" },
      { q: "موته", expectMatch: "مستشفى الرؤية" },
    ];

    for (const { q, expectMatch } of queries) {
      const res = await app.inject({
        method: "GET",
        url: `/data/${crmApp}/contact?q=${encodeURIComponent(q)}`,
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { data: Array<{ full_name: string }> };
      expect(body.data.some((r) => r.full_name === expectMatch)).toBe(true);
    }
  });

  it("D92: Latin accent folding (unaccent) and case-insensitive substring matching work", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/contact?q=${encodeURIComponent("cafe resume")}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<{ full_name: string }> };
    expect(body.data.map((r) => r.full_name)).toContain("Café Résumé");
  });

  it("D93: Fuzzy typo tolerance via pg_trgm word_similarity ranks exact/substring matches ahead of fuzzy matches", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/contact?q=${encodeURIComponent("Alexandria")}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { data: Array<{ full_name: string; city: string | null }> };
    expect(body.data.length).toBeGreaterThanOrEqual(2);
    // Substring match ("Café Résumé" with city "Alexandria") ranks ahead of fuzzy match ("Alexandira Harbor")
    expect(body.data[0]?.full_name).toBe("Café Résumé");
    expect(body.data.some((r) => r.full_name === "Alexandira Harbor")).toBe(true);
  });

  it("D94: ?q= combines with filter, archived, sort, rejects >200 chars with 400, and returns [] on text-less models", async () => {
    // Combines with filter + archived
    const filteredRes = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/contact?q=${encodeURIComponent("القاهره")}&archived=all&filter=${encodeURIComponent(JSON.stringify({ field: "priority", op: "gte", value: 50 }))}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(filteredRes.statusCode).toBe(200);
    const filteredBody = filteredRes.json() as { data: Array<{ full_name: string }> };
    expect(filteredBody.data.map((r) => r.full_name)).toEqual(["Archived Cairo Contact"]);

    // Explicit sort overrides relevance ordering
    const sortedRes = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/contact?q=${encodeURIComponent("Alexandria")}&sort=-priority`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(sortedRes.statusCode).toBe(200);
    const sortedBody = sortedRes.json() as { data: Array<{ full_name: string; priority: number }> };
    expect(sortedBody.data[0]?.full_name).toBe("Alexandira Harbor");

    // >200 chars -> 400 VALIDATION_FAILED
    const tooLongRes = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/contact?q=${"a".repeat(MAX_SEARCH_QUERY_LENGTH + 1)}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(tooLongRes.statusCode).toBe(400);
    expect((tooLongRes.json() as { error: { code: string } }).error.code).toBe("VALIDATION_FAILED");

    // Model with no text fields -> []
    const noTextRes = await app.inject({
      method: "GET",
      url: `/data/${crmApp}/metric_only?q=42`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(noTextRes.statusCode).toBe(200);
    expect((noTextRes.json() as { data: unknown[] }).data).toEqual([]);
  });

  it("D95: GET /data/search returns grouped cross-app/cross-model hits with displayLabel, matchedField, and score ordering", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/data/search?q=${encodeURIComponent("Alexandria")}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    const parsed = GlobalSearchResponseSchema.safeParse(res.json());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const hits = parsed.data.data;
    expect(hits.some((h) => h.appApiName === crmApp && h.modelApiName === "contact")).toBe(true);
    expect(hits.some((h) => h.appApiName === invApp && h.modelApiName === "item")).toBe(true);

    const exactIdx = hits.findIndex((h) => h.displayLabel === "Café Résumé");
    const fuzzyIdx = hits.findIndex((h) => h.displayLabel === "Alexandira Harbor");
    expect(exactIdx).toBeGreaterThanOrEqual(0);
    expect(fuzzyIdx).toBeGreaterThan(exactIdx);
  });

  it("D96: GET /data/search enforces read permissions and company-scope isolation (403 on unauthorized X-Company-Id)", async () => {
    // Viewer can see contact & item, but NOT secret_note, and NOT Company B records
    const viewerRes = await app.inject({
      method: "GET",
      url: `/data/search?q=${encodeURIComponent("Alexandria")}`,
      headers: { authorization: `Bearer ${VIEWER_TOKEN}`, "x-company-id": companyAId },
    });
    expect(viewerRes.statusCode).toBe(200);
    const viewerBody = GlobalSearchResponseSchema.parse(viewerRes.json());
    expect(viewerBody.data.some((h) => h.modelApiName === "secret_note")).toBe(false);
    expect(viewerBody.data.some((h) => h.modelApiName === "contact")).toBe(true);
    expect(viewerBody.data.some((h) => h.modelApiName === "item")).toBe(true);

    // Company isolation: Company B search does not leak Company A, and Company A does not leak Company B
    const companyARes = await app.inject({
      method: "GET",
      url: `/data/search?q=${encodeURIComponent("Company B Secret")}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(companyARes.statusCode).toBe(200);
    expect(GlobalSearchResponseSchema.parse(companyARes.json()).data).toEqual([]);

    // Viewer requesting Company B in X-Company-Id -> 403
    const forbiddenRes = await app.inject({
      method: "GET",
      url: `/data/search?q=${encodeURIComponent("Cairo")}`,
      headers: { authorization: `Bearer ${VIEWER_TOKEN}`, "x-company-id": companyBId },
    });
    expect(forbiddenRes.statusCode).toBe(403);
  });

  it("D97: GET /data/search validates empty/whitespace q, q.length > 200 (400), and unauthenticated requests (401)", async () => {
    const unauth = await app.inject({ method: "GET", url: "/data/search?q=test" });
    expect(unauth.statusCode).toBe(401);

    const emptyRes = await app.inject({
      method: "GET",
      url: "/data/search?q=%20%20%20",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(emptyRes.statusCode).toBe(400);
    expect((emptyRes.json() as { error: { code: string } }).error.code).toBe("VALIDATION_FAILED");

    const tooLongRes = await app.inject({
      method: "GET",
      url: `/data/search?q=${"x".repeat(MAX_SEARCH_QUERY_LENGTH + 1)}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}`, "x-company-id": companyAId },
    });
    expect(tooLongRes.statusCode).toBe(400);
    expect((tooLongRes.json() as { error: { code: string } }).error.code).toBe("VALIDATION_FAILED");
  });

  it("D98: normalizeSearchText in @erp/shared matches Postgres public.sm_normalize_search byte-for-byte", async () => {
    const samples = [
      "أَحْمَدُ المِصْرِيّ",
      "إبراهيمُ وَآدمُ ٱلرحمن",
      "مـحـمـد — القاهرة ى ة ؤ ئ",
      "Café Résumé Crème Brûlée",
      "   Mixed   العَرَبِيَّة   &  ASCII!  123  ",
      "تَشْكِيلٌ كَامِلٌ ً ٌ ٍ َ ُ ِ ّ ْ ٰ",
    ];

    for (const sample of samples) {
      const pgRes = await db.executeQuery<{ norm: string }>(
        CompiledQuery.raw("SELECT public.sm_normalize_search($1) AS norm", [sample]),
      );
      expect(pgRes.rows[0]?.norm).toBe(normalizeSearchText(sample));
    }
  });
});
