import {
  buildPrintDesignPreset,
  buildPrintDocumentHtml,
  compilePrintDesignToHtmlCss,
  PRINT_DESIGN_PRESETS,
  PRINT_DOCUMENT_CSP,
  renderPrintTemplate,
  type DataRecord,
  type ExportPackageResponse,
  type PrintDesignDocument,
  type PrintTemplateDto,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { applyAppPackage } from "../src/packages/applier.js";
import { exportAppPackage } from "../src/packages/exporter.js";
import type { PdfRenderer } from "../src/print/pdf.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";

const ADMIN_TOKEN = "test-only-dev-api-token-m82-admin-01";
const LIMITED_TOKEN = "test-only-dev-api-token-m82-limited-02";
const LIMITED_USER_ID = "82a00001-1111-4111-8111-111111111111";

class MockPdfRenderer implements PdfRenderer {
  async renderPdf(): Promise<Buffer> {
    return Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n", "utf8");
  }
  async close(): Promise<void> {
    // no-op
  }
}

describe("M82 Visual Print/Report Designer (D411–D415)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let productModelId = "";
  let invoiceModelId = "";
  let lineModelId = "";
  let productId = "";
  let invoiceAId = "";
  let invoiceBId = "";

  const appApi = "m82_billing";

  const adminHeaders = (extra?: Record<string, string>): Record<string, string> => ({
    authorization: `Bearer ${ADMIN_TOKEN}`,
    ...(extra ?? {}),
  });

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      pdfRenderer: new MockPdfRenderer(),
      appsPaths: [],
      devUsers: [
        {
          id: LIMITED_USER_ID,
          roles: ["m82_viewer"],
          token: LIMITED_TOKEN,
        },
      ],
    });
    await app.ready();

    const mainRes = await app.inject({
      method: "GET",
      url: "/admin/companies",
      headers: adminHeaders(),
    });
    const companies = (mainRes.json() as { data: Array<{ id: string; code: string }> }).data;
    companyAId = companies.find((c) => c.code === "MAIN")?.id ?? "";
    expect(companyAId).toBeTruthy();

    const compBRes = await app.inject({
      method: "POST",
      url: "/admin/companies",
      headers: adminHeaders(),
      payload: { code: "M82B", name: "M82 Branch B" },
    });
    expect(compBRes.statusCode).toBe(201);
    companyBId = (compBRes.json() as { data: { id: string } }).data.id;

    // Create app + models (product, invoice, invoice_line with M2O + O2M)
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: adminHeaders(),
      payload: { apiName: appApi, label: "M82 Billing" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

    const prodModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "product",
        label: "Product",
        scope: "company",
        fields: [
          {
            apiName: "name",
            label: "Name",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
        ],
      },
    });
    expect(prodModelRes.statusCode).toBe(201);
    productModelId = (prodModelRes.json() as { id: string }).id;

    const invModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "invoice",
        label: "Invoice",
        scope: "company",
        fields: [
          {
            apiName: "number",
            label: "Number",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "issue_date",
            label: "Issue Date",
            type: "date",
            required: false,
            unique: false,
            config: {},
          },
          {
            apiName: "status",
            label: "Status",
            type: "select",
            required: false,
            unique: false,
            config: {
              options: [
                { value: "draft", label: "Draft" },
                { value: "posted", label: "Posted" },
              ],
            },
          },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2, currencyCode: "SAR" },
          },
          {
            apiName: "vat_total",
            label: "VAT",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2, currencyCode: "SAR" },
          },
        ],
      },
    });
    expect(invModelRes.statusCode).toBe(201);
    invoiceModelId = (invModelRes.json() as { id: string }).id;

    const lineModelRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/models`,
      headers: adminHeaders(),
      payload: {
        apiName: "invoice_line",
        label: "Invoice Line",
        scope: "company",
        fields: [
          {
            apiName: "description",
            label: "Description",
            type: "text",
            required: true,
            unique: false,
            config: {},
          },
          {
            apiName: "qty",
            label: "Qty",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2 },
          },
          {
            apiName: "unit_price",
            label: "Unit Price",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2, currencyCode: "SAR" },
          },
          {
            apiName: "subtotal",
            label: "Subtotal",
            type: "decimal",
            required: false,
            unique: false,
            config: { precision: 18, scale: 2, currencyCode: "SAR" },
          },
          {
            apiName: "invoice_id",
            label: "Invoice",
            type: "many_to_one",
            required: true,
            unique: false,
            config: { targetModelId: invoiceModelId, onDelete: "cascade" },
          },
          {
            apiName: "product_id",
            label: "Product",
            type: "many_to_one",
            required: false,
            unique: false,
            config: { targetModelId: productModelId, onDelete: "restrict" },
          },
        ],
      },
    });
    expect(lineModelRes.statusCode).toBe(201);
    lineModelId = (lineModelRes.json() as { id: string }).id;

    // Fetch inverse field id for O2M
    const lineMetaRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lineModelId}`,
      headers: adminHeaders(),
    });
    expect(lineMetaRes.statusCode).toBe(200);
    const lineFields = (lineMetaRes.json() as { fields: Array<{ id: string; apiName: string }> })
      .fields;
    const invoiceFkId = lineFields.find((f) => f.apiName === "invoice_id")?.id ?? "";
    expect(invoiceFkId).toBeTruthy();

    const invMetaRes = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}`,
      headers: adminHeaders(),
    });
    expect(invMetaRes.statusCode).toBe(200);
    const invMeta = invMetaRes.json() as {
      apiName: string;
      label: string;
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
      apiName: invMeta.apiName,
      label: invMeta.label,
      fields: [
        ...invMeta.fields.map((f) => ({
          id: f.id,
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.unique,
          config: f.config,
        })),
        {
          clientKey: "o2m_lines",
          apiName: "lines",
          label: "Lines",
          type: "one_to_many",
          required: false,
          unique: false,
          config: { targetModelId: lineModelId, inverseFieldId: invoiceFkId },
        },
      ],
    };

    const planRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/plan`,
      headers: adminHeaders(),
      payload: desiredSpec,
    });
    expect(planRes.statusCode).toBe(200);
    const { planHash } = planRes.json() as { planHash: string };

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/apply`,
      headers: adminHeaders(),
      payload: { planHash, desiredSpec },
    });
    expect(applyRes.statusCode).toBe(200);

    // Seed records in Company A and Company B
    const prodRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/product`,
      headers: adminHeaders({ "x-company-id": companyAId }),
      payload: { name: "Silver Ring 925" },
    });
    expect(prodRes.statusCode).toBe(201);
    productId = (prodRes.json() as { data: DataRecord }).data.id;

    const invARes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: adminHeaders({ "x-company-id": companyAId }),
      payload: {
        number: "INV-2026-001",
        issue_date: "2026-12-28",
        status: "posted",
        total: "1150.00",
        vat_total: "150.00",
      },
    });
    expect(invARes.statusCode).toBe(201);
    invoiceAId = (invARes.json() as { data: DataRecord }).data.id;

    const lineARes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice_line`,
      headers: adminHeaders({ "x-company-id": companyAId }),
      payload: {
        invoice_id: invoiceAId,
        product_id: productId,
        description: "Handcrafted Ring",
        qty: "2.00",
        unit_price: "500.00",
        subtotal: "1000.00",
      },
    });
    expect(lineARes.statusCode).toBe(201);

    const invBRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: adminHeaders({ "x-company-id": companyBId }),
      payload: {
        number: "INV-B-999",
        issue_date: "2026-12-28",
        status: "draft",
        total: "500.00",
        vat_total: "65.00",
      },
    });
    expect(invBRes.statusCode).toBe(201);
    invoiceBId = (invBRes.json() as { data: DataRecord }).data.id;
  }, 60_000);

  afterAll(async () => {
    await app.close();
    await db.destroy();
    await testDb.stop();
  });

  const sampleFullDesign: PrintDesignDocument = {
    version: 1,
    theme: { accentColor: "#0f766e", fontScale: "md", tableHeaderStyle: "solid" },
    blocks: [
      {
        id: "b1",
        type: "company_header",
        showCompanyName: true,
        showCompanyCode: true,
        subtitle: "HQ <script>alert(1)</script>",
        align: "start",
      },
      {
        id: "b2",
        type: "document_title",
        title: "Tax Invoice <img src=x onerror=alert(1)>",
        badgeField: "status",
        metaFields: [
          { label: "No.", fieldApiName: "number", format: "plain" },
          { label: "Date", fieldApiName: "issue_date", format: "date" },
        ],
      },
      {
        id: "b3",
        type: "field_grid",
        title: "Summary",
        columns: 2,
        items: [{ label: "Invoice #", fieldApiName: "number", format: "plain" }],
      },
      {
        id: "b4",
        type: "line_items_table",
        title: "Items",
        relationField: "lines",
        showRowIndex: true,
        columns: [
          { label: "Product", fieldApiName: "product_id_label", align: "start", format: "plain" },
          { label: "Description", fieldApiName: "description", align: "start", format: "plain" },
          { label: "Qty", fieldApiName: "qty", align: "end", format: "number" },
          {
            label: "Subtotal",
            fieldApiName: "subtotal",
            align: "end",
            format: "money",
            currency: "SAR",
          },
        ],
      },
      {
        id: "b5",
        type: "totals_box",
        rows: [
          { label: "VAT", fieldApiName: "vat_total", format: "money", currency: "SAR" },
          {
            label: "Grand Total",
            fieldApiName: "total",
            format: "money",
            currency: "SAR",
            highlight: true,
          },
        ],
      },
      {
        id: "b6",
        type: "code_block",
        kind: "zatcaQr",
        label: "ZATCA",
        valueField: "total",
        vatField: "vat_total",
        timestampField: "issue_date",
        sellerName: "Silver & Moon",
        vatNumber: "300000000000003",
        align: "start",
      },
      {
        id: "b7",
        type: "text_block",
        title: "Notes",
        body: "Line 1\nLine 2 <b>safe</b>",
        tone: "callout",
      },
      {
        id: "b8",
        type: "signature_row",
        labels: ["Prepared By", "Approved By"],
      },
      {
        id: "b9",
        type: "divider",
        style: "dashed",
      },
      {
        id: "b10",
        type: "spacer",
        heightPx: 24,
      },
    ],
  };

  it("D411: compilePrintDesignToHtmlCss compiles all 10 block types deterministically with XSS escaping and logical RTL-safe CSS", () => {
    const out1 = compilePrintDesignToHtmlCss(sampleFullDesign);
    const out2 = compilePrintDesignToHtmlCss(sampleFullDesign);

    expect(out1.htmlBody).toBe(out2.htmlBody);
    expect(out1.css).toBe(out2.css);

    // Must escape raw HTML / XSS payloads
    expect(out1.htmlBody).not.toContain("<script>");
    expect(out1.htmlBody).not.toContain("<img src=x onerror=alert(1)>");
    expect(out1.htmlBody).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out1.htmlBody).toContain("&lt;b&gt;safe&lt;/b&gt;");

    // Must emit Mustache helpers for O2M lines, money/number/date, and ZATCA QR
    expect(out1.htmlBody).toContain("{{#each record.lines}}");
    expect(out1.htmlBody).toContain("{{rowIndex}}");
    expect(out1.htmlBody).toContain('{{money subtotal "SAR"}}');
    expect(out1.htmlBody).toContain("{{number qty 2}}");
    expect(out1.htmlBody).toContain("{{date record.issue_date}}");
    expect(out1.htmlBody).toContain("{{zatcaQr ");

    // Logical RTL-safe CSS
    expect(out1.css).toContain("text-align: start;");
    expect(out1.css).toContain("border-inline-start:");
    expect(out1.css).toContain("margin-inline-start:");
    expect(out1.css).not.toContain("text-align: left");
    expect(out1.css).not.toContain("text-align: right");
    expect(out1.css).toContain("#0f766e");
  });

  it("D412: POST/PATCH/GET /meta/print-templates persists and returns designJson and rejects invalid designJson with 400", async () => {
    const compiled = compilePrintDesignToHtmlCss(sampleFullDesign);

    const createRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: adminHeaders(),
      payload: {
        modelId: invoiceModelId,
        name: "designer_invoice",
        label: "Designer Invoice",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        designJson: sampleFullDesign,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as PrintTemplateDto;
    expect(created.designJson).toEqual(sampleFullDesign);
    expect(created.htmlBody).toBe(compiled.htmlBody);

    const getRes = await app.inject({
      method: "GET",
      url: `/meta/print-templates/${created.id}`,
      headers: adminHeaders(),
    });
    expect(getRes.statusCode).toBe(200);
    expect((getRes.json() as PrintTemplateDto).designJson).toEqual(sampleFullDesign);

    const updatedDesign: PrintDesignDocument = {
      ...sampleFullDesign,
      theme: { ...sampleFullDesign.theme, accentColor: "#9333ea" },
    };
    const updatedCompiled = compilePrintDesignToHtmlCss(updatedDesign);

    const patchRes = await app.inject({
      method: "PATCH",
      url: `/meta/print-templates/${created.id}`,
      headers: adminHeaders(),
      payload: {
        designJson: updatedDesign,
        htmlBody: updatedCompiled.htmlBody,
        css: updatedCompiled.css,
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = patchRes.json() as PrintTemplateDto;
    expect(patched.designJson?.theme.accentColor).toBe("#9333ea");

    // Reject invalid designJson (bad accent hex)
    const badRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: adminHeaders(),
      payload: {
        modelId: invoiceModelId,
        name: "bad_design",
        label: "Bad Design",
        htmlBody: "<div>x</div>",
        designJson: {
          version: 1,
          theme: { accentColor: "not-a-color", fontScale: "md", tableHeaderStyle: "tinted" },
          blocks: [],
        },
      },
    });
    expect(badRes.statusCode).toBe(400);
  });

  it("D413: POST /meta/print-templates/preview renders unsaved HTML against real record with O2M/M2O and enforces company isolation + admin guard", async () => {
    const compiled = compilePrintDesignToHtmlCss(sampleFullDesign);

    // Non-admin rejected
    const forbiddenRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates/preview",
      headers: {
        authorization: `Bearer ${LIMITED_TOKEN}`,
        "x-company-id": companyAId,
      },
      payload: {
        modelId: invoiceModelId,
        recordId: invoiceAId,
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        lang: "en",
      },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // Admin preview of Company A record succeeds with expanded O2M line & M2O label & SVG QR
    const okRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates/preview",
      headers: adminHeaders({ "x-company-id": companyAId }),
      payload: {
        modelId: invoiceModelId,
        recordId: invoiceAId,
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        lang: "en",
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.headers["content-security-policy"]).toBe(PRINT_DOCUMENT_CSP);
    const { html } = okRes.json() as { html: string };
    expect(html).toContain("INV-2026-001");
    expect(html).toContain("Handcrafted Ring");
    expect(html).toContain("Silver Ring 925");
    expect(html).toContain("1,150.00 SAR");
    expect(html).toContain("<svg");

    // Company isolation: Company A context cannot preview Company B record
    const crossCompanyRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates/preview",
      headers: adminHeaders({ "x-company-id": companyAId }),
      payload: {
        modelId: invoiceModelId,
        recordId: invoiceBId,
        htmlBody: compiled.htmlBody,
        css: compiled.css,
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        lang: "en",
      },
    });
    expect([403, 404]).toContain(crossCompanyRes.statusCode);
  });

  it("D414: .smapp export & re-import round-trips designJson losslessly", async () => {
    const exported: ExportPackageResponse = await exportAppPackage(db, appId, {
      version: "1.0.0",
    });

    const exportedPt = exported.package.printTemplates.find((pt) => pt.name === "designer_invoice");
    expect(exportedPt).toBeDefined();
    expect(exportedPt?.designJson?.theme.accentColor).toBe("#9333ea");
    expect(exportedPt?.designJson?.blocks.length).toBe(10);

    // Wipe design_json via PATCH null, then re-apply package and confirm lossless restore
    const listRes = await app.inject({
      method: "GET",
      url: `/meta/print-templates?modelId=${invoiceModelId}`,
      headers: adminHeaders(),
    });
    const ptRow = (listRes.json() as { data: PrintTemplateDto[] }).data.find(
      (p) => p.name === "designer_invoice",
    );
    expect(ptRow).toBeDefined();

    const clearRes = await app.inject({
      method: "PATCH",
      url: `/meta/print-templates/${ptRow?.id ?? ""}`,
      headers: adminHeaders(),
      payload: { designJson: null },
    });
    expect(clearRes.statusCode).toBe(200);
    expect((clearRes.json() as PrintTemplateDto).designJson).toBeNull();

    await applyAppPackage(
      db,
      {
        package: exported.package,
        allowDowngrade: false,
        confirmWarnings: true,
        applyPermissions: false,
      },
      { actorId: null },
    );

    const afterRes = await app.inject({
      method: "GET",
      url: `/meta/print-templates/${ptRow?.id ?? ""}`,
      headers: adminHeaders(),
    });
    expect(afterRes.statusCode).toBe(200);
    const restored = afterRes.json() as PrintTemplateDto;
    expect(restored.designJson).toEqual(exportedPt?.designJson);
  });

  it("D415: buildPrintDesignPreset generates valid, renderable presets with zero Mustache errors", () => {
    const fields = [
      { apiName: "number", label: "Number", type: "text" },
      { apiName: "issue_date", label: "Issue Date", type: "date" },
      { apiName: "status", label: "Status", type: "selection" },
      { apiName: "subtotal", label: "Subtotal", type: "currency" },
      { apiName: "total", label: "Total", type: "currency" },
      { apiName: "lines", label: "Lines", type: "one_to_many" },
    ];

    const sampleContext: Record<string, unknown> = {
      company: { name: "Silver & Moon", code: "SM" },
      record: {
        id: "rec_1",
        number: "DOC-001",
        issue_date: "2026-12-28",
        status: "posted",
        subtotal: 100,
        total: 115,
        lines: [{ description: "Item A", qty: 1, unit_price: 100, subtotal: 100 }],
      },
    };

    for (const presetId of PRINT_DESIGN_PRESETS) {
      const design = buildPrintDesignPreset(presetId, "Sales Invoice", fields);
      const { htmlBody, css } = compilePrintDesignToHtmlCss(design);
      const rendered = renderPrintTemplate(htmlBody, sampleContext);
      expect(rendered.length).toBeGreaterThan(0);
      const fullHtml = buildPrintDocumentHtml({
        title: presetId,
        htmlBody,
        css,
        context: sampleContext,
      });
      expect(fullHtml).toContain("Sales Invoice");
    }
  });
});
