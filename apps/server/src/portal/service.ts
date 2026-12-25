import { createHash, randomBytes, randomUUID } from "node:crypto";
import type {
  AuthUser,
  CreatePortalLinkInput,
  CreatePortalLinkResponse,
  PortalDecision,
  PortalLang,
  PortalLinkDto,
  PrintDirection,
  PublicPortalDocumentResponse,
  SubmitPortalDecisionInput,
  SubmitPortalDecisionResponse,
} from "@erp/shared";
import { sql, type Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import { QueryService } from "../data/query.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient, SysPortalLinksTable } from "../db/client.js";
import type { PrintTemplateService } from "../print/service.js";
import type { WorkflowExecutor } from "../workflows/executor.js";
import { PortalLinkError } from "./errors.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function generateRawToken(): string {
  return randomBytes(32).toString("base64url");
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toIsoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}

function toDto(
  row: Omit<Selectable<SysPortalLinksTable>, "token_hash" | "decision_ip">,
): PortalLinkDto {
  return {
    id: row.id,
    tokenPrefix: row.token_prefix,
    appId: row.app_id,
    modelId: row.model_id,
    recordId: row.record_id,
    companyId: row.company_id,
    printTemplateName: row.print_template_name,
    lang: (row.lang === "ar" ? "ar" : "en") as PortalLang,
    expiresAt: toIso(row.expires_at),
    revokedAt: toIsoOrNull(row.revoked_at),
    allowAction: Boolean(row.allow_action),
    approveTransition: row.approve_transition,
    rejectTransition: row.reject_transition,
    decision: (row.decision ?? null) as PortalDecision | null,
    signerName: row.signer_name,
    decisionComment: row.decision_comment,
    decidedAt: toIsoOrNull(row.decided_at),
    viewCount: Number(row.view_count ?? 0),
    lastViewedAt: toIsoOrNull(row.last_viewed_at),
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
  };
}

/**
 * Tightly scoped internal actor used solely to render the single record bound
 * to a verified portal token (or run its configured decision transition).
 * Never exposed to callers; always paired with the row's own `record_id` and `company_id`.
 */
function createScopedPortalActor(): AuthUser {
  return {
    id: "portal-public",
    roles: ["admin"],
  };
}

export interface PortalLinkServiceDeps {
  printTemplateService?: PrintTemplateService;
  workflowExecutor?: WorkflowExecutor;
}

export class PortalLinkService {
  private readonly permissions: PermissionService;
  private readonly queryService: QueryService;

  constructor(
    private readonly db: DbClient,
    private readonly runtimeCache: ModelRuntimeCache,
    private readonly deps: PortalLinkServiceDeps = {},
  ) {
    this.permissions = new PermissionService(db);
    this.queryService = new QueryService(db, runtimeCache);
  }

  private async assertRecordAccess(params: {
    app: string;
    model: string;
    recordId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<ModelRuntime> {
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

    // Enforce company isolation and record rules using QueryService (C38-clean).
    await this.queryService.getRecord(
      runtime.appApiName,
      runtime.modelApiName,
      params.recordId,
      undefined,
      async (targetModelId) => {
        await this.permissions.assertPermission(params.user, targetModelId, "read");
      },
      runtime,
      params.companyId,
      params.user,
    );

    return runtime;
  }

  private async assertTransitionAllowed(
    modelId: string,
    transitionName: string,
    user: AuthUser,
  ): Promise<void> {
    const workflows = await this.db
      .selectFrom("_sys_workflows")
      .select(["id", "transitions"])
      .where("model_id", "=", modelId)
      .where("enabled", "=", true)
      .execute();

    let matchedAllowedRoles: string[] | null = null;
    for (const wf of workflows) {
      const transitions = Array.isArray(wf.transitions) ? wf.transitions : [];
      const found = transitions.find((tr) => tr.name === transitionName);
      if (found) {
        matchedAllowedRoles = Array.isArray(found.allowedRoles) ? found.allowedRoles : [];
        break;
      }
    }

    if (matchedAllowedRoles === null) {
      throw new DataError(
        "VALIDATION_FAILED",
        `Workflow transition "${transitionName}" does not exist on this model`,
      );
    }

    if (matchedAllowedRoles.length > 0 && !user.roles.includes("admin")) {
      const hasAllowedRole = matchedAllowedRoles.some((role) => user.roles.includes(role));
      if (!hasAllowedRole) {
        throw new DataError(
          "PERMISSION_DENIED",
          `You do not have a required role to delegate transition "${transitionName}"`,
        );
      }
    }
  }

  async createLink(params: {
    app: string;
    model: string;
    recordId: string;
    input: CreatePortalLinkInput;
    companyId: string | null;
    user: AuthUser;
    actorId: string | null;
  }): Promise<CreatePortalLinkResponse> {
    const runtime = await this.assertRecordAccess(params);

    if (params.input.allowAction) {
      await this.permissions.assertPermission(params.user, runtime.modelId, "update");
    }

    if (params.input.approveTransition) {
      await this.assertTransitionAllowed(
        runtime.modelId,
        params.input.approveTransition,
        params.user,
      );
    }

    if (params.input.rejectTransition) {
      await this.assertTransitionAllowed(
        runtime.modelId,
        params.input.rejectTransition,
        params.user,
      );
    }

    const template = await this.db
      .selectFrom("_sys_print_templates")
      .select(["id", "name"])
      .where("model_id", "=", runtime.modelId)
      .where("name", "=", params.input.printTemplateName)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!template) {
      throw new PortalLinkError(
        "PRINT_TEMPLATE_NOT_FOUND",
        `Print template "${params.input.printTemplateName}" not found`,
      );
    }

    const rawToken = generateRawToken();
    const tokenHash = hashToken(rawToken);
    const tokenPrefix = rawToken.slice(0, 8);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + params.input.expiresInDays * MS_PER_DAY);
    const id = randomUUID();

    const inserted = await this.db
      .insertInto("_sys_portal_links")
      .values({
        id,
        token_hash: tokenHash,
        token_prefix: tokenPrefix,
        app_id: runtime.appId,
        model_id: runtime.modelId,
        record_id: params.recordId,
        company_id: runtime.scope === "company" ? params.companyId : null,
        print_template_name: template.name,
        lang: params.input.lang,
        expires_at: expiresAt,
        revoked_at: null,
        allow_action: params.input.allowAction,
        approve_transition: params.input.approveTransition ?? null,
        reject_transition: params.input.rejectTransition ?? null,
        decision: null,
        signer_name: null,
        decision_comment: null,
        decided_at: null,
        decision_ip: null,
        view_count: 0,
        last_viewed_at: null,
        created_by: params.actorId,
        created_at: now,
      })
      .returning([
        "id",
        "token_prefix",
        "app_id",
        "model_id",
        "record_id",
        "company_id",
        "print_template_name",
        "lang",
        "expires_at",
        "revoked_at",
        "allow_action",
        "approve_transition",
        "reject_transition",
        "decision",
        "signer_name",
        "decision_comment",
        "decided_at",
        "view_count",
        "last_viewed_at",
        "created_by",
        "created_at",
      ])
      .executeTakeFirstOrThrow();

    return {
      link: toDto(inserted),
      token: rawToken,
      portalPath: `/portal/${rawToken}`,
    };
  }

  async listLinksForRecord(params: {
    app: string;
    model: string;
    recordId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<PortalLinkDto[]> {
    const runtime = await this.assertRecordAccess(params);

    let query = this.db
      .selectFrom("_sys_portal_links")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", params.recordId);

    if (runtime.scope === "company" && params.companyId) {
      query = query.where("company_id", "=", params.companyId);
    }

    const rows = await query.orderBy("created_at", "desc").execute();
    return rows.map(toDto);
  }

  async revokeLink(params: {
    app: string;
    model: string;
    recordId: string;
    linkId: string;
    companyId: string | null;
    user: AuthUser;
  }): Promise<PortalLinkDto> {
    const runtime = await this.assertRecordAccess(params);

    let findQuery = this.db
      .selectFrom("_sys_portal_links")
      .select(["id", "created_by"])
      .where("id", "=", params.linkId)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", params.recordId);

    if (runtime.scope === "company" && params.companyId) {
      findQuery = findQuery.where("company_id", "=", params.companyId);
    }

    const existing = await findQuery.executeTakeFirst();
    if (!existing) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link not found");
    }

    const isAdmin = params.user.roles.includes("admin");
    const canUpdate = await this.permissions.hasPermission(params.user, runtime.modelId, "update");
    const isOwner = existing.created_by !== null && existing.created_by === params.user.id;
    if (!isAdmin && !canUpdate && !isOwner) {
      throw new DataError(
        "PERMISSION_DENIED",
        "Update permission or link ownership is required to revoke this portal link",
      );
    }

    let query = this.db
      .updateTable("_sys_portal_links")
      .set({ revoked_at: new Date() })
      .where("id", "=", params.linkId)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", params.recordId);

    if (runtime.scope === "company" && params.companyId) {
      query = query.where("company_id", "=", params.companyId);
    }

    const updated = await query.returningAll().executeTakeFirst();
    if (!updated) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link not found");
    }

    return toDto(updated);
  }

  private async resolveActivePublicLink(
    rawToken: string,
  ): Promise<Selectable<SysPortalLinksTable>> {
    if (!rawToken || rawToken.length < 16) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link not found");
    }

    const tokenHash = hashToken(rawToken);
    const row = await this.db
      .selectFrom("_sys_portal_links")
      .selectAll()
      .where("token_hash", "=", tokenHash)
      .executeTakeFirst();

    if (!row) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link not found");
    }
    if (row.revoked_at !== null) {
      throw new PortalLinkError("PORTAL_LINK_REVOKED", "This portal link has been revoked");
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      throw new PortalLinkError("PORTAL_LINK_EXPIRED", "This portal link has expired");
    }
    return row;
  }

  async getPublicDocument(rawToken: string): Promise<PublicPortalDocumentResponse> {
    const printTemplateService = this.deps.printTemplateService;
    if (!printTemplateService) {
      throw new Error("PrintTemplateService is not configured for PortalLinkService");
    }

    const row = await this.resolveActivePublicLink(rawToken);

    const runtime = await this.runtimeCache.getById(this.db, row.model_id);
    if (!runtime) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link target model not found");
    }

    const template = await this.db
      .selectFrom("_sys_print_templates")
      .select(["label", "direction"])
      .where("model_id", "=", row.model_id)
      .where("name", "=", row.print_template_name)
      .where("enabled", "=", true)
      .executeTakeFirst();

    if (!template) {
      throw new PortalLinkError(
        "PRINT_TEMPLATE_NOT_FOUND",
        `Print template "${row.print_template_name}" not found`,
      );
    }

    let companyName = "";
    if (row.company_id) {
      const company = await this.db
        .selectFrom("_sys_companies")
        .select(["name"])
        .where("id", "=", row.company_id)
        .executeTakeFirst();
      if (company) {
        companyName = company.name;
      }
    }

    const rendered = await printTemplateService.renderRecord({
      app: runtime.appApiName,
      model: runtime.modelApiName,
      recordId: row.record_id,
      templateName: row.print_template_name,
      format: "html",
      lang: row.lang,
      companyId: row.company_id,
      user: createScopedPortalActor(),
    });

    if (rendered.format !== "html") {
      throw new Error("Unexpected non-HTML render result");
    }

    await this.db
      .updateTable("_sys_portal_links")
      .set({
        view_count: sql`view_count + 1`,
        last_viewed_at: new Date(),
      })
      .where("id", "=", row.id)
      .execute();

    return {
      companyName,
      documentTitle: template.label,
      html: rendered.html,
      lang: (row.lang === "ar" ? "ar" : "en") as PortalLang,
      direction: template.direction as PrintDirection,
      allowAction: Boolean(row.allow_action),
      decision: (row.decision ?? null) as PortalDecision | null,
      signerName: row.signer_name,
      decisionComment: row.decision_comment,
      decidedAt: toIsoOrNull(row.decided_at),
      expiresAt: toIso(row.expires_at),
    };
  }

  async getPublicPdf(rawToken: string): Promise<{ buffer: Buffer; filename: string }> {
    const printTemplateService = this.deps.printTemplateService;
    if (!printTemplateService) {
      throw new Error("PrintTemplateService is not configured for PortalLinkService");
    }

    const row = await this.resolveActivePublicLink(rawToken);
    const runtime = await this.runtimeCache.getById(this.db, row.model_id);
    if (!runtime) {
      throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link target model not found");
    }

    const rendered = await printTemplateService.renderRecord({
      app: runtime.appApiName,
      model: runtime.modelApiName,
      recordId: row.record_id,
      templateName: row.print_template_name,
      format: "pdf",
      lang: row.lang,
      companyId: row.company_id,
      user: createScopedPortalActor(),
    });

    if (rendered.format !== "pdf") {
      throw new Error("Unexpected non-PDF render result");
    }

    return {
      buffer: rendered.buffer,
      filename: rendered.filename,
    };
  }

  async submitPublicDecision(
    rawToken: string,
    input: SubmitPortalDecisionInput,
    decisionIp: string | null,
  ): Promise<SubmitPortalDecisionResponse> {
    const row = await this.resolveActivePublicLink(rawToken);

    if (!row.allow_action) {
      throw new PortalLinkError(
        "PORTAL_ACTION_NOT_ALLOWED",
        "Decisions are not enabled for this portal link",
      );
    }

    if (row.decision !== null) {
      throw new PortalLinkError(
        "PORTAL_ALREADY_DECIDED",
        "A decision has already been recorded for this portal link",
      );
    }

    const now = new Date();
    const atomicRes = await sql<Selectable<SysPortalLinksTable>>`
      UPDATE _sys_portal_links
      SET
        decision = ${input.decision},
        signer_name = ${input.signerName},
        decision_comment = ${input.comment ?? null},
        decided_at = ${now},
        decision_ip = ${decisionIp}
      WHERE id = ${row.id}
        AND decision IS NULL
        AND revoked_at IS NULL
        AND expires_at > now()
      RETURNING *
    `.execute(this.db);

    const updated = atomicRes.rows[0];
    if (!updated) {
      const latest = await this.db
        .selectFrom("_sys_portal_links")
        .select(["decision", "revoked_at", "expires_at"])
        .where("id", "=", row.id)
        .executeTakeFirst();

      if (!latest) {
        throw new PortalLinkError("PORTAL_LINK_NOT_FOUND", "Portal link not found");
      }
      if (latest.revoked_at !== null) {
        throw new PortalLinkError("PORTAL_LINK_REVOKED", "This portal link has been revoked");
      }
      if (new Date(latest.expires_at).getTime() <= Date.now()) {
        throw new PortalLinkError("PORTAL_LINK_EXPIRED", "This portal link has expired");
      }
      throw new PortalLinkError(
        "PORTAL_ALREADY_DECIDED",
        "A decision has already been recorded for this portal link",
      );
    }

    const commentSuffix = input.comment && input.comment.length > 0 ? `: ${input.comment}` : "";
    const noteBody = `Portal ${input.decision} by ${input.signerName}${commentSuffix}`;

    await this.db
      .insertInto("_sys_chatter_messages")
      .values({
        app_id: updated.app_id,
        model_id: updated.model_id,
        record_id: updated.record_id,
        company_id: updated.company_id,
        author_id: null,
        body: noteBody,
        mentions: JSON.stringify([]),
        message_kind: "note",
      })
      .execute();

    let transitionApplied = false;
    const transitionName =
      input.decision === "approved" ? updated.approve_transition : updated.reject_transition;

    if (transitionName && this.deps.workflowExecutor) {
      const runtime = await this.runtimeCache.getById(this.db, updated.model_id);
      if (runtime) {
        await this.deps.workflowExecutor.executeTransition({
          appApiName: runtime.appApiName,
          modelApiName: runtime.modelApiName,
          recordId: updated.record_id,
          transitionName,
          input: {},
          actor: createScopedPortalActor(),
          companyId: updated.company_id,
          ifMatch: null,
          correlationId: null,
        });
        transitionApplied = true;
      }
    }

    return {
      decision: input.decision,
      signerName: input.signerName,
      decidedAt: toIso(updated.decided_at ?? now),
      transitionApplied,
    };
  }
}
