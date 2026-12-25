import {
  EMAIL_MAX_ATTACHMENTS,
  EMAIL_MAX_RECIPIENTS,
  renderEmailTemplateFields,
  type DataRecord,
  type EmailTemplateDto,
  type EmailTemplatePreviewResponse,
  type PrintTemplateDto,
  type SmappPackage,
} from "@erp/shared";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type DbClient } from "../src/db/client.js";
import { JobWorker } from "../src/jobs/worker.js";
import { CaptureMailer, type EmailSendResult, type Mailer } from "../src/notifications/mailer.js";
import type { PdfRenderer } from "../src/print/pdf.js";
import { PrintTemplateService } from "../src/print/service.js";
import { AttachmentService } from "../src/attachments/service.js";
import { LocalAttachmentStorage } from "../src/attachments/storage.js";
import { ModelRuntimeCache } from "../src/data/runtime.js";
import { createTestDatabase, type TestDatabaseHandle } from "./helpers/pg.js";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";

const ADMIN_TOKEN = "test-only-dev-api-token-m58-admin-01";
const NO_ACCESS_TOKEN = "test-only-dev-api-token-m58-noaccess-02";
const NO_ACCESS_USER_ID = "58a00001-1111-4111-8111-111111111111";

class MockPdfRenderer implements PdfRenderer {
  public calls = 0;

  async renderPdf(): Promise<Buffer> {
    this.calls += 1;
    return Buffer.from("%PDF-1.4\n%M58\n%%EOF\n", "utf8");
  }

  async close(): Promise<void> {
    // no-op
  }
}

class FailingMailer implements Mailer {
  public readonly mode = "capture" as const;

  async send(): Promise<EmailSendResult> {
    throw new Error("SMTP connection refused");
  }
}

describe("M58 Email Templates, PDF Attachments & Chatter Composer (D280–D287)", () => {
  let testDb: TestDatabaseHandle;
  let db: DbClient;
  let app: FastifyInstance;
  let mailer: CaptureMailer;
  let mockPdf: MockPdfRenderer;
  let attachmentStorageDir: string;
  let runtimeCache: ModelRuntimeCache;
  let printService: PrintTemplateService;
  let attachmentService: AttachmentService;

  let companyAId = "";
  let companyBId = "";
  let appId = "";
  let invoiceModelId = "";
  let lineModelId = "";
  let printTemplateId = "";
  let invoice1Id = "";
  let invoiceBId = "";
  let attachmentAId = "";

  const appApi = "m58_billing";

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = createDb(testDb.connectionUri);
    mailer = new CaptureMailer("Billing <billing@silvermoon.test>");
    mockPdf = new MockPdfRenderer();
    attachmentStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "sm-m58-att-"));
    runtimeCache = new ModelRuntimeCache();
    printService = new PrintTemplateService(db, runtimeCache, mockPdf);
    attachmentService = new AttachmentService(
      db,
      runtimeCache,
      new LocalAttachmentStorage(attachmentStorageDir),
    );

    app = await buildApp({
      db,
      logLevel: "silent",
      enableDevAuth: true,
      devApiToken: ADMIN_TOKEN,
      mailer,
      pdfRenderer: mockPdf,
      attachmentStorage: new LocalAttachmentStorage(attachmentStorageDir),
      devUsers: [
        {
          id: NO_ACCESS_USER_ID,
          roles: ["m58_no_access_role"],
          token: NO_ACCESS_TOKEN,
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
      payload: { code: "M58B", name: "M58 Branch B" },
    });
    expect(compBRes.statusCode).toBe(201);
    companyBId = (compBRes.json() as { data: { id: string } }).data.id;
    expect(companyBId).toBeTruthy();

    // Create app + invoice + invoice_line
    const appRes = await app.inject({
      method: "POST",
      url: "/meta/apps",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { apiName: appApi, label: "M58 Billing" },
    });
    expect(appRes.statusCode).toBe(201);
    appId = (appRes.json() as { id: string }).id;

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
          { apiName: "customer_email", label: "Customer Email", type: "text", required: false },
          {
            apiName: "total",
            label: "Total",
            type: "decimal",
            required: false,
            config: { precision: 14, scale: 2 },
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
            apiName: "line_total",
            label: "Line Total",
            type: "decimal",
            required: false,
            config: { precision: 14, scale: 2 },
          },
        ],
      },
    });
    expect(lineModelRes.statusCode).toBe(201);
    lineModelId = (lineModelRes.json() as { id: string }).id;

    const lineDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${lineModelId}`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const invFkFieldId =
      (lineDetailRes.json() as { fields: Array<{ id: string; apiName: string }> }).fields.find(
        (f) => f.apiName === "invoice_id",
      )?.id ?? "";
    expect(invFkFieldId).toBeTruthy();

    // Add O2M field `lines` on invoice via plan + apply
    const invDetailRes = await app.inject({
      method: "GET",
      url: `/meta/models/${invoiceModelId}`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const invDetail = invDetailRes.json() as {
      apiName: string;
      label: string;
      scope: "company" | "shared";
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
          config: { targetModelId: lineModelId, inverseFieldId: invFkFieldId },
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

    const applyRes = await app.inject({
      method: "POST",
      url: `/meta/models/${invoiceModelId}/apply`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { planHash, desiredSpec },
    });
    expect(applyRes.statusCode).toBe(200);

    // Create print template to link to email template
    const ptRes = await app.inject({
      method: "POST",
      url: "/meta/print-templates",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId: invoiceModelId,
        name: "invoice_pdf",
        label: "Invoice PDF",
        paperSize: "A4",
        orientation: "portrait",
        direction: "auto",
        htmlBody: "<h1>{{record.number}}</h1>",
        css: "",
        enabled: true,
      },
    });
    expect(ptRes.statusCode).toBe(201);
    printTemplateId = (ptRes.json() as PrintTemplateDto).id;

    // Seed records in Company A & B
    const inv1Res = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        number: "INV-M58-001",
        customer_email: "buyer@acme.test",
        total: "250.00",
      },
    });
    expect(inv1Res.statusCode).toBe(201);
    invoice1Id = (inv1Res.json() as { data: DataRecord }).data.id as string;

    await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice_line`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        description: "Support Plan",
        invoice_id: invoice1Id,
        line_total: "250.00",
      },
    });

    const invBRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyBId },
      payload: {
        number: "INV-B-001",
        customer_email: "other@branch-b.test",
        total: "100.00",
      },
    });
    expect(invBRes.statusCode).toBe(201);
    invoiceBId = (invBRes.json() as { data: DataRecord }).data.id as string;

    // Upload a record attachment on invoice1 in Company A
    const uploaded = await attachmentService.uploadAttachment(
      appApi,
      "invoice",
      invoice1Id,
      {
        filename: "terms.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Payment due in 30 days", "utf8"),
      },
      companyAId,
      { id: "admin", roles: ["admin"] },
    );
    attachmentAId = uploaded.id;
  });

  afterAll(async () => {
    await app.close();
    await testDb.stop();
    await fs.rm(attachmentStorageDir, { recursive: true, force: true });
  });

  it("D280: migration 040 creates _sys_email_templates and .smapp round-trip preserves linked printTemplateName", async () => {
    const createRes = await app.inject({
      method: "POST",
      url: "/meta/email-templates",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        modelId: invoiceModelId,
        name: "send_invoice",
        label: "Send Invoice",
        toExpr: "{{record.customer_email}}",
        ccExpr: "finance@silvermoon.test",
        replyToExpr: "ar@silvermoon.test",
        subjectTemplate: "Invoice {{record.number}}",
        bodyHtml:
          "<p>Total: {{money record.total 'EGP'}}</p>{{#each record.lines}}<p>{{description}}</p>{{/each}}",
        printTemplateId,
        enabled: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json() as EmailTemplateDto;
    expect(created.printTemplateName).toBe("invoice_pdf");

    const exportRes = await app.inject({
      method: "POST",
      url: `/meta/apps/${appId}/export`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: { version: "1.0.0" },
    });
    expect(exportRes.statusCode).toBe(200);
    const pkg = (exportRes.json() as { package: SmappPackage }).package;
    const exported = pkg.emailTemplates?.find((e) => e.name === "send_invoice");
    expect(exported?.printTemplateName).toBe("invoice_pdf");
  });

  it("D281: POST /data/:app/:model/:id/email/preview expands O2M lines and resolves recipients and linked PDF", async () => {
    const res = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/preview`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: { templateName: "send_invoice", lang: "en" },
    });
    expect(res.statusCode).toBe(200);
    const preview = res.json() as EmailTemplatePreviewResponse;
    expect(preview.to).toBe("buyer@acme.test");
    expect(preview.cc).toBe("finance@silvermoon.test");
    expect(preview.subject).toBe("Invoice INV-M58-001");
    expect(preview.bodyHtml).toContain("Support Plan");
    expect(preview.printTemplate?.name).toBe("invoice_pdf");
  });

  it("D282: POST /data/:app/:model/:id/email/send queues job and logs Chatter email entry as queued", async () => {
    const sendRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/send`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        templateName: "send_invoice",
        to: "buyer@acme.test",
        cc: "finance@silvermoon.test",
        subject: "Invoice INV-M58-001",
        bodyHtml: "<p>Please find attached.</p>",
        attachPrintTemplateName: "invoice_pdf",
        attachmentIds: [attachmentAId],
        lang: "en",
      },
    });
    expect(sendRes.statusCode).toBe(202);
    const body = sendRes.json() as { jobId: string; chatterMessageId: string; status: string };
    expect(body.status).toBe("queued");
    expect(body.chatterMessageId).toBeTruthy();

    const row = await db
      .selectFrom("_sys_chatter_messages")
      .select(["message_kind", "email_meta"])
      .where("id", "=", body.chatterMessageId)
      .executeTakeFirstOrThrow();
    expect(row.message_kind).toBe("email");
    expect((row.email_meta as { status: string }).status).toBe("queued");
  });

  it("D283: JobWorker renders linked PDF, loads record attachment, sends via CaptureMailer, and marks Chatter sent", async () => {
    mailer.clear();
    const worker = new JobWorker(db, runtimeCache, {
      mailer,
      printService,
      attachmentService,
    });
    const processed = await worker.runOnce();
    expect(processed).toBe(true);

    const captured = mailer.getCaptured();
    expect(captured.length).toBe(1);
    expect(captured[0]?.to).toBe("buyer@acme.test");
    expect(captured[0]?.cc).toBe("finance@silvermoon.test");
    expect(captured[0]?.attachments?.length).toBe(2);
    expect(captured[0]?.attachments?.some((a) => a.contentType === "application/pdf")).toBe(true);
    expect(captured[0]?.attachments?.some((a) => a.filename === "terms.txt")).toBe(true);

    const chatterRow = await db
      .selectFrom("_sys_chatter_messages")
      .select(["email_meta"])
      .where("record_id", "=", invoice1Id)
      .where("message_kind", "=", "email")
      .orderBy("created_at", "desc")
      .executeTakeFirstOrThrow();
    expect((chatterRow.email_meta as { status: string }).status).toBe("sent");
    expect((chatterRow.email_meta as { messageId?: string }).messageId).toBeTruthy();
  });

  it("D284: delivery failure updates Chatter email entry status to failed with error message", async () => {
    const sendRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/send`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        to: "fail@acme.test",
        subject: "Failure Test",
        bodyHtml: "<p>Should fail</p>",
      },
    });
    expect(sendRes.statusCode).toBe(202);
    const { chatterMessageId } = sendRes.json() as { chatterMessageId: string };

    const worker = new JobWorker(db, runtimeCache, {
      mailer: new FailingMailer(),
      printService,
      attachmentService,
    });
    await worker.runOnce();

    const chatterRow = await db
      .selectFrom("_sys_chatter_messages")
      .select(["email_meta"])
      .where("id", "=", chatterMessageId)
      .executeTakeFirstOrThrow();
    expect((chatterRow.email_meta as { status: string }).status).toBe("failed");
    expect((chatterRow.email_meta as { error?: string }).error).toContain(
      "SMTP connection refused",
    );
  });

  it("D285: enforces cross-company isolation, recipient/attachment caps, and XSS sanitization", async () => {
    // Cross-company record must return 404
    const crossRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoiceBId}/email/send`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        to: "buyer@acme.test",
        subject: "Cross company",
        bodyHtml: "<p>No</p>",
      },
    });
    expect(crossRes.statusCode).toBe(404);

    // > 20 recipients rejected
    const tooManyRecipients = Array.from(
      { length: EMAIL_MAX_RECIPIENTS + 1 },
      (_, i) => `u${i}@acme.test`,
    ).join(", ");
    const capRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/send`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        to: tooManyRecipients,
        subject: "Cap test",
        bodyHtml: "<p>Too many</p>",
      },
    });
    expect(capRes.statusCode).toBe(400);

    // > 10 attachments rejected
    const tooManyAtts = Array.from({ length: EMAIL_MAX_ATTACHMENTS + 1 }, (_, i) => `att-${i}`);
    const attCapRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/send`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {
        to: "buyer@acme.test",
        subject: "Att cap",
        bodyHtml: "<p>Too many atts</p>",
        attachmentIds: tooManyAtts,
      },
    });
    expect(attCapRes.statusCode).toBe(400);

    // XSS stripped by renderEmailTemplateFields
    const rendered = renderEmailTemplateFields(
      {
        toExpr: "a@b.com",
        ccExpr: "",
        replyToExpr: "",
        subjectTemplate: "Hi",
        bodyHtml: '<p>Safe</p><script>alert(1)</script><img src=x onerror="evil()" />',
      },
      {},
    );
    expect(rendered.bodyHtml).not.toContain("<script");
    expect(rendered.bodyHtml).not.toContain("onerror=");
  });

  it("D286: LunarScript notify.sendTemplate sends templated email with linked PDF and logs to Chatter", async () => {
    const scriptRes = await app.inject({
      method: "POST",
      url: "/meta/scripts",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: invoiceModelId,
        name: "send_inv_email_script",
        label: "Send Inv Email Script",
        kind: "action",
        source: `
          export function run(ctx) {
            return notify.sendTemplate({
              template: "send_invoice",
              recordId: ctx.record.id,
              app: "${appApi}",
              model: "invoice",
              attachPdf: true,
              logToChatter: true,
            });
          }
        `,
      },
    });
    expect(scriptRes.statusCode).toBe(201);
    const scriptId = (scriptRes.json() as { id: string }).id;

    const actionRes = await app.inject({
      method: "POST",
      url: "/meta/actions",
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
      payload: {
        appId,
        modelId: invoiceModelId,
        scriptId,
        name: "run_send_inv_email",
        label: "Send Invoice Email",
        placement: "record_toolbar",
      },
    });
    expect(actionRes.statusCode).toBe(201);

    const execRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/actions/run_send_inv_email`,
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}`, "X-Company-Id": companyAId },
      payload: {},
    });
    expect(execRes.statusCode).toBe(200);
    const result = execRes.json() as { result: { status: string; chatterMessageId: string } };
    expect(result.result.status).toBe("queued");
    expect(result.result.chatterMessageId).toBeTruthy();
  });

  it("D287: non-admin cannot mutate /meta/email-templates and unauthorized user cannot preview or send", async () => {
    const metaRes = await app.inject({
      method: "POST",
      url: "/meta/email-templates",
      headers: { Authorization: `Bearer ${NO_ACCESS_TOKEN}` },
      payload: {
        modelId: invoiceModelId,
        name: "unauth_tpl",
        label: "Unauth",
      },
    });
    expect(metaRes.statusCode).toBe(403);

    const previewRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/preview`,
      headers: { Authorization: `Bearer ${NO_ACCESS_TOKEN}`, "X-Company-Id": companyAId },
      payload: { templateName: "send_invoice" },
    });
    expect(previewRes.statusCode).toBe(403);

    const sendRes = await app.inject({
      method: "POST",
      url: `/data/${appApi}/invoice/${invoice1Id}/email/send`,
      headers: { Authorization: `Bearer ${NO_ACCESS_TOKEN}`, "X-Company-Id": companyAId },
      payload: { to: "a@b.com", subject: "Nope", bodyHtml: "<p>No</p>" },
    });
    expect(sendRes.statusCode).toBe(403);
  });
});
