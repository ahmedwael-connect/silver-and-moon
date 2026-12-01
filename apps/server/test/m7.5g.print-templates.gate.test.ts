import {
  buildPrintDocumentHtml,
  escapeHtml,
  PRINT_DOCUMENT_CSP,
  renderPrintTemplate,
  stripDangerousHtml,
  type CatalogResponse,
  type DataRecord,
  type PrintTemplateDto,
  type PrintTemplateListResponse,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { PrintTemplateError } from "../src/print/errors.js";
import type { PdfRenderer, PdfRenderOptions } from "../src/print/pdf.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m75g-admin-01";
const VIEWER_TOKEN = "test-only-dev-api-token-m75g-viewer-02";
const NO_READ_TOKEN = "test-only-dev-api-token-m75g-noread-03";
const OTHER_CO_TOKEN = "test-only-dev-api-token-m75g-otherco-04";

const VIEWER_USER_ID = "75a00001-1111-4111-8111-111111111111";
const NO_READ_USER_ID = "75a00002-2222-4222-8222-222222222222";
const OTHER_CO_USER_ID = "75a00003-3333-4333-8333-333333333333";

class MockPdfRenderer implements PdfRenderer {
  public lastOptions: PdfRenderOptions | null = null;
  public shouldFail = false;

  async renderPdf(options: PdfRenderOptions): Promise<Buffer> {
    this.lastOptions = options;
    if (this.shouldFail) {
      throw new PrintTemplateError("PDF_RENDER_FAILED", "Simulated Chromium crash", 500);
    }
    return Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");
  }

  async close(): Promise<void> {
    // no-op
  }
}

describe("M7.5g Print Templates & PDF Generation (D75-D82)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let mockPdfRenderer: MockPdfRenderer;

  let appId = "";
  let modelId = "";
  let companyAId = "";
  let companyBId = "";
  let recordAId = "";

  const appApiName = "m75g_billing";
  const modelApiName = "invoice";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    mockPdfRenderer = new MockPdfRenderer();

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      devUsers: [
        { token: VIEWER_TOKEN, id: VIEWER_USER_ID, roles: ["viewer"] },
        { token: NO_READ_TOKEN, id: NO_READ_USER_ID, roles: ["no_read_role"] },
        { token: OTHER_CO_TOKEN, id: OTHER_CO_USER_ID, roles: ["viewer"] },
      ],
      pdfRenderer: mockPdfRenderer,
    });

    const coA = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "co_a_print", name: "Cairo Trading LLC" },
    });
    expect(coA.statusCode).toBe(201);
    companyAId = (coA.json() as { data: { id: string } }).data.id;

    const coB = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "co_b_print", name: "Alexandria Logistics" },
    });
    expect(coB.statusCode).toBe(201);
    companyBId = (coB.json() as { data: { id: string } }).data.id;

    await db
      .insertInto("_sys_users")
      .values([
        {
          id: VIEWER_USER_ID,
          email: "viewer-m75g@example.com",
          password_hash: "not-used",
          display_name: "Viewer M75g",
          is_active: true,
        },
        {
          id: NO_READ_USER_ID,
          email: "noread-m75g@example.com",
          password_hash: "not-used",
          display_name: "NoRead M75g",
          is_active: true,
        },
        {
          id: OTHER_CO_USER_ID,
          email: "otherco-m75g@example.com",
          password_hash: "not-used",
          display_name: "OtherCo M75g",
          is_active: true,
        },
      ])
      .execute();

    await db
      .insertInto("_sys_user_companies")
      .values([
        { user_id: VIEWER_USER_ID, company_id: companyAId, is_default: true },
        { user_id: NO_READ_USER_ID, company_id: companyAId, is_default: true },
        { user_id: OTHER_CO_USER_ID, company_id: companyBId, is_default: true },
      ])
      .execute();

    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApiName, label: "Billing" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const modelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: modelApiName,
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "title", label: "Title", type: "text", required: true },
          {
            apiName: "amount",
            label: "Amount",
            type: "decimal",
            required: true,
            config: { precision: 12, scale: 2 },
          },
        ],
      },
    });
    expect(modelRes.statusCode).toBe(201);
    modelId = (modelRes.json() as { id: string }).id;

    await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        role: "viewer",
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });

    const recRes = await app.inject({
      method: "POST",
      url: `/data/${appApiName}/${modelApiName}`,
      headers: {
        authorization: `Bearer ${ADMIN_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: { title: "فاتورة #1001 <script>alert(1)</script>", amount: "2500.50" },
    });
    expect(recRes.statusCode).toBe(201);
    recordAId = (recRes.json() as { data: DataRecord }).data.id;
    expect(recordAId).toBeTruthy();
  });

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  it("D75: admin CRUD /meta/print-templates* (create, list, get, update with revision, duplicate 409, delete)", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "standard_invoice",
        label: "Standard Invoice",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody: "<h1>{{record.title}}</h1><p>{{company.name}}</p>",
        css: "h1 { color: #111; }",
        enabled: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as PrintTemplateDto;
    expect(created.name).toBe("standard_invoice");
    expect(created.revision).toBe(1);

    const dupRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "standard_invoice",
        label: "Duplicate",
        htmlBody: "<p>dup</p>",
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect((dupRes.json() as { error: { code: string } }).error.code).toBe(
      "PRINT_TEMPLATE_NAME_TAKEN",
    );

    const listRes = await app.inject({
      method: "GET",
      url: `/meta/print-templates?modelId=${modelId}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json() as PrintTemplateListResponse;
    expect(listBody.data.length).toBe(1);
    expect(listBody.data[0]?.id).toBe(created.id);

    const getRes = await app.inject({
      method: "GET",
      url: `/meta/print-templates/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect((getRes.json() as PrintTemplateDto).label).toBe("Standard Invoice");

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/print-templates/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        label: "Standard Invoice v2",
        revision: 1,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as PrintTemplateDto).revision).toBe(2);

    const stalePatch = await app.inject({
      method: "PATCH",
      url: `/meta/print-templates/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        label: "Stale",
        revision: 1,
      },
    });
    expect(stalePatch.statusCode).toBe(409);

    const delRes = await app.inject({
      method: "DELETE",
      url: `/meta/print-templates/${created.id}`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ deleted: true, id: created.id });
  });

  it("D76: pure Mustache renderer & HTML builder (escaping, #if/#each, depth/size caps, CSP & stripDangerousHtml)", () => {
    expect(escapeHtml(`<a href="x">&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;",
    );

    const rendered = renderPrintTemplate(
      "{{#if show}}<ul>{{#each items}}<li>{{@index}}: {{name}} ({{this}})</li>{{/each}}</ul>{{else}}none{{/if}}",
      {
        show: true,
        items: [{ name: "<b>Item</b>" }, { name: "Second" }],
      },
    );
    expect(rendered).toContain("<li>0: &lt;b&gt;Item&lt;/b&gt; ()</li>");
    expect(rendered).toContain("<li>1: Second ()</li>");

    const scalarEach = renderPrintTemplate("{{#each tags}}[{{@index}}:{{this}}]{{/each}}", {
      tags: ["a", "<b&c>"],
    });
    expect(scalarEach).toBe("[0:a][1:&lt;b&amp;c&gt;]");

    // Depth > 10 rejected
    const deep = "{{#if a}}".repeat(11) + "ok" + "{{/if}}".repeat(11);
    expect(() => renderPrintTemplate(deep, { a: true })).toThrow(/nesting depth/i);

    // Output > 512 KiB rejected
    const bigTemplate = "{{text}}";
    expect(() => renderPrintTemplate(bigTemplate, { text: "x".repeat(520 * 1024) })).toThrow(
      /maximum size/i,
    );

    // stripDangerousHtml removes <script>, inline on*=, and javascript:
    const stripped = stripDangerousHtml(
      `<div onclick="alert(1)" onload=evil()><script>alert(2)</script><a href="javascript:alert(3)">x</a></div>`,
    );
    expect(stripped).not.toContain("<script");
    expect(stripped).not.toContain("onclick");
    expect(stripped).not.toContain("onload");
    expect(stripped).not.toContain("javascript:");

    const doc = buildPrintDocumentHtml({
      title: "فاتورة",
      htmlBody: "<h1>{{record.title}}</h1>",
      css: "@media print { h1 { color: navy; } }",
      paperSize: "Letter",
      orientation: "landscape",
      direction: "auto",
      lang: "ar",
      context: { record: { title: "اختبار" } },
    });
    expect(doc).toContain(`dir="rtl"`);
    expect(doc).toContain(`lang="ar"`);
    expect(doc).toContain(PRINT_DOCUMENT_CSP);
    expect(doc).toContain("@page { size: Letter landscape;");
    expect(doc).toContain("IBM Plex Sans Arabic");
  });

  it("D77: runtime ?format=html&lang=en|ar returns dir=ltr vs dir=rtl, strict CSP, and escaped record/company values", async () => {
    const tplRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "rtl_invoice",
        label: "RTL Invoice",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody:
          "<div class='inv'><h1>{{company.name}}</h1><p>{{record.title}}</p><span>{{record.amount}}</span></div>",
        css: ".inv { border: 1px solid #ccc; }",
        enabled: true,
      },
    });
    expect(tplRes.statusCode).toBe(201);

    const enHtml = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=html&lang=en`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(enHtml.statusCode).toBe(200);
    expect(enHtml.headers["content-security-policy"]).toBe(PRINT_DOCUMENT_CSP);
    expect(enHtml.headers["x-content-type-options"]).toBe("nosniff");
    expect(enHtml.body).toContain('<html lang="en" dir="ltr">');
    expect(enHtml.body).toContain("Cairo Trading LLC");
    expect(enHtml.body).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(enHtml.body).toContain("2500.50");

    const arHtml = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=html&lang=ar`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(arHtml.statusCode).toBe(200);
    expect(arHtml.body).toContain('<html lang="ar" dir="rtl">');
  });

  it("D78: runtime ?format=pdf invokes PdfRenderer with paperSize/orientation and sets security headers", async () => {
    const pdfRes = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=pdf&lang=ar`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    expect(pdfRes.headers["content-disposition"]).toContain('attachment; filename="');
    expect(pdfRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(pdfRes.headers["cache-control"]).toBe("private, no-store");
    expect(pdfRes.body.startsWith("%PDF-")).toBe(true);
    expect(mockPdfRenderer.lastOptions?.paperSize).toBe("A4");
    expect(mockPdfRenderer.lastOptions?.orientation).toBe("portrait");
    expect(mockPdfRenderer.lastOptions?.html).toContain('dir="rtl"');
  });

  it("D79: non-admin blocked on /meta/print-templates*, missing read -> 403, cross-company -> 404", async () => {
    const nonAdmin = await app.inject({
      method: "GET",
      url: `/meta/print-templates?modelId=${modelId}`,
      headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
    });
    expect(nonAdmin.statusCode).toBe(403);

    const noRead = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=html`,
      headers: {
        authorization: `Bearer ${NO_READ_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(noRead.statusCode).toBe(403);

    const crossCompany = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=html`,
      headers: {
        authorization: `Bearer ${OTHER_CO_TOKEN}`,
        "x-company-id": companyBId,
      },
    });
    expect(crossCompany.statusCode).toBe(404);
  });

  it("D80: disabled template returns 404 PRINT_TEMPLATE_NOT_FOUND and renderer failure returns 500 PDF_RENDER_FAILED", async () => {
    const disRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId,
        name: "disabled_tpl",
        label: "Disabled",
        htmlBody: "<p>hidden</p>",
        enabled: false,
      },
    });
    expect(disRes.statusCode).toBe(201);

    const disabledFetch = await app.inject({
      method: "GET",
      url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/disabled_tpl?format=html`,
      headers: {
        authorization: `Bearer ${VIEWER_TOKEN}`,
        "x-company-id": companyAId,
      },
    });
    expect(disabledFetch.statusCode).toBe(404);
    expect((disabledFetch.json() as { error: { code: string } }).error.code).toBe(
      "PRINT_TEMPLATE_NOT_FOUND",
    );

    mockPdfRenderer.shouldFail = true;
    try {
      const failRes = await app.inject({
        method: "GET",
        url: `/data/${appApiName}/${modelApiName}/${recordAId}/print/rtl_invoice?format=pdf`,
        headers: {
          authorization: `Bearer ${VIEWER_TOKEN}`,
          "x-company-id": companyAId,
        },
      });
      expect(failRes.statusCode).toBe(500);
      expect((failRes.json() as { error: { code: string } }).error.code).toBe("PDF_RENDER_FAILED");
    } finally {
      mockPdfRenderer.shouldFail = false;
    }
  });

  it("D81: GET /catalog exposes enabled printTemplates ({ name, label }) and omits disabled templates", async () => {
    const catRes = await app.inject({
      method: "GET",
      url: "/catalog",
      headers: { authorization: `Bearer ${VIEWER_TOKEN}` },
    });
    expect(catRes.statusCode).toBe(200);
    const catalog = catRes.json() as CatalogResponse;
    const billingApp = catalog.apps.find((a) => a.apiName === appApiName);
    const invModel = billingApp?.models.find((m) => m.apiName === modelApiName);
    expect(invModel?.printTemplates).toEqual([{ name: "rtl_invoice", label: "RTL Invoice" }]);
  });

  it("D82: migration 018 schema & FK cascade when model is deleted", async () => {
    const tempModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "temp_print_model",
        label: "Temp Print Model",
        scope: "shared",
        fields: [{ apiName: "name", label: "Name", type: "text", required: true }],
      },
    });
    expect(tempModelRes.statusCode).toBe(201);
    const tempModelId = (tempModelRes.json() as { id: string }).id;

    const tplRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId: tempModelId,
        name: "temp_tpl",
        label: "Temp Template",
        htmlBody: "<p>{{record.name}}</p>",
      },
    });
    expect(tplRes.statusCode).toBe(201);
    const tplId = (tplRes.json() as PrintTemplateDto).id;

    await db.deleteFrom("_sys_change_log").where("model_id", "=", tempModelId).execute();
    await db.deleteFrom("_sys_fields").where("model_id", "=", tempModelId).execute();
    await db.deleteFrom("_sys_permissions").where("model_id", "=", tempModelId).execute();
    await db.deleteFrom("_sys_models").where("id", "=", tempModelId).execute();

    const remaining = await db
      .selectFrom("_sys_print_templates")
      .select("id")
      .where("id", "=", tplId)
      .executeTakeFirst();
    expect(remaining).toBeUndefined();
  });
});
