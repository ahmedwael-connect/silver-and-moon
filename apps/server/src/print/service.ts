import { randomUUID } from "node:crypto";
import {
  buildPrintDocumentHtml,
  type AuthUser,
  type CreatePrintTemplateInput,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
  type PrintTemplateDto,
  type UpdatePrintTemplateInput,
} from "@erp/shared";
import type { Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { canReadField } from "../data/field-acl.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient, SysPrintTemplatesTable } from "../db/client.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { PrintTemplateError } from "./errors.js";
import type { PdfRenderer } from "./pdf.js";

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

    const readableM2OFields: string[] = [];
    for (const f of runtime.fields) {
      if (f.type !== "many_to_one" || !f.relation) continue;
      if (!canReadField(params.user, f)) continue;
      const canReadTarget = await this.permissions.hasPermission(
        params.user,
        f.relation.targetModelId,
        "read",
      );
      if (canReadTarget) {
        readableM2OFields.push(f.apiName);
      }
    }

    const record = await this.queryService.getRecord(
      params.app,
      params.model,
      params.recordId,
      readableM2OFields.length > 0 ? { expand: readableM2OFields.join(",") } : undefined,
      async (targetModelId) => {
        await this.permissions.assertPermission(params.user, targetModelId, "read");
      },
      runtime,
      params.companyId,
      params.user,
    );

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

    const html = buildPrintDocumentHtml({
      title: template.label,
      htmlBody: template.html_body,
      css: template.css,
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

    const buffer = await this.pdfRenderer.renderPdf({
      html,
      paperSize,
      orientation,
    });

    return { format: "pdf", buffer, filename: `${baseName}.pdf` };
  }
}
