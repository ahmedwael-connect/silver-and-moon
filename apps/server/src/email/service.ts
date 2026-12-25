import { randomUUID } from "node:crypto";
import {
  EMAIL_MAX_ATTACHMENTS,
  htmlToPlainText,
  parseRecipientList,
  renderEmailTemplateFields,
  stripDangerousHtml,
  type AuthUser,
  type ChatterEmailAttachmentMeta,
  type ChatterEmailMeta,
  type CreateEmailTemplateInput,
  type EmailTemplateDto,
  type EmailTemplatePreviewResponse,
  type SendRecordEmailRequest,
  type SendRecordEmailResponse,
  type UpdateEmailTemplateInput,
} from "@erp/shared";
import type { Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient, SysEmailTemplatesTable } from "../db/client.js";
import { JobService } from "../jobs/service.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import type { PrintTemplateService } from "../print/service.js";
import { EmailTemplateError } from "./errors.js";

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

function toDto(
  row: Selectable<SysEmailTemplatesTable>,
  printTemplateInfo?: { name: string; label: string } | null,
): EmailTemplateDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    toExpr: row.to_expr ?? "",
    ccExpr: row.cc_expr ?? "",
    replyToExpr: row.reply_to_expr ?? "",
    subjectTemplate: row.subject_template ?? "",
    bodyHtml: row.body_html ?? "",
    printTemplateId: row.print_template_id,
    printTemplateName: printTemplateInfo?.name ?? null,
    printTemplateLabel: printTemplateInfo?.label ?? null,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

export class EmailTemplateService {
  private readonly permissions: PermissionService;

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    private readonly printService: PrintTemplateService,
  ) {
    this.permissions = new PermissionService(db);
  }

  private async loadPrintTemplateMap(
    rows: readonly Selectable<SysEmailTemplatesTable>[],
  ): Promise<Map<string, { name: string; label: string }>> {
    const ids = Array.from(
      new Set(rows.map((r) => r.print_template_id).filter((id): id is string => Boolean(id))),
    );
    const map = new Map<string, { name: string; label: string }>();
    if (ids.length === 0) return map;

    const ptRows = await this.db
      .selectFrom("_sys_print_templates")
      .select(["id", "name", "label"])
      .where("id", "in", ids)
      .execute();

    for (const pt of ptRows) {
      map.set(pt.id, { name: pt.name, label: pt.label });
    }
    return map;
  }

  async listTemplates(modelId?: string): Promise<EmailTemplateDto[]> {
    let query = this.db.selectFrom("_sys_email_templates").selectAll();
    if (modelId) {
      query = query.where("model_id", "=", modelId);
    }
    const rows = await query.orderBy("name", "asc").execute();
    const ptMap = await this.loadPrintTemplateMap(rows);
    return rows.map((row) =>
      toDto(row, row.print_template_id ? ptMap.get(row.print_template_id) : null),
    );
  }

  async listEnabledTemplatesForModel(params: {
    app: string;
    model: string;
    user: AuthUser;
  }): Promise<EmailTemplateDto[]> {
    const runtime = await this.runtimeCache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }
    await this.permissions.assertPermission(params.user, runtime.modelId, "read");

    const rows = await this.db
      .selectFrom("_sys_email_templates")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("enabled", "=", true)
      .orderBy("name", "asc")
      .execute();
    const ptMap = await this.loadPrintTemplateMap(rows);
    return rows.map((row) =>
      toDto(row, row.print_template_id ? ptMap.get(row.print_template_id) : null),
    );
  }

  async getTemplate(templateId: string): Promise<EmailTemplateDto> {
    const row = await this.db
      .selectFrom("_sys_email_templates")
      .selectAll()
      .where("id", "=", templateId)
      .executeTakeFirst();
    if (!row) {
      throw new EmailTemplateError("EMAIL_TEMPLATE_NOT_FOUND", "Email template not found");
    }
    const ptMap = await this.loadPrintTemplateMap([row]);
    return toDto(row, row.print_template_id ? ptMap.get(row.print_template_id) : null);
  }

  async createTemplate(
    input: CreateEmailTemplateInput,
    actorId: string | null,
  ): Promise<EmailTemplateDto> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "status"])
      .where("id", "=", input.modelId)
      .executeTakeFirst();

    if (!model || model.status !== "active") {
      throw new EmailTemplateError("MODEL_NOT_FOUND", `Model "${input.modelId}" not found`, 404);
    }

    let printTemplateInfo: { name: string; label: string } | null = null;
    if (input.printTemplateId) {
      const pt = await this.db
        .selectFrom("_sys_print_templates")
        .select(["id", "name", "label", "model_id"])
        .where("id", "=", input.printTemplateId)
        .executeTakeFirst();
      if (!pt || pt.model_id !== model.id) {
        throw new EmailTemplateError(
          "PRINT_TEMPLATE_NOT_FOUND",
          "Linked print template not found on this model",
        );
      }
      printTemplateInfo = { name: pt.name, label: pt.label };
    }

    const id = randomUUID();
    const now = new Date();

    try {
      const inserted = await this.db
        .insertInto("_sys_email_templates")
        .values({
          id,
          app_id: model.app_id,
          model_id: model.id,
          name: input.name,
          label: input.label,
          to_expr: input.toExpr ?? "",
          cc_expr: input.ccExpr ?? "",
          reply_to_expr: input.replyToExpr ?? "",
          subject_template: input.subjectTemplate ?? "",
          body_html: input.bodyHtml ?? "",
          print_template_id: input.printTemplateId ?? null,
          enabled: input.enabled ?? true,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
          created_at: now,
          updated_at: now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toDto(inserted, printTemplateInfo);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new EmailTemplateError(
          "EMAIL_TEMPLATE_NAME_TAKEN",
          `Email template "${input.name}" already exists on this model`,
        );
      }
      throw err;
    }
  }

  async updateTemplate(
    templateId: string,
    input: UpdateEmailTemplateInput,
    actorId: string | null,
  ): Promise<EmailTemplateDto> {
    const existing = await this.db
      .selectFrom("_sys_email_templates")
      .selectAll()
      .where("id", "=", templateId)
      .executeTakeFirst();

    if (!existing) {
      throw new EmailTemplateError("EMAIL_TEMPLATE_NOT_FOUND", "Email template not found");
    }

    assertPackageItemUnlocked(existing.package_managed, "email template");

    if (input.revision !== undefined && existing.revision !== input.revision) {
      throw new EmailTemplateError("RECORD_CHANGED", "Email template revision mismatch", 409);
    }

    if (input.printTemplateId !== undefined && input.printTemplateId !== null) {
      const pt = await this.db
        .selectFrom("_sys_print_templates")
        .select(["id", "model_id"])
        .where("id", "=", input.printTemplateId)
        .executeTakeFirst();
      if (!pt || pt.model_id !== existing.model_id) {
        throw new EmailTemplateError(
          "PRINT_TEMPLATE_NOT_FOUND",
          "Linked print template not found on this model",
        );
      }
    }

    const updated = await this.db
      .updateTable("_sys_email_templates")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.toExpr !== undefined ? { to_expr: input.toExpr } : {}),
        ...(input.ccExpr !== undefined ? { cc_expr: input.ccExpr } : {}),
        ...(input.replyToExpr !== undefined ? { reply_to_expr: input.replyToExpr } : {}),
        ...(input.subjectTemplate !== undefined ? { subject_template: input.subjectTemplate } : {}),
        ...(input.bodyHtml !== undefined ? { body_html: input.bodyHtml } : {}),
        ...(input.printTemplateId !== undefined
          ? { print_template_id: input.printTemplateId }
          : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", templateId)
      .returningAll()
      .executeTakeFirstOrThrow();

    const ptMap = await this.loadPrintTemplateMap([updated]);
    return toDto(updated, updated.print_template_id ? ptMap.get(updated.print_template_id) : null);
  }

  async deleteTemplate(templateId: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.db
      .selectFrom("_sys_email_templates")
      .select(["id", "package_managed"])
      .where("id", "=", templateId)
      .executeTakeFirst();

    if (!existing) {
      throw new EmailTemplateError("EMAIL_TEMPLATE_NOT_FOUND", "Email template not found");
    }

    assertPackageItemUnlocked(existing.package_managed, "email template");

    await this.db.deleteFrom("_sys_email_templates").where("id", "=", templateId).execute();

    return { deleted: true, id: existing.id };
  }

  private async buildTemplateContext(params: {
    app: string;
    model: string;
    recordId: string;
    lang: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<{
    runtime: NonNullable<Awaited<ReturnType<ModelRuntimeCache["resolveByApiName"]>>>;
    context: Record<string, unknown>;
  }> {
    const runtime = await this.runtimeCache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }

    await this.permissions.assertPermission(params.user, runtime.modelId, "read");

    if (runtime.scope === "company" && !params.companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const record = await this.printService.loadExpandedRecordForPrint({
      runtime,
      recordId: params.recordId,
      companyId: params.companyId,
      user: params.user,
    });

    let company: { id: string; code: string; name: string } = { id: "", code: "", name: "" };
    if (params.companyId) {
      const companyRow = await this.db
        .selectFrom("_sys_companies")
        .select(["id", "code", "name"])
        .where("id", "=", params.companyId)
        .executeTakeFirst();
      if (companyRow) {
        company = {
          id: companyRow.id,
          code: companyRow.code,
          name: companyRow.name,
        };
      }
    }

    const context: Record<string, unknown> = {
      record,
      company,
      model: { apiName: runtime.modelApiName },
      app: { apiName: runtime.appApiName },
      lang: params.lang === "ar" ? "ar" : "en",
    };

    return { runtime, context };
  }

  async previewForRecord(params: {
    app: string;
    model: string;
    recordId: string;
    templateName: string;
    lang?: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<EmailTemplatePreviewResponse> {
    const lang = params.lang === "ar" ? "ar" : "en";
    const { runtime, context } = await this.buildTemplateContext({
      app: params.app,
      model: params.model,
      recordId: params.recordId,
      lang,
      companyId: params.companyId,
      user: params.user,
    });

    const template = await this.db
      .selectFrom("_sys_email_templates")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("name", "=", params.templateName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!template) {
      throw new EmailTemplateError(
        "EMAIL_TEMPLATE_NOT_FOUND",
        `Email template "${params.templateName}" not found`,
      );
    }

    const rendered = renderEmailTemplateFields(
      {
        toExpr: template.to_expr ?? "",
        ccExpr: template.cc_expr ?? "",
        replyToExpr: template.reply_to_expr ?? "",
        subjectTemplate: template.subject_template ?? "",
        bodyHtml: template.body_html ?? "",
      },
      context,
    );

    let printTemplate: { id: string; name: string; label: string } | null = null;
    if (template.print_template_id) {
      const pt = await this.db
        .selectFrom("_sys_print_templates")
        .select(["id", "name", "label", "enabled"])
        .where("id", "=", template.print_template_id)
        .executeTakeFirst();
      if (pt && pt.enabled) {
        printTemplate = { id: pt.id, name: pt.name, label: pt.label };
      }
    }

    return {
      templateName: template.name,
      label: template.label,
      to: rendered.to,
      cc: rendered.cc,
      replyTo: rendered.replyTo,
      subject: rendered.subject,
      bodyHtml: rendered.bodyHtml,
      printTemplate,
    };
  }

  async sendForRecord(params: {
    app: string;
    model: string;
    recordId: string;
    input: SendRecordEmailRequest;
    companyId: string | null;
    user: AuthUser;
  }): Promise<SendRecordEmailResponse> {
    const lang = params.input.lang === "ar" ? "ar" : "en";
    const runtime = await this.runtimeCache.resolveByApiName(this.db, params.app, params.model);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${params.app}.${params.model}" not found`);
    }

    await this.permissions.assertPermission(params.user, runtime.modelId, "read");

    if (runtime.scope === "company" && !params.companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    // Confirm the record exists and is visible within this user's company/permission scope.
    await this.printService.loadExpandedRecordForPrint({
      runtime,
      recordId: params.recordId,
      companyId: params.companyId,
      user: params.user,
    });

    let toList: string[];
    let ccList: string[];
    let replyToList: string[];
    try {
      toList = parseRecipientList(params.input.to, { required: true });
      ccList = params.input.cc ? parseRecipientList(params.input.cc, { required: false }) : [];
      replyToList = params.input.replyTo
        ? parseRecipientList(params.input.replyTo, { required: false, maxRecipients: 1 })
        : [];
    } catch (err) {
      throw new EmailTemplateError(
        "EMAIL_VALIDATION_ERROR",
        err instanceof Error ? err.message : "Invalid email recipient",
      );
    }

    const attachmentIds = Array.from(new Set(params.input.attachmentIds ?? []));
    if (attachmentIds.length > EMAIL_MAX_ATTACHMENTS) {
      throw new EmailTemplateError(
        "EMAIL_VALIDATION_ERROR",
        `Too many attachments (maximum ${EMAIL_MAX_ATTACHMENTS})`,
      );
    }

    const attachmentMetas: ChatterEmailAttachmentMeta[] = [];
    let printAttachmentPayload: {
      app: string;
      model: string;
      recordId: string;
      templateName: string;
      lang: "en" | "ar";
    } | null = null;

    if (params.input.attachPrintTemplateName) {
      const pt = await this.db
        .selectFrom("_sys_print_templates")
        .select(["id", "name", "label", "enabled"])
        .where("model_id", "=", runtime.modelId)
        .where("name", "=", params.input.attachPrintTemplateName)
        .where("enabled", "=", true)
        .executeTakeFirst();
      if (!pt) {
        throw new EmailTemplateError(
          "PRINT_TEMPLATE_NOT_FOUND",
          `Print template "${params.input.attachPrintTemplateName}" not found`,
        );
      }
      printAttachmentPayload = {
        app: runtime.appApiName,
        model: runtime.modelApiName,
        recordId: params.recordId,
        templateName: pt.name,
        lang,
      };
      attachmentMetas.push({
        filename: `${pt.name}-${params.recordId.slice(0, 8)}.pdf`,
        contentType: "application/pdf",
        source: "print_pdf",
      });
    }

    if (attachmentIds.length > 0) {
      let attQuery = this.db
        .selectFrom("_sys_attachments")
        .select(["id", "filename", "mime_type"])
        .where("id", "in", attachmentIds)
        .where("model_id", "=", runtime.modelId)
        .where("record_id", "=", params.recordId);

      if (runtime.scope === "company" && params.companyId) {
        attQuery = attQuery.where("company_id", "=", params.companyId);
      }

      const foundRows = await attQuery.execute();
      if (foundRows.length !== attachmentIds.length) {
        throw new EmailTemplateError(
          "ATTACHMENT_NOT_FOUND",
          "One or more attachments were not found on this record",
        );
      }

      for (const att of foundRows) {
        attachmentMetas.push({
          filename: att.filename,
          contentType: att.mime_type,
          source: "record_attachment",
        });
      }
    }

    const sanitizedHtml = stripDangerousHtml(params.input.bodyHtml);
    const plainText = htmlToPlainText(sanitizedHtml) || params.input.subject;
    const toHeader = toList.join(", ");
    const ccHeader = ccList.length > 0 ? ccList.join(", ") : undefined;
    const replyToHeader = replyToList.length > 0 ? replyToList[0] : undefined;

    let chatterMessageId: string | null = null;
    if (params.input.logToChatter !== false) {
      chatterMessageId = randomUUID();
    }

    const enqueued = await JobService.enqueueJob(this.db, {
      appId: runtime.appId,
      scriptId: null,
      companyId: runtime.scope === "company" ? params.companyId : null,
      actorId: params.user.id ?? null,
      kind: "email",
      payload: {
        to: toHeader,
        ...(ccHeader ? { cc: ccHeader } : {}),
        ...(replyToHeader ? { replyTo: replyToHeader } : {}),
        subject: params.input.subject,
        text: plainText,
        html: sanitizedHtml,
        chatterMessageId,
        printAttachment: printAttachmentPayload,
        attachmentIds,
        modelId: runtime.modelId,
        recordId: params.recordId,
        companyId: runtime.scope === "company" ? params.companyId : null,
        userSnapshot: {
          id: params.user.id,
          roles: params.user.roles,
          email: params.user.email,
          displayName: params.user.displayName,
        },
      },
    });

    if (chatterMessageId) {
      const meta: ChatterEmailMeta = {
        to: toHeader,
        ...(ccHeader ? { cc: ccHeader } : {}),
        ...(replyToHeader ? { replyTo: replyToHeader } : {}),
        subject: params.input.subject,
        status: "queued",
        ...(params.input.templateName ? { templateName: params.input.templateName } : {}),
        attachments: attachmentMetas,
        jobId: enqueued.id,
      };
      await this.db
        .insertInto("_sys_chatter_messages")
        .values({
          id: chatterMessageId,
          app_id: runtime.appId,
          model_id: runtime.modelId,
          record_id: params.recordId,
          company_id: runtime.scope === "company" ? params.companyId : null,
          author_id: params.user.id ?? null,
          body: params.input.subject,
          mentions: JSON.stringify([]),
          message_kind: "email",
          email_meta: JSON.stringify(meta),
        })
        .execute();
    }

    return {
      jobId: enqueued.id,
      chatterMessageId,
      status: "queued",
    };
  }

  async sendTemplateForRecord(params: {
    app: string;
    model: string;
    recordId: string;
    templateName: string;
    to?: string;
    cc?: string;
    replyTo?: string;
    attachPdf?: boolean;
    logToChatter?: boolean;
    lang?: "en" | "ar";
    companyId: string | null;
    user: AuthUser;
  }): Promise<SendRecordEmailResponse> {
    const preview = await this.previewForRecord({
      app: params.app,
      model: params.model,
      recordId: params.recordId,
      templateName: params.templateName,
      lang: params.lang,
      companyId: params.companyId,
      user: params.user,
    });

    const attachPrintTemplateName =
      params.attachPdf === false ? null : (preview.printTemplate?.name ?? null);

    return this.sendForRecord({
      app: params.app,
      model: params.model,
      recordId: params.recordId,
      companyId: params.companyId,
      user: params.user,
      input: {
        templateName: preview.templateName,
        to: params.to ?? preview.to,
        cc: params.cc ?? (preview.cc || undefined),
        replyTo: params.replyTo ?? (preview.replyTo || undefined),
        subject: preview.subject,
        bodyHtml: preview.bodyHtml,
        attachPrintTemplateName,
        lang: params.lang,
        logToChatter: params.logToChatter ?? true,
      },
    });
  }
}
