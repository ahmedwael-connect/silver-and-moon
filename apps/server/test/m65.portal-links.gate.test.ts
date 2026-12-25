import { createHash } from "node:crypto";
import {
  PRINT_DOCUMENT_CSP,
  type CompanyDto,
  type CreatePortalLinkResponse,
  type DataRecord,
  type PortalLinkDto,
  type PublicPortalDocumentResponse,
  type SubmitPortalDecisionResponse,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import type { PdfRenderer } from "../src/print/pdf.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m65-admin-01";
const NO_READ_TOKEN = "test-only-dev-api-token-m65-noread-02";
const NO_READ_ID = "65a00001-1111-4111-8111-111111111111";
const READ_ONLY_TOKEN = "test-only-dev-api-token-m65-readonly-03";
const READ_ONLY_ID = "65a00002-2222-4222-8222-222222222222";

const FAKE_PDF_BYTES = Buffer.from("%PDF-1.4\n%fake-m65-portal-pdf\n%%EOF\n", "utf8");

function createFakePdfRenderer(): PdfRenderer {
  return {
    async renderPdf(): Promise<Buffer> {
      return FAKE_PDF_BYTES;
    },
    async close(): Promise<void> {
      // no-op
    },
  };
}

describe("M65 External Customer/Supplier Portal Links (D331–D338)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let quoteModelId = "";
  let quoteRecordAId = "";
  let quoteRecordBId = "";
  const quoteTemplateName = "customer_quote";
  let portalLinkId = "";
  let portalRawToken = "";

  const authAdmin = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authNoRead = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${NO_READ_TOKEN}`,
    ...(companyId ? { "X-Company-Id": companyId } : {}),
  });

  const authReadOnly = (companyId?: string): Record<string, string> => ({
    Authorization: `Bearer ${READ_ONLY_TOKEN}`,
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
      pdfRenderer: createFakePdfRenderer(),
      devUsers: [
        {
          id: NO_READ_ID,
          roles: ["m65_no_read"],
          token: NO_READ_TOKEN,
        },
        {
          id: READ_ONLY_ID,
          roles: ["m65_read_only"],
          token: READ_ONLY_TOKEN,
        },
      ],
    });
    await app.ready();

    // Companies
    const companiesRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: authAdmin(),
    });
    expect(companiesRes.statusCode).toBe(200);
    const existingCompanies = (companiesRes.json() as { data: CompanyDto[] }).data;
    if (existingCompanies.length > 0 && existingCompanies[0]) {
      companyAId = existingCompanies[0].id;
    } else {
      const ca = await app.inject({
        method: "POST",
        url: "/admin/companies",
        headers: authAdmin(),
        payload: { name: "Moon Corp A", code: "CA65" },
      });
      expect(ca.statusCode).toBe(201);
      companyAId = (ca.json() as { data: CompanyDto }).data.id;
    }
    const cb = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: authAdmin(),
      payload: { name: "Silver Corp B", code: "CB65" },
    });
    expect(cb.statusCode).toBe(201);
    companyBId = (cb.json() as { data: CompanyDto }).data.id;

    // App
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: authAdmin(),
      payload: { apiName: "sales", label: "Sales" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    // Model (company-scoped) with fields inline
    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: authAdmin(),
      payload: {
        apiName: "quote",
        label: "Quote",
        scope: "company",
        fields: [
          { apiName: "ref", label: "Reference", type: "text", required: true },
          { apiName: "customer_name", label: "Customer Name", type: "text", required: true },
          { apiName: "internal_secret", label: "Internal Secret", type: "text", required: false },
          {
            apiName: "state",
            label: "State",
            type: "select",
            required: false,
            config: {
              options: [
                { value: "sent", label: "Sent" },
                { value: "approved", label: "Approved" },
                { value: "rejected", label: "Rejected" },
              ],
            },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    const quoteModel = modelRes.json() as {
      id: string;
      fields: Array<{ id: string; apiName: string }>;
    };
    quoteModelId = quoteModel.id;
    const stateFieldId = quoteModel.fields.find((f) => f.apiName === "state")?.id;
    expect(stateFieldId).toBeTruthy();

    // Explicitly deny read to m65_no_read and grant read-only to m65_read_only
    for (const perm of [
      {
        modelId: quoteModelId,
        role: "m65_no_read",
        canRead: false,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      {
        modelId: quoteModelId,
        role: "m65_read_only",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    ]) {
      const permRes = await app.inject({
        method: "PUT",
        url: "/meta/permissions",
        headers: authAdmin(),
        payload: perm,
      });
      expect(permRes.statusCode).toBe(200);
    }

    // Workflow with approve/reject transitions
    const wfRes = await app.inject({
      method: "POST",
      url: `/meta/models/${quoteModelId}/workflows`,
      headers: authAdmin(),
      payload: {
        fieldId: stateFieldId,
        label: "Quote Flow",
        isPrimary: true,
        initialState: "sent",
        lockedStates: [],
        enabled: true,
        transitions: [
          {
            name: "approve",
            label: "Approve",
            fromStates: ["sent"],
            toState: "approved",
          },
          {
            name: "reject",
            label: "Reject",
            fromStates: ["sent"],
            toState: "rejected",
          },
        ],
      },
    });
    expect(wfRes.statusCode).toBe(201);

    // Print Template (intentionally omits `internal_secret`)
    const tplRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: authAdmin(),
      payload: {
        modelId: quoteModelId,
        name: quoteTemplateName,
        label: "Customer Quotation",
        paperSize: "A4",
        orientation: "portrait",
        direction: "ltr",
        htmlBody:
          '<div class="quote"><h1>{{record.ref}}</h1><p>{{record.customer_name}}</p><p>{{company.name}}</p></div>',
        css: ".quote { padding: 16px; }",
        enabled: true,
      },
    });
    expect(tplRes.statusCode).toBe(201);

    // Records in Company A and Company B
    const recARes = await app.inject({
      method: "POST",
      url: "/data/sales/quote",
      headers: authAdmin(companyAId),
      payload: {
        ref: "QT-2026-001",
        customer_name: "Acme Trading",
        internal_secret: "TOP_SECRET_MARGIN_42",
        state: "sent",
      },
    });
    expect(recARes.statusCode).toBe(201);
    quoteRecordAId = (recARes.json() as { data: DataRecord }).data.id;

    const recBRes = await app.inject({
      method: "POST",
      url: "/data/sales/quote",
      headers: authAdmin(companyBId),
      payload: {
        ref: "QT-2026-999",
        customer_name: "Beta Corp",
        internal_secret: "OTHER_COMPANY_SECRET",
        state: "sent",
      },
    });
    expect(recBRes.statusCode).toBe(201);
    quoteRecordBId = (recBRes.json() as { data: DataRecord }).data.id;
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D331: creates portal link with one-time token, stores only SHA-256 hash, never leaks token/hash on list", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authAdmin(companyAId),
      payload: {
        printTemplateName: quoteTemplateName,
        lang: "en",
        expiresInDays: 7,
        allowAction: true,
        approveTransition: "approve",
        rejectTransition: "reject",
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as CreatePortalLinkResponse;
    expect(created.token.length).toBeGreaterThanOrEqual(40);
    expect(created.portalPath).toBe(`/portal/${created.token}`);
    expect(created.link.tokenPrefix).toBe(created.token.slice(0, 8));
    expect(created.link.viewCount).toBe(0);
    expect(created.link.allowAction).toBe(true);
    expect("tokenHash" in created.link).toBe(false);
    expect("token_hash" in created.link).toBe(false);
    expect("token" in created.link).toBe(false);

    portalLinkId = created.link.id;
    portalRawToken = created.token;

    // DB stores only SHA-256 hash
    const dbRow = await db
      .selectFrom("_sys_portal_links")
      .selectAll()
      .where("id", "=", portalLinkId)
      .executeTakeFirstOrThrow();
    const expectedHash = createHash("sha256").update(portalRawToken, "utf8").digest("hex");
    expect(dbRow.token_hash).toBe(expectedHash);
    expect(dbRow.token_hash).not.toBe(portalRawToken);

    // GET listing never leaks raw token or hash
    const listRes = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authAdmin(companyAId),
    });
    expect(listRes.statusCode).toBe(200);
    const rawListJson = listRes.body;
    expect(rawListJson).not.toContain(portalRawToken);
    expect(rawListJson).not.toContain(expectedHash);
    const listBody = listRes.json() as { data: PortalLinkDto[] };
    expect(listBody.data.length).toBe(1);
    expect(listBody.data[0]?.id).toBe(portalLinkId);
  });

  it("D332: public GET /public/portal/:token renders Print Template HTML without auth, increments view_count, and hides raw DB fields", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/public/portal/${portalRawToken}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["content-security-policy"]).toBe(PRINT_DOCUMENT_CSP);

    const body = res.json() as PublicPortalDocumentResponse;
    expect(body.documentTitle).toBe("Customer Quotation");
    expect(body.html).toContain("QT-2026-001");
    expect(body.html).toContain("Acme Trading");
    expect(body.html).not.toContain("TOP_SECRET_MARGIN_42");
    expect(JSON.stringify(body)).not.toContain("TOP_SECRET_MARGIN_42");
    expect(body.allowAction).toBe(true);
    expect(body.decision).toBeNull();

    const dbRow = await db
      .selectFrom("_sys_portal_links")
      .select(["view_count", "last_viewed_at"])
      .where("id", "=", portalLinkId)
      .executeTakeFirstOrThrow();
    expect(dbRow.view_count).toBe(1);
    expect(dbRow.last_viewed_at).not.toBeNull();
  });

  it("D333: public GET /public/portal/:token/pdf returns application/pdf with safe headers", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/public/portal/${portalRawToken}/pdf`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["cache-control"]).toBe("private, no-store");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(String(res.headers["content-disposition"])).toContain('attachment; filename="');
    expect(res.rawPayload.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  });

  it("D334: public POST /public/portal/:token/decision records approval + signer, logs Chatter note, applies transition, and blocks duplicate decision", async () => {
    const decideRes = await app.inject({
      method: "POST",
      url: `/public/portal/${portalRawToken}/decision`,
      payload: {
        decision: "approved",
        signerName: "Jane Customer",
        comment: "Looks great, approved!",
      },
    });
    expect(decideRes.statusCode).toBe(200);
    expect(decideRes.headers["cache-control"]).toBe("private, no-store");
    expect(decideRes.headers["x-content-type-options"]).toBe("nosniff");
    const decided = decideRes.json() as SubmitPortalDecisionResponse;
    expect(decided.decision).toBe("approved");
    expect(decided.signerName).toBe("Jane Customer");
    expect(decided.transitionApplied).toBe(true);

    // Verify record workflow state transitioned
    const recRes = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quoteRecordAId}`,
      headers: authAdmin(companyAId),
    });
    expect(recRes.statusCode).toBe(200);
    expect((recRes.json() as { data: DataRecord }).data.state).toBe("approved");

    // Verify Chatter note recorded
    const notes = await db
      .selectFrom("_sys_chatter_messages")
      .select(["body", "message_kind"])
      .where("model_id", "=", quoteModelId)
      .where("record_id", "=", quoteRecordAId)
      .execute();
    expect(notes.some((n) => n.body.includes("Jane Customer") && n.body.includes("approved"))).toBe(
      true,
    );

    // Duplicate decision rejected with 409 PORTAL_ALREADY_DECIDED
    const dupRes = await app.inject({
      method: "POST",
      url: `/public/portal/${portalRawToken}/decision`,
      payload: {
        decision: "rejected",
        signerName: "Someone Else",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe(
      "PORTAL_ALREADY_DECIDED",
    );
  });

  it("D335: link with allowAction: false rejects decision with 403 PORTAL_ACTION_NOT_ALLOWED", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authAdmin(companyAId),
      payload: {
        printTemplateName: quoteTemplateName,
        allowAction: false,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { token } = createRes.json() as CreatePortalLinkResponse;

    const decideRes = await app.inject({
      method: "POST",
      url: `/public/portal/${token}/decision`,
      payload: {
        decision: "approved",
        signerName: "Read Only Viewer",
      },
    });
    expect(decideRes.statusCode).toBe(403);
    expect((decideRes.json() as { error: { code: string } }).error.code).toBe(
      "PORTAL_ACTION_NOT_ALLOWED",
    );
  });

  it("D336: revoking a link and expired links return 410 on public view/PDF/decision", async () => {
    // Create & revoke link
    const createRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authAdmin(companyAId),
      payload: {
        printTemplateName: quoteTemplateName,
        allowAction: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const { link: revLink, token: revToken } = createRes.json() as CreatePortalLinkResponse;

    const revokeRes = await app.inject({
      method: "DELETE",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links/${revLink.id}`,
      headers: authAdmin(companyAId),
    });
    expect(revokeRes.statusCode).toBe(200);
    expect((revokeRes.json() as PortalLinkDto).revokedAt).not.toBeNull();

    for (const req of [
      { method: "GET" as const, url: `/public/portal/${revToken}` },
      { method: "GET" as const, url: `/public/portal/${revToken}/pdf` },
      {
        method: "POST" as const,
        url: `/public/portal/${revToken}/decision`,
        payload: { decision: "approved", signerName: "Late Signer" },
      },
    ]) {
      const r = await app.inject(req);
      expect(r.statusCode).toBe(410);
      expect((r.json() as { error: { code: string } }).error.code).toBe("PORTAL_LINK_REVOKED");
    }

    // Create & expire link
    const expCreate = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authAdmin(companyAId),
      payload: {
        printTemplateName: quoteTemplateName,
        allowAction: true,
      },
    });
    expect(expCreate.statusCode).toBe(201);
    const { link: expLink, token: expToken } = expCreate.json() as CreatePortalLinkResponse;

    await db
      .updateTable("_sys_portal_links")
      .set({ expires_at: new Date(Date.now() - 60_000) })
      .where("id", "=", expLink.id)
      .execute();

    for (const req of [
      { method: "GET" as const, url: `/public/portal/${expToken}` },
      { method: "GET" as const, url: `/public/portal/${expToken}/pdf` },
      {
        method: "POST" as const,
        url: `/public/portal/${expToken}/decision`,
        payload: { decision: "approved", signerName: "Expired Signer" },
      },
    ]) {
      const r = await app.inject(req);
      expect(r.statusCode).toBe(410);
      expect((r.json() as { error: { code: string } }).error.code).toBe("PORTAL_LINK_EXPIRED");
    }
  });

  it("D337: enforces cross-company isolation (404) and RBAC (403 without model read)", async () => {
    // Company A admin accessing Company B's record -> 404
    const crossList = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quoteRecordBId}/portal-links`,
      headers: authAdmin(companyAId),
    });
    expect(crossList.statusCode).toBe(404);

    const crossCreate = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordBId}/portal-links`,
      headers: authAdmin(companyAId),
      payload: { printTemplateName: quoteTemplateName },
    });
    expect(crossCreate.statusCode).toBe(404);

    // User without read permission -> 403
    const rbacList = await app.inject({
      method: "GET",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authNoRead(companyAId),
    });
    expect(rbacList.statusCode).toBe(403);

    const rbacCreate = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authNoRead(companyAId),
      payload: { printTemplateName: quoteTemplateName },
    });
    expect(rbacCreate.statusCode).toBe(403);

    // Read-only user cannot create allowAction: true portal link -> 403
    const readOnlyActionCreate = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links`,
      headers: authReadOnly(companyAId),
      payload: {
        printTemplateName: quoteTemplateName,
        allowAction: true,
        approveTransition: "approve",
      },
    });
    expect(readOnlyActionCreate.statusCode).toBe(403);

    // Read-only user cannot revoke another user's portal link -> 403
    const readOnlyRevoke = await app.inject({
      method: "DELETE",
      url: `/data/sales/quote/${quoteRecordAId}/portal-links/${portalLinkId}`,
      headers: authReadOnly(companyAId),
    });
    expect(readOnlyRevoke.statusCode).toBe(403);
  });

  it("D338: LunarScript portal.createLink(...) creates a working link and is blocked in dry-run", async () => {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: quoteModelId,
        name: "create_quote_portal_link",
        label: "Create Quote Portal Link",
        trigger: "action",
        sourceTs: `
          const res = portal.createLink({
            app: "sales",
            model: "quote",
            recordId: String(ctx.record.id),
            printTemplateName: "${quoteTemplateName}",
            expiresInDays: 10,
            allowAction: false,
            lang: "en"
          });
          return res;
        `,
        enabled: true,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = (scriptRes.json() as { id: string }).id;

    // Dry-run must block portal.createLink()
    const dryRunRes = await app.inject({
      method: "POST",
      url: `/meta/scripts/${scriptId}/test`,
      headers: authAdmin(companyAId),
      payload: {
        record: { id: quoteRecordAId },
        companyId: companyAId,
      },
    });
    expect(dryRunRes.statusCode).toBe(200);
    const dryRunBody = dryRunRes.json() as {
      status: string;
      errorCode?: string | null;
      errorMessage?: string | null;
    };
    expect(dryRunBody.status).toBe("error");
    expect(String(dryRunBody.errorMessage ?? "")).toContain("DRY_RUN_BLOCKED");

    // Attach action to execute the script live
    const actionCreateRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: authAdmin(),
      payload: {
        appId,
        modelId: quoteModelId,
        scriptId,
        name: "create_portal_link_action",
        label: "Create Portal Link",
        placement: "form",
        variant: "default",
        requiredPermission: "read",
        allowedRoles: [],
        position: 10,
        enabled: true,
      },
    });
    expect(actionCreateRes.statusCode).toBe(201);

    // Live run creates a working portal link
    const runRes = await app.inject({
      method: "POST",
      url: `/data/sales/quote/${quoteRecordAId}/actions/create_portal_link_action`,
      headers: authAdmin(companyAId),
      payload: {},
    });
    expect(runRes.statusCode, runRes.body).toBe(200);
    const runBody = runRes.json() as {
      result: CreatePortalLinkResponse | null;
    };
    expect(runBody.result?.token).toBeTruthy();

    const publicRes = await app.inject({
      method: "GET",
      url: `/public/portal/${runBody.result?.token}`,
    });
    expect(publicRes.statusCode).toBe(200);
    expect((publicRes.json() as PublicPortalDocumentResponse).html).toContain("QT-2026-001");
  });
});
