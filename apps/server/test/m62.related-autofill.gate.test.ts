import type {
  CompanyDto,
  DataRecord,
  ModelWithFieldsDto,
  ResolveRelatedResponse,
  SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m62-admin-01";
const NO_TARGET_READ_TOKEN = "test-only-dev-api-token-m62-reader-02";
const NO_TARGET_READ_ID = "62a00001-1111-4111-8111-111111111111";

describe("M62 No-Code Related & Auto-Fill Fields (D312–D317)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let customerModelId = "";
  let invoiceModelId = "";

  let customerA1: DataRecord;
  let customerA2: DataRecord;
  let customerB1: DataRecord;

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authReader = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${NO_TARGET_READ_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        {
          id: NO_TARGET_READ_ID,
          roles: ["m62_invoice_only"],
          token: NO_TARGET_READ_TOKEN,
        },
      ],
    });
    await app.ready();

    // Companies A & B
    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    expect(companiesRes.statusCode).toBe(200);
    const existingCompanies = (companiesRes.json() as { data: CompanyDto[] }).data;
    companyAId = existingCompanies[0]?.id ?? "";
    expect(companyAId).toBeTruthy();

    const compBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { name: "M62 Company B", code: "M62B" },
    });
    expect(compBRes.statusCode).toBe(201);
    companyBId = (compBRes.json() as { data: CompanyDto }).data.id;

    // Seed reader user row so FK on _sys_user_companies is satisfied, then assign to Company A
    await db
      .insertInto("_sys_users")
      .values({
        id: NO_TARGET_READ_ID,
        email: "m62-reader@example.com",
        display_name: "M62 Reader",
        password_hash: "test-hash-m62",
        is_active: true,
      })
      .onConflict((oc) => oc.column("id").doNothing())
      .execute();

    const assignRes = await app.inject({
      method: "PUT",
      url: `/admin/users/${NO_TARGET_READ_ID}/companies`,
      headers: authAdmin(),
      payload: { companyIds: [companyAId], defaultCompanyId: companyAId },
    });
    expect(assignRes.statusCode).toBe(200);

    // Create app
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "billing", label: "Billing M62" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // Create customer model
    const custModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "customer",
        label: "Customer",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "email", label: "Email", type: "text" },
          { apiName: "default_note", label: "Default Note", type: "text" },
          {
            apiName: "unit_rate",
            label: "Unit Rate",
            type: "decimal",
            config: { precision: 12, scale: 2 },
          },
        ],
      },
    });
    expect(custModelRes.statusCode).toBe(201);
    customerModelId = (custModelRes.json() as ModelWithFieldsDto).id;

    // Create invoice model with related & autoFill fields
    const invModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: customerModelId, onDelete: "set_null" },
          },
          {
            apiName: "customer_email",
            label: "Customer Email",
            type: "text",
            config: {
              related: { viaField: "customer_id", targetField: "email" },
            },
          },
          {
            apiName: "note",
            label: "Note",
            type: "text",
            config: {
              autoFill: {
                viaField: "customer_id",
                targetField: "default_note",
                overwrite: "if_empty",
              },
            },
          },
          {
            apiName: "rate",
            label: "Rate",
            type: "decimal",
            config: {
              precision: 12,
              scale: 2,
              autoFill: {
                viaField: "customer_id",
                targetField: "unit_rate",
                overwrite: "always",
              },
            },
          },
        ],
      },
    });
    expect(invModelRes.statusCode).toBe(201);
    invoiceModelId = (invModelRes.json() as ModelWithFieldsDto).id;

    // Grant m62_invoice_only access to invoice ONLY (no read on customer)
    const permRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: authAdmin(),
      payload: {
        role: "m62_invoice_only",
        modelId: invoiceModelId,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canDelete: false,
      },
    });
    expect(permRes.statusCode).toBe(200);

    // Seed customers
    const cA1Res = await app.inject({
      method: "POST",
      url: "/data/billing/customer",
      headers: authAdmin(companyAId),
      payload: {
        name: "Acme Corp",
        email: "ap@acme.example",
        default_note: "Net 30 terms",
        unit_rate: "150.00",
      },
    });
    expect(cA1Res.statusCode).toBe(201);
    customerA1 = (cA1Res.json() as { data: DataRecord }).data;

    const cA2Res = await app.inject({
      method: "POST",
      url: "/data/billing/customer",
      headers: authAdmin(companyAId),
      payload: {
        name: "Beta LLC",
        email: "finance@beta.example",
        default_note: "Net 15 terms",
        unit_rate: "225.50",
      },
    });
    expect(cA2Res.statusCode).toBe(201);
    customerA2 = (cA2Res.json() as { data: DataRecord }).data;

    const cB1Res = await app.inject({
      method: "POST",
      url: "/data/billing/customer",
      headers: authAdmin(companyBId),
      payload: {
        name: "Secret B Corp",
        email: "secret@companyb.example",
        default_note: "Confidential B",
        unit_rate: "999.99",
      },
    });
    expect(cB1Res.statusCode).toBe(201);
    customerB1 = (cB1Res.json() as { data: DataRecord }).data;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D312: related mirror auto-populates from many_to_one target on create and re-syncs on update / clears to null", async () => {
    // Create with customerA1 (even if caller sends a spoofed email, related wins)
    const createRes = await app.inject({
      method: "POST",
      url: "/data/billing/invoice",
      headers: authAdmin(companyAId),
      payload: {
        title: "INV-001",
        customer_id: customerA1.id,
        customer_email: "spoof@evil.example",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = (createRes.json() as { data: DataRecord }).data;
    expect(created.customer_email).toBe("ap@acme.example");

    // Update customer_id to customerA2 -> related re-syncs
    const updateRes = await app.inject({
      method: "PATCH",
      url: `/data/billing/invoice/${created.id}`,
      headers: authAdmin(companyAId),
      payload: { customer_id: customerA2.id },
    });
    expect(updateRes.statusCode).toBe(200);
    const updated = (updateRes.json() as { data: DataRecord }).data;
    expect(updated.customer_email).toBe("finance@beta.example");

    // Clear customer_id -> related clears to null
    const clearRes = await app.inject({
      method: "PATCH",
      url: `/data/billing/invoice/${created.id}`,
      headers: authAdmin(companyAId),
      payload: { customer_id: null },
    });
    expect(clearRes.statusCode).toBe(200);
    const cleared = (clearRes.json() as { data: DataRecord }).data;
    expect(cleared.customer_email).toBeNull();
  });

  it("D313: autoFill (if_empty) populates when empty on create, preserves explicit user override, and overwrite always updates when viaField changes", async () => {
    // Create with empty note & rate -> both auto-fill
    const createEmptyRes = await app.inject({
      method: "POST",
      url: "/data/billing/invoice",
      headers: authAdmin(companyAId),
      payload: { title: "INV-002", customer_id: customerA1.id },
    });
    expect(createEmptyRes.statusCode).toBe(201);
    const invEmpty = (createEmptyRes.json() as { data: DataRecord }).data;
    expect(invEmpty.note).toBe("Net 30 terms");
    expect(invEmpty.rate).toBe("150.00");

    // Create with explicit note override -> note is preserved, rate auto-fills
    const createOverrideRes = await app.inject({
      method: "POST",
      url: "/data/billing/invoice",
      headers: authAdmin(companyAId),
      payload: {
        title: "INV-003",
        customer_id: customerA1.id,
        note: "Custom user note",
      },
    });
    expect(createOverrideRes.statusCode).toBe(201);
    const invOverride = (createOverrideRes.json() as { data: DataRecord }).data;
    expect(invOverride.note).toBe("Custom user note");
    expect(invOverride.rate).toBe("150.00");

    // Change customer_id to customerA2 -> note (if_empty) preserved, rate (always) updated
    const switchRes = await app.inject({
      method: "PATCH",
      url: `/data/billing/invoice/${invOverride.id}`,
      headers: authAdmin(companyAId),
      payload: { customer_id: customerA2.id },
    });
    expect(switchRes.statusCode).toBe(200);
    const switched = (switchRes.json() as { data: DataRecord }).data;
    expect(switched.note).toBe("Custom user note");
    expect(switched.rate).toBe("225.50");
  });

  it("D314: POST /data/:app/:model/resolve-related returns live patch for related and autoFill fields", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/data/billing/invoice/resolve-related",
      headers: authAdmin(companyAId),
      payload: {
        changedField: "customer_id",
        values: { customer_id: customerA1.id, note: "" },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as ResolveRelatedResponse;
    expect(body.patch.customer_email).toBe("ap@acme.example");
    expect(body.patch.note).toBe("Net 30 terms");
    expect(body.patch.rate).toBe("150.00");

    // Existing non-empty note is preserved by if_empty; rate (always) updates
    const resPreserve = await app.inject({
      method: "POST",
      url: "/data/billing/invoice/resolve-related",
      headers: authAdmin(companyAId),
      payload: {
        changedField: "customer_id",
        values: { customer_id: customerA2.id, note: "Keep me" },
      },
    });
    expect(resPreserve.statusCode).toBe(200);
    const bodyPreserve = resPreserve.json() as ResolveRelatedResponse;
    expect(bodyPreserve.patch.customer_email).toBe("finance@beta.example");
    expect(bodyPreserve.patch.note).toBeUndefined();
    expect(bodyPreserve.patch.rate).toBe("225.50");

    // Clearing customer_id clears related mirror to null without clearing autoFill
    const resClear = await app.inject({
      method: "POST",
      url: "/data/billing/invoice/resolve-related",
      headers: authAdmin(companyAId),
      payload: {
        changedField: "customer_id",
        values: { customer_id: null, note: "Keep me", customer_email: "finance@beta.example" },
      },
    });
    expect(resClear.statusCode).toBe(200);
    const bodyClear = resClear.json() as ResolveRelatedResponse;
    expect(bodyClear.patch.customer_email).toBeNull();
    expect(bodyClear.patch.note).toBeUndefined();
    expect(bodyClear.patch.rate).toBeUndefined();
  });

  it("D315: cross-company target ID and missing target read permission do not leak target values", async () => {
    // Cross-company resolve-related must NOT leak Company B customer data
    const crossCompanyRes = await app.inject({
      method: "POST",
      url: "/data/billing/invoice/resolve-related",
      headers: authAdmin(companyAId),
      payload: {
        changedField: "customer_id",
        values: { customer_id: customerB1.id },
      },
    });
    expect(crossCompanyRes.statusCode).toBe(200);
    const crossBody = crossCompanyRes.json() as ResolveRelatedResponse;
    expect(crossBody.patch).toEqual({});

    // User lacking read permission on customer must NOT receive customer field values
    const noPermRes = await app.inject({
      method: "POST",
      url: "/data/billing/invoice/resolve-related",
      headers: authReader(companyAId),
      payload: {
        changedField: "customer_id",
        values: { customer_id: customerA1.id },
      },
    });
    expect(noPermRes.statusCode).toBe(200);
    const noPermBody = noPermRes.json() as ResolveRelatedResponse;
    expect(noPermBody.patch).toEqual({});
  });

  it("D316: validation rejects both related+autoFill on same field, non-M2O viaField, and missing viaField", async () => {
    // Both related and autoFill on the same field
    const bothRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "bad_both",
        label: "Bad Both",
        scope: "company",
        fields: [
          {
            apiName: "customer_id",
            label: "Customer",
            type: "many_to_one",
            config: { targetModelId: customerModelId, onDelete: "set_null" },
          },
          {
            apiName: "email",
            label: "Email",
            type: "text",
            config: {
              related: { viaField: "customer_id", targetField: "email" },
              autoFill: { viaField: "customer_id", targetField: "email", overwrite: "if_empty" },
            },
          },
        ],
      },
    });
    expect(bothRes.statusCode).toBe(400);

    // Missing viaField
    const missingViaRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "bad_missing",
        label: "Bad Missing",
        scope: "company",
        fields: [
          {
            apiName: "email",
            label: "Email",
            type: "text",
            config: {
              related: { viaField: "nonexistent_id", targetField: "email" },
            },
          },
        ],
      },
    });
    expect(missingViaRes.statusCode).toBe(400);

    // Non-M2O viaField
    const nonM2oRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "bad_non_m2o",
        label: "Bad Non M2O",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text" },
          {
            apiName: "email",
            label: "Email",
            type: "text",
            config: {
              autoFill: { viaField: "title", targetField: "email", overwrite: "if_empty" },
            },
          },
        ],
      },
    });
    expect(nonM2oRes.statusCode).toBe(400);
  });

  it("D317: .smapp export/import round-trip preserves related and autoFill in field config", async () => {
    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: authAdmin(),
      payload: {},
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (exportRes.json() as { package: SmappPackage }).package;

    const invModel = pkg.models.find((m) => m.apiName === "invoice");
    expect(invModel).toBeDefined();

    const emailField = invModel?.fields.find((f) => f.apiName === "customer_email");
    expect(emailField?.config).toMatchObject({
      related: { viaField: "customer_id", targetField: "email" },
    });

    const noteField = invModel?.fields.find((f) => f.apiName === "note");
    expect(noteField?.config).toMatchObject({
      autoFill: { viaField: "customer_id", targetField: "default_note", overwrite: "if_empty" },
    });

    const rateField = invModel?.fields.find((f) => f.apiName === "rate");
    expect(rateField?.config).toMatchObject({
      autoFill: { viaField: "customer_id", targetField: "unit_rate", overwrite: "always" },
    });

    // Plan re-import into a cloned package targeting a new app apiName to verify schema acceptance
    const cloned: SmappPackage = {
      ...pkg,
      app: { ...pkg.app, apiName: "billing_copy", label: "Billing Copy" },
    };
    const planRes = await app.inject({
      method: "POST",
      url: "/meta/packages/plan",
      headers: authAdmin(),
      payload: { package: cloned },
    });
    expect(planRes.statusCode).toBe(200);
  });
});
