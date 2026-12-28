import { randomUUID } from "node:crypto";
import {
  buildBatchPrintDocumentHtml,
  buildChromiumHeaderFooterTemplates,
  buildPrintDocumentHtml,
  PRINT_BATCH_MAX_RECORDS,
  PrintDesignDocumentSchema,
  type AuthUser,
  type CreatePrintTemplateInput,
  type PreviewPrintTemplateInput,
  type PrintDesignDocument,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
  type PrintTemplateDto,
  type UpdatePrintTemplateInput,
} from "@erp/shared";
import type { Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { canReadField } from "../data/field-acl.js";
import { MAX_LIMIT } from "../data/filter.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient, SysPrintTemplatesTable } from "../db/client.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { PrintTemplateError } from "./errors.js";
import type { PdfRenderer } from "./pdf.js";

function parseDesignJson(raw: unknown): PrintDesignDocument | null {
  if (raw === null || raw === undefined) return null;
  const parsed = PrintDesignDocumentSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function toDto(row: Selectable<SysPrintTemplatesTable>): PrintTemplateDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    label: row.label,
    paperSize: row.paper_size as PrintPaperSize,
    orientation: row.orientation as PrintOrientation,
    direction: row.direction as PrintDirection,
    htmlBody: row.html_body,
    css: row.css,
    headerHtml: row.header_html ?? "",
    footerHtml: row.footer_html ?? "",
    showPageNumbers: row.show_page_numbers ?? false,
    designJson: parseDesignJson(row.design_json),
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

function sanitizeDownloadFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "document";
}

function isPgUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "23505"
  );
}

export type RenderedPrintResult =
  | { format: "html"; html: string; filename: string }
  | { format: "pdf"; buffer: Buffer; filename: string };

export class PrintTemplateService {
  private readonly permissions: PermissionService;
  private readonly queryService: QueryService;

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    private readonly pdfRenderer: PdfRenderer,
  ) {
    this.permissions = new PermissionService(db);
    this.queryService = new QueryService(db, runtimeCache);
  }

  async listTemplates(modelId?: string): Promise<PrintTemplateDto[]> {
    let query = this.db.selectFrom("_sys_print_templates").selectAll();
    if (modelId) {
      query = query.where("model_id", "=", modelId);
    }
    const rows = await query.orderBy("name", "asc").execute();
    return rows.map(toDto);
  }

  async getTemplate(templateId: string): Promise<PrintTemplateDto> {
    const row = await this.db
      .selectFrom("_sys_print_templates")
      .selectAll()
      .where("id", "=", templateId)
      .executeTakeFirst();
    if (!row) {
      throw new PrintTemplateError("PRINT_TEMPLATE_NOT_FOUND", "Print template not found");
    }
    return toDto(row);
  }

  async createTemplate(
    input: CreatePrintTemplateInput,
    actorId: string | null,
  ): Promise<PrintTemplateDto> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "status"])
      .where("id", "=", input.modelId)
      .executeTakeFirst();

    if (!model || model.status !== "active") {
      throw new PrintTemplateError("MODEL_NOT_FOUND", `Model "${input.modelId}" not found`, 404);
    }

    const id = randomUUID();
    const now = new Date();

    try {
      const inserted = await this.db
        .insertInto("_sys_print_templates")
        .values({
          id,
          app_id: model.app_id,
          model_id: model.id,
          name: input.name,
          label: input.label,
          paper_size: input.paperSize,
          orientation: input.orientation,
          direction: input.direction,
          html_body: input.htmlBody,
          css: input.css,
          header_html: input.headerHtml ?? "",
          footer_html: input.footerHtml ?? "",
          show_page_numbers: input.showPageNumbers ?? false,
          design_json: input.designJson ?? null,
          enabled: input.enabled,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
          created_at: now,
          updated_at: now,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toDto(inserted);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new PrintTemplateError(
          "PRINT_TEMPLATE_NAME_TAKEN",
          `Print template "${input.name}" already exists on this model`,
        );
      }
      throw err;
    }
  }

  async updateTemplate(
    templateId: string,
    input: UpdatePrintTemplateInput,
    actorId: string | null,
  ): Promise<PrintTemplateDto> {
    const existing = await this.db
      .selectFrom("_sys_print_templates")
      .selectAll()
      .where("id", "=", templateId)
      .executeTakeFirst();

    if (!existing) {
      throw new PrintTemplateError("PRINT_TEMPLATE_NOT_FOUND", "Print template not found");
    }

    assertPackageItemUnlocked(existing.package_managed, "print template");

    if (input.revision !== undefined && existing.revision !== input.revision) {
      throw new PrintTemplateError("RECORD_CHANGED", "Print template revision mismatch", 409);
    }

    const updated = await this.db
      .updateTable("_sys_print_templates")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.paperSize !== undefined ? { paper_size: input.paperSize } : {}),
        ...(input.orientation !== undefined ? { orientation: input.orientation } : {}),
        ...(input.direction !== undefined ? { direction: input.direction } : {}),
        ...(input.htmlBody !== undefined ? { html_body: input.htmlBody } : {}),
        ...(input.css !== undefined ? { css: input.css } : {}),
        ...(input.headerHtml !== undefined ? { header_html: input.headerHtml } : {}),
        ...(input.footerHtml !== undefined ? { footer_html: input.footerHtml } : {}),
        ...(input.showPageNumbers !== undefined
          ? { show_page_numbers: input.showPageNumbers }
          : {}),
        ...(input.designJson !== undefined ? { design_json: input.designJson } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", templateId)
      .returningAll()
      .executeTakeFirstOrThrow();

    return toDto(updated);
  }

  async deleteTemplate(templateId: string): Promise<{ deleted: true; id: string }> {
    const existing = await this.db
      .selectFrom("_sys_print_templates")
      .select(["id", "package_managed"])
      .where("id", "=", templateId)
      .executeTakeFirst();

    if (!existing) {
      throw new PrintTemplateError("PRINT_TEMPLATE_NOT_FOUND", "Print template not found");
    }

    assertPackageItemUnlocked(existing.package_managed, "print template");

    await this.db.deleteFrom("_sys_print_templates").where("id", "=", templateId).execute();

    return { deleted: true, id: existing.id };
  }

  public async loadExpandedRecordForPrint(params: {
    runtime: ModelRuntime;
    recordId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<Record<string, unknown>> {
    const { runtime, recordId, companyId, user } = params;

    const readableM2OFields: string[] = [];
    for (const f of runtime.fields) {
      if (f.type !== "many_to_one" || !f.relation) continue;
      if (!canReadField(user, f)) continue;
      const canReadTarget = await this.permissions.hasPermission(
        user,
        f.relation.targetModelId,
        "read",
      );
      if (canReadTarget) {
        readableM2OFields.push(f.apiName);
      }
    }

    const record = await this.queryService.getRecord(
      runtime.appApiName,
      runtime.modelApiName,
      recordId,
      readableM2OFields.length > 0 ? { expand: readableM2OFields.join(",") } : undefined,
      async (targetModelId) => {
        await this.permissions.assertPermission(user, targetModelId, "read");
      },
      runtime,
      companyId,
      user,
    );

    const expanded: Record<string, unknown> = { ...record };

    // Expand readable one_to_many child lines including each child's readable many_to_one labels.
    for (const f of runtime.fields) {
      if (f.type !== "one_to_many" || !f.relation?.targetModelId || !f.relation.inverseFieldId) {
        continue;
      }
      if (!canReadField(user, f)) continue;

      const canReadTarget = await this.permissions.hasPermission(
        user,
        f.relation.targetModelId,
        "read",
      );
      if (!canReadTarget) continue;

      const targetRuntime = await this.runtimeCache.getById(this.db, f.relation.targetModelId);
      if (!targetRuntime) continue;

      const inverseField = targetRuntime.fields.find((tf) => tf.id === f.relation?.inverseFieldId);
      if (!inverseField) continue;

      const childM2OFields: string[] = [];
      for (const cf of targetRuntime.fields) {
        if (cf.type !== "many_to_one" || !cf.relation) continue;
        if (!canReadField(user, cf)) continue;
        const canReadChildTarget = await this.permissions.hasPermission(
          user,
          cf.relation.targetModelId,
          "read",
        );
        if (canReadChildTarget) {
          childM2OFields.push(cf.apiName);
        }
      }

      const maxPrintLines = 500;
      const allLines: Record<string, unknown>[] = [];
      let offset = 0;
      while (allLines.length < maxPrintLines) {
        const batchSize = Math.min(MAX_LIMIT, maxPrintLines - allLines.length);
        const childRes = await this.queryService.listRecords(
          targetRuntime.appApiName,
          targetRuntime.modelApiName,
          {
            limit: batchSize,
            offset,
            filter: JSON.stringify({
              field: inverseField.apiName,
              op: "eq",
              value: recordId,
            }),
            ...(childM2OFields.length > 0 ? { expand: childM2OFields.join(",") } : {}),
          },
          async (targetModelId) => {
            await this.permissions.assertPermission(user, targetModelId, "read");
          },
          targetRuntime,
          companyId,
          user,
        );
        allLines.push(...childRes.data);
        if (childRes.data.length < batchSize) break;
        offset += childRes.data.length;
      }

      expanded[f.apiName] = allLines;
    }

    return expanded;
  }

  async renderRecord(params: {
    app: string;
    model: string;
    recordId: string;
    templateName: string;
    format: "pdf" | "html";
    lang: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<RenderedPrintResult> {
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

    const record = await this.loadExpandedRecordForPrint({
      runtime,
      recordId: params.recordId,
      companyId: params.companyId,
      user: params.user,
    });

    const template = await this.db
      .selectFrom("_sys_print_templates")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("name", "=", params.templateName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!template) {
      throw new PrintTemplateError(
        "PRINT_TEMPLATE_NOT_FOUND",
        `Print template "${params.templateName}" not found`,
      );
    }

    let company: { id: string; code: string; name: string } | null = null;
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
      company: company ?? { id: "", code: "", name: "" },
      model: { apiName: runtime.modelApiName },
      app: { apiName: runtime.appApiName },
      lang: params.lang === "ar" ? "ar" : "en",
    };

    const paperSize = template.paper_size as PrintPaperSize;
    const orientation = template.orientation as PrintOrientation;
    const direction = template.direction as PrintDirection;
    const headerHtml = template.header_html ?? "";
    const footerHtml = template.footer_html ?? "";
    const showPageNumbers = template.show_page_numbers ?? false;

    const html = buildPrintDocumentHtml({
      title: template.label,
      htmlBody: template.html_body,
      css: template.css,
      headerHtml,
      footerHtml,
      showPageNumbers,
      paperSize,
      orientation,
      direction,
      lang: params.lang,
      context,
    });

    const baseName = sanitizeDownloadFilename(
      `${runtime.modelApiName}-${template.name}-${params.recordId.slice(0, 8)}`,
    );

    if (params.format === "html") {
      return { format: "html", html, filename: `${baseName}.html` };
    }

    const hf = buildChromiumHeaderFooterTemplates({
      headerHtml,
      footerHtml,
      showPageNumbers,
      direction,
      lang: params.lang,
      context,
    });

    const buffer = await this.pdfRenderer.renderPdf({
      html,
      paperSize,
      orientation,
      ...(hf.displayHeaderFooter
        ? {
            displayHeaderFooter: true,
            headerTemplate: hf.headerTemplate,
            footerTemplate: hf.footerTemplate,
            margin: {
              top: hf.marginTop,
              bottom: hf.marginBottom,
              left: "0mm",
              right: "0mm",
            },
          }
        : {}),
    });

    return { format: "pdf", buffer, filename: `${baseName}.pdf` };
  }

  async renderUnsavedPreviewHtml(
    input: PreviewPrintTemplateInput,
    user: AuthUser,
    companyId: string | null,
  ): Promise<{ html: string }> {
    const runtime = await this.runtimeCache.getById(this.db, input.modelId);
    if (!runtime) {
      throw new PrintTemplateError("MODEL_NOT_FOUND", `Model "${input.modelId}" not found`, 404);
    }

    await this.permissions.assertPermission(user, runtime.modelId, "read");

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const record = await this.loadExpandedRecordForPrint({
      runtime,
      recordId: input.recordId,
      companyId,
      user,
    });

    let company: { id: string; code: string; name: string } | null = null;
    if (companyId) {
      const companyRow = await this.db
        .selectFrom("_sys_companies")
        .select(["id", "code", "name"])
        .where("id", "=", companyId)
        .executeTakeFirst();
      if (companyRow) {
        company = {
          id: companyRow.id,
          code: companyRow.code,
          name: companyRow.name,
        };
      }
    }

    const lang = input.lang === "ar" ? "ar" : "en";
    const context: Record<string, unknown> = {
      record,
      company: company ?? { id: "", code: "", name: "" },
      model: { apiName: runtime.modelApiName },
      app: { apiName: runtime.appApiName },
      lang,
    };

    const html = buildPrintDocumentHtml({
      title: `${runtime.modelApiName} Preview`,
      htmlBody: input.htmlBody,
      css: input.css,
      headerHtml: input.headerHtml ?? "",
      footerHtml: input.footerHtml ?? "",
      showPageNumbers: input.showPageNumbers ?? false,
      paperSize: input.paperSize,
      orientation: input.orientation,
      direction: input.direction,
      lang,
      context,
    });

    return { html };
  }

  async renderBatchRecords(params: {
    app: string;
    model: string;
    recordIds: readonly string[];
    templateName: string;
    lang: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<{ format: "pdf"; buffer: Buffer; filename: string }> {
    if (params.recordIds.length === 0 || params.recordIds.length > PRINT_BATCH_MAX_RECORDS) {
      throw new DataError(
        "VALIDATION_FAILED",
        `Batch print supports between 1 and ${PRINT_BATCH_MAX_RECORDS} records per request`,
      );
    }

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

    const template = await this.db
      .selectFrom("_sys_print_templates")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("name", "=", params.templateName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!template) {
      throw new PrintTemplateError(
        "PRINT_TEMPLATE_NOT_FOUND",
        `Print template "${params.templateName}" not found`,
      );
    }

    let company: { id: string; code: string; name: string } | null = null;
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

    const contexts: Record<string, unknown>[] = [];
    for (const recordId of params.recordIds) {
      const record = await this.loadExpandedRecordForPrint({
        runtime,
        recordId,
        companyId: params.companyId,
        user: params.user,
      });
      contexts.push({
        record,
        company: company ?? { id: "", code: "", name: "" },
        model: { apiName: runtime.modelApiName },
        app: { apiName: runtime.appApiName },
        lang: params.lang === "ar" ? "ar" : "en",
      });
    }

    const paperSize = template.paper_size as PrintPaperSize;
    const orientation = template.orientation as PrintOrientation;
    const direction = template.direction as PrintDirection;
    const headerHtml = template.header_html ?? "";
    const footerHtml = template.footer_html ?? "";
    const showPageNumbers = template.show_page_numbers ?? false;

    const html = buildBatchPrintDocumentHtml({
      title: `${template.label} (${contexts.length})`,
      htmlBody: template.html_body,
      css: template.css,
      headerHtml,
      footerHtml,
      showPageNumbers,
      paperSize,
      orientation,
      direction,
      lang: params.lang,
      contexts,
    });

    const hf = buildChromiumHeaderFooterTemplates({
      headerHtml,
      footerHtml,
      showPageNumbers,
      direction,
      lang: params.lang,
      context: contexts[0] ?? {
        company: company ?? { id: "", code: "", name: "" },
        lang: params.lang === "ar" ? "ar" : "en",
      },
    });

    const buffer = await this.pdfRenderer.renderPdf({
      html,
      paperSize,
      orientation,
      timeoutMs: 30_000,
      ...(hf.displayHeaderFooter
        ? {
            displayHeaderFooter: true,
            headerTemplate: hf.headerTemplate,
            footerTemplate: hf.footerTemplate,
            margin: {
              top: hf.marginTop,
              bottom: hf.marginBottom,
              left: "0mm",
              right: "0mm",
            },
          }
        : {}),
    });

    const baseName = sanitizeDownloadFilename(
      `${runtime.modelApiName}-${template.name}-batch-${contexts.length}`,
    );
    return { format: "pdf", buffer, filename: `${baseName}.pdf` };
  }
}
