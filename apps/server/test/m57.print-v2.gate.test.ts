import {
  buildChromiumHeaderFooterTemplates,
  buildPrintDocumentHtml,
  encodeZatcaTlvBase64,
  generateCode128Svg,
  generateQrSvg,
  PRINT_BATCH_MAX_RECORDS,
  PRINT_DOCUMENT_CSP,
  PRINT_MAX_OUTPUT_BYTES,
  renderPrintTemplate,
  type DataRecord,
  type PrintTemplateDto,
  type SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import type { PdfRenderer, PdfRenderOptions } from "../src/print/pdf.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m57-admin-01";
const LIMITED_TOKEN = "test-only-dev-api-token-m57-limited-02";
const LIMITED_USER_ID = "57a00001-1111-4111-8111-111111111111";

class MockPdfRenderer implements PdfRenderer {
  public lastOptions: PdfRenderOptions | null = null;
  public calls = 0;

  async renderPdf(options: PdfRenderOptions): Promise<Buffer> {
    this.lastOptions = options;
    this.calls += 1;
    return Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");
  }

  async close(): Promise<void> {
    // no-op
  }
}

describe("M57 Print Engine v2 (D272–D279)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let mockPdf: MockPdfRenderer;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let productModelId = "";
  let invoiceModelId = "";
  let lineModelId = "";
  let productId = "";
  let invoice1Id = "";
  let invoice2Id = "";
  let invoiceBId = "";

  const appApi = "m57_billing";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    mockPdf = new MockPdfRenderer();

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      pdfRenderer: mockPdf,
      devUsers: [
        {
          id: LIMITED_USER_ID,
          roles: ["m57_limited_reader"],
          token: LIMITED_TOKEN,
        },
      ],
    });
    await app.ready();

    const mainRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const companies = (mainRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).toBeTruthy();

    const compBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { code: "M57B", name: "M57 Branch B" },
    });
    expect(compBRes.statusCode).toBe(201);
    companyBId = (compBRes.json() as { data: { id: string } }).data.id;
    expect(companyBId).toBeTruthy();

    // Create app + product + invoice + invoice_line with inverse O2M
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApi, label: "M57 Billing" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const prodModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "product",
        label: "Product",
        scope: "company",
        fields: [
          { apiName: "name", label: "Name", type: "text", required: true },
          { apiName: "sku", label: "SKU", type: "text", required: false },
        ],
      },
    });
    expect(prodModelRes.statusCode).toBe(201);
    productModelId = (prodModelRes.json() as { id: string }).id;

    const invModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          { apiName: "number", label: "Number", type: "text", required: true },
          { apiName: "status", label: "Status", type: "text", required: false },
          { apiName: "issued_on", label: "Issued On", type: "date", required: false },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "tax_amount",
            label: "Tax",
            type: "decimal",
            required: false,
            config: { precision: 18, scale: 2 },
          },
        ],
      },
    });
    expect(invModelRes.statusCode).toBe(201);
    invoiceModelId = (invModelRes.json() as { id: string }).id;

    const lineModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        apiName: "invoice_line",
        label: "Invoice Line",
        scope: "company",
        fields: [
          { apiName: "description", label: "Description", type: "text", required: true },
          {
            apiName: "invoice_id",
            label: "Invoice",
            type: "many_to_one",
            required: true,
            config: { targetModelId: invoiceModelId, onDelete: "cascade" },
          },
          {
            apiName: "product_id",
            label: "Product",
            type: "many_to_one",
            required: false,
            config: { targetModelId: productModelId, onDelete: "set_null" },
          },
          {
            apiName: "line_total",
            label: "Line Total",
            type: "decimal",
            required: false,
            config: { precision: 18, scale: 2 },
          },
        ],
      },
    });
    expect(lineModelRes.statusCode).toBe(201);
    lineModelId = (lineModelRes.json() as { id: string }).id;

    // Fetch invoice_id field id from invoice_line so we can add O2M field `lines` on invoice
    const lineDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lineModelId}`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const lineDetail = lineDetailRes.json() as {
      fields: Array<{ id: string; apiName: string }>;
    };
    const invFkFieldId = lineDetail.fields.find((f) => f.apiName === "invoice_id")?.id ?? "";
    expect(invFkFieldId).toBeTruthy();

    // Add O2M field `lines` on invoice via standard plan + apply desiredSpec
    const invDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const invDetail = invDetailRes.json() as {
      apiName: string;
      label: string;
      scope: "company" | "shared";
      revision: number;
      fields: Array<{
        id: string;
        apiName: string;
        label: string;
        type: string;
        required: boolean;
        unique: boolean;
        config: Record<string, unknown>;
      }>;
    };
    const desiredSpec = {
      apiName: invDetail.apiName,
      label: invDetail.label,
      scope: invDetail.scope,
      fields: [
        ...invDetail.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "new_lines",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many",
          required: false,
          unique: false,
          config: {
            targetModelId: lineModelId,
            inverseFieldId: invFkFieldId,
          },
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/plan`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const planHash = (planRes.json() as { planHash: string }).planHash;

    const applyPlanRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/apply`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        planHash,
        desiredSpec,
      },
    });
    expect(applyPlanRes.statusCode).toBe(200);

    // Grant limited role read on invoice ONLY (no read on invoice_line)
    const permRes = await app.inject({
      method: "PUT",
      url: "/meta/permissions",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        role: "m57_limited_reader",
        modelId: invoiceModelId,
        canRead: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
    });
    expect(permRes.statusCode).toBe(200);

    // Seed Product + 2 Invoices in Company A + 1 Invoice in Company B
    const prodRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/product`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: { name: "Cloud License", sku: "SKU-CLD-01" },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = (prodRes.json() as { data: DataRecord }).data.id as string;

    const inv1Res = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        number: "INV-2026-001",
        status: "posted",
        issued_on: "2026-12-25",
        total: "1140.00",
        tax_amount: "140.00",
      },
    });
    expect(inv1Res.statusCode).toBe(201);
    invoice1Id = (inv1Res.json() as { data: DataRecord }).data.id as string;

    await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice_line`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        description: "Annual Subscription",
        invoice_id: invoice1Id,
        product_id: productId,
        line_total: "1000.00",
      },
    });

    const inv2Res = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        number: "INV-2026-002",
        status: "draft",
        issued_on: "2026-12-26",
        total: "500.00",
        tax_amount: "0.00",
      },
    });
    expect(inv2Res.statusCode).toBe(201);
    invoice2Id = (inv2Res.json() as { data: DataRecord }).data.id as string;

    const invBRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyBId },
      payload: {
        number: "INV-B-999",
        status: "posted",
        issued_on: "2026-12-25",
        total: "999.00",
        tax_amount: "0.00",
      },
    });
    expect(invBRes.statusCode).toBe(201);
    invoiceBId = (invBRes.json() as { data: DataRecord }).data.id as string;
  });

  afterAll(async () => {
    await app.close();
    await testDb.stop();
  });

  it("D272: migration 039 adds header_html/footer_html/show_page_numbers and .smapp round-trip preserves them", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId: invoiceModelId,
        name: "invoice_v2",
        label: "Invoice v2",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody:
          '<div><h1>{{record.number}}</h1>{{#each record.lines}}<p>{{rowIndex}}: {{product_id.name}} - {{money line_total "EGP"}}</p>{{/each}}</div>',
        css: ".inv { color: #111; }",
        headerHtml: "<span>{{company.name}}</span>",
        footerHtml: "<span>Tax Invoice</span>",
        showPageNumbers: true,
        enabled: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as PrintTemplateDto;
    expect(created.headerHtml).toBe("<span>{{company.name}}</span>");
    expect(created.footerHtml).toBe("<span>Tax Invoice</span>");
    expect(created.showPageNumbers).toBe(true);

    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (exportRes.json() as { package: SmappPackage }).package;
    const exportedTpl = pkg.printTemplates.find((pt) => pt.name === "invoice_v2");
    expect(exportedTpl?.headerHtml).toBe("<span>{{company.name}}</span>");
    expect(exportedTpl?.footerHtml).toBe("<span>Tax Invoice</span>");
    expect(exportedTpl?.showPageNumbers).toBe(true);
  });

  it("D273: renderRecord expands one_to_many child lines and nested many_to_one labels", async () => {
    const htmlRes = await app.inject({
      method: "GET",
      url: `/data/${appApi}/invoice/${invoice1Id}/print/invoice_v2?format=html&lang=en`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
    });
    expect(htmlRes.statusCode).toBe(200);
    expect(htmlRes.headers["content-security-policy"]).toBe(PRINT_DOCUMENT_CSP);
    expect(htmlRes.body).toContain("INV-2026-001");
    expect(htmlRes.body).toContain("1: Cloud License - 1,000.00 EGP");
  });

  it("D274: formatting helpers (money, number, date, rowIndex, #eq/else) render accurately and escape XSS", () => {
    const rendered = renderPrintTemplate(
      [
        '{{money record.total "EGP"}}',
        "{{number record.total 3}}",
        "{{date record.issued_on}}",
        '{{#eq record.status "posted"}}PAID{{else}}OPEN{{/eq}}',
        '{{#eq record.status "draft"}}DRAFT{{else}}FINAL{{/eq}}',
        "{{#each record.lines}}[{{rowIndex}}:{{name}}]{{/each}}",
        "{{record.xss}}",
      ].join("|"),
      {
        record: {
          total: "1234.5",
          issued_on: "2026-12-25T10:30:00Z",
          status: "posted",
          lines: [{ name: "A" }, { name: "B" }],
          xss: "<script>alert(1)</script>",
        },
      },
    );
    expect(rendered).toBe(
      "1,234.50 EGP|1,234.500|2026-12-25|PAID|FINAL|[1:A][2:B]|&lt;script&gt;alert(1)&lt;/script&gt;",
    );
  });

  it("D275: qr, barcode, and zatcaQr generate valid inline SVGs and ZATCA Phase-1 TLV Base64", () => {
    const tlv = encodeZatcaTlvBase64({
      sellerName: "Silver & Moon",
      vatNumber: "300000000000003",
      timestamp: "2026-12-25T12:00:00Z",
      totalWithVat: "1140.00",
      vatTotal: "140.00",
    });
    const decoded = Buffer.from(tlv, "base64");
    expect(decoded[0]).toBe(1);
    expect(decoded.toString("utf8")).toContain("Silver & Moon");

    const qrSvg = generateQrSvg(tlv, 128);
    expect(qrSvg.startsWith("<svg ")).toBe(true);
    expect(qrSvg).toContain('role="img"');

    const barcodeSvg = generateCode128Svg("INV-2026-001");
    expect(barcodeSvg.startsWith("<svg ")).toBe(true);
    expect(barcodeSvg).toContain("INV-2026-001");
  });

  it("D276: renderRecord passes Chromium displayHeaderFooter with localized Page X of Y spans", async () => {
    const pdfRes = await app.inject({
      method: "GET",
      url: `/data/${appApi}/invoice/${invoice1Id}/print/invoice_v2?format=pdf&lang=ar`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
    });
    expect(pdfRes.statusCode).toBe(200);
    expect(pdfRes.headers["content-type"]).toBe("application/pdf");
    expect(mockPdf.lastOptions?.displayHeaderFooter).toBe(true);
    expect(mockPdf.lastOptions?.headerTemplate).toContain("Main Company");
    expect(mockPdf.lastOptions?.footerTemplate).toContain("صفحة");
    expect(mockPdf.lastOptions?.footerTemplate).toContain("pageNumber");
    expect(mockPdf.lastOptions?.footerTemplate).toContain("totalPages");
  });

  it("D277: POST /data/:app/:model/print-batch combines records with page breaks, enforces isolation, and caps at 50", async () => {
    const batchRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/print-batch`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        templateName: "invoice_v2",
        recordIds: [invoice1Id, invoice2Id],
        lang: "en",
      },
    });
    expect(batchRes.statusCode).toBe(200);
    expect(batchRes.headers["content-type"]).toBe("application/pdf");
    expect(mockPdf.lastOptions?.html).toContain("INV-2026-001");
    expect(mockPdf.lastOptions?.html).toContain("INV-2026-002");
    expect(mockPdf.lastOptions?.html).toContain("page-break-before: always");

    // Cross-company record must fail with 404
    const crossCoRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/print-batch`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        templateName: "invoice_v2",
        recordIds: [invoiceBId],
        lang: "en",
      },
    });
    expect(crossCoRes.statusCode).toBe(404);

    // > 50 records rejected by schema validation
    const tooMany = Array.from({ length: PRINT_BATCH_MAX_RECORDS + 1 }, (_, i) => `id-${i}`);
    const capRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/print-batch`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        templateName: "invoice_v2",
        recordIds: tooMany,
        lang: "en",
      },
    });
    expect(capRes.statusCode).toBe(400);
  });

  it("D278: user lacking read permission on O2M target model renders parent without leaking child rows", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/data/${appApi}/invoice/${invoice1Id}/print/invoice_v2?format=html&lang=en`,
      headers: { Authorization: `Bearer ${LIMITED_TOKEN}`, "X-Company-Id": companyAId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("INV-2026-001");
    expect(res.body).not.toContain("Cloud License");
  });

  it("D279: strips script/on* handlers from header/footer HTML and enforces PRINT_MAX_OUTPUT_BYTES", () => {
    const hf = buildChromiumHeaderFooterTemplates({
      headerHtml: '<span>Co</span><script>alert(1)</script><img src=x onerror="evil()" />',
      footerHtml: "<span>End</span>",
      showPageNumbers: true,
      lang: "en",
      context: {},
    });
    expect(hf.headerTemplate).not.toContain("<script");
    expect(hf.headerTemplate).not.toContain("onerror=");
    expect(hf.footerTemplate).toContain("Page");

    const huge = "x".repeat(PRINT_MAX_OUTPUT_BYTES + 10);
    expect(() =>
      buildPrintDocumentHtml({
        title: "Too Big",
        htmlBody: huge,
        context: {},
      }),
    ).toThrow(/maximum size/);
  });
});
