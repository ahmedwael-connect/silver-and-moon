import { createHash, randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  type AttachmentDto,
  type AuthUser,
  DEFAULT_ALLOWED_ATTACHMENT_MIMES,
  DEFAULT_ATTACHMENT_MAX_BYTES,
  validateUuid,
} from "@erp/shared";
import type { Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { RecordService } from "../data/service.js";
import type { DbClient, SysAttachmentsTable } from "../db/client.js";
import { AttachmentError } from "./errors.js";
import { type MalwareScanner, NoopMalwareScanner } from "./scanner.js";
import type { AttachmentStorage } from "./storage.js";

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += input[i] ?? "";
    }
  }
  return out;
}

export function sanitizeFilename(raw: string): string {
  const normalized = raw.replace(/\\/g, "/");
  const base = normalized.split("/").pop() ?? "";
  const cleaned = stripControlChars(base)
    .replace(/["'/\\]/g, "")
    .trim();
  if (cleaned.length === 0 || cleaned === "." || cleaned === "..") {
    return "file";
  }
  const truncated = cleaned.slice(0, 200).trim();
  if (truncated.length === 0 || truncated === "." || truncated === "..") {
    return "file";
  }
  return truncated;
}

function toDto(row: Selectable<SysAttachmentsTable>): AttachmentDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    recordId: row.record_id,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    uploadedBy: row.uploaded_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

function assertValidUuidOrThrow(id: string, label: string): void {
  const check = validateUuid(id);
  if (!check.ok) {
    throw new AttachmentError("INVALID_INPUT", `Invalid ${label} "${id}"`);
  }
}

export interface AttachmentServiceOptions {
  maxBytes?: number;
  allowedMimes?: readonly string[];
  scanner?: MalwareScanner;
  getDbName?: () => string | undefined;
  logError?: (err: unknown) => void;
}

export interface UploadAttachmentInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface DownloadAttachmentResult {
  attachment: AttachmentDto;
  stream: Readable;
}

export class AttachmentService {
  private readonly permissions: PermissionService;
  private readonly records: RecordService;
  private readonly maxBytes: number;
  private readonly allowedMimes: Set<string>;
  private readonly scanner: MalwareScanner;
  private readonly getDbName: (() => string | undefined) | undefined;

  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
    private readonly storage: AttachmentStorage,
    options: AttachmentServiceOptions = {},
  ) {
    this.permissions = new PermissionService(db);
    this.records = new RecordService(db, cache, options.logError);
    this.maxBytes = options.maxBytes ?? DEFAULT_ATTACHMENT_MAX_BYTES;
    this.allowedMimes = new Set(
      (options.allowedMimes ?? DEFAULT_ALLOWED_ATTACHMENT_MIMES).map((m) => m.trim().toLowerCase()),
    );
    this.scanner = options.scanner ?? new NoopMalwareScanner();
    this.getDbName = options.getDbName;
  }

  private async resolveModelAndRecord(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    companyId: string | null,
    authUser: AuthUser,
    requiredAction: "read" | "update" | readonly ("update" | "delete")[],
  ): Promise<{ runtime: ModelRuntime; record: Record<string, unknown> }> {
    assertValidUuidOrThrow(recordId, "record id");

    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    if (Array.isArray(requiredAction)) {
      await this.permissions.assertAnyPermission(authUser, runtime.modelId, requiredAction);
    } else {
      await this.permissions.assertPermission(
        authUser,
        runtime.modelId,
        requiredAction as "read" | "update",
      );
    }

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const record = await this.records.getRecord(
      appApiName,
      modelApiName,
      recordId,
      runtime,
      companyId,
    );

    return { runtime, record };
  }

  private async assertRecordMutable(
    runtime: ModelRuntime,
    recordId: string,
    record: Record<string, unknown>,
  ): Promise<void> {
    if (runtime.softDelete) {
      const archived = await this.db
        .selectFrom("_sys_record_archives")
        .select("record_id")
        .where("model_id", "=", runtime.modelId)
        .where("record_id", "=", recordId)
        .executeTakeFirst();
      if (archived) {
        throw new DataError(
          "RECORD_ARCHIVED",
          "Archived records cannot be modified; restore the record first",
        );
      }
    }

    if (runtime.workflow) {
      const currentState = String(record[runtime.workflow.fieldApiName] ?? "");
      if (runtime.workflow.lockedStates.includes(currentState)) {
        throw new DataError(
          "RECORD_STATE_LOCKED",
          `Record is in locked state "${currentState}" and cannot be modified`,
        );
      }
    }
  }

  async listAttachments(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    companyId: string | null,
    authUser: AuthUser,
  ): Promise<AttachmentDto[]> {
    const { runtime } = await this.resolveModelAndRecord(
      appApiName,
      modelApiName,
      recordId,
      companyId,
      authUser,
      "read",
    );

    let query = this.db
      .selectFrom("_sys_attachments")
      .selectAll()
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);

    if (runtime.scope === "company") {
      query = query.where("company_id", "=", companyId);
    }

    const rows = await query.orderBy("created_at", "desc").execute();
    return rows.map(toDto);
  }

  async uploadAttachment(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    companyId: string | null,
    authUser: AuthUser,
    input: UploadAttachmentInput,
  ): Promise<AttachmentDto> {
    const { runtime, record } = await this.resolveModelAndRecord(
      appApiName,
      modelApiName,
      recordId,
      companyId,
      authUser,
      "update",
    );
    await this.assertRecordMutable(runtime, recordId, record);

    const sizeBytes = input.buffer.byteLength;
    if (sizeBytes > this.maxBytes) {
      throw new AttachmentError(
        "ATTACHMENT_TOO_LARGE",
        `Attachment exceeds maximum allowed size of ${this.maxBytes} bytes`,
      );
    }

    const normalizedMime = (input.mimeType.split(";")[0] ?? "").trim().toLowerCase();
    if (!normalizedMime || !this.allowedMimes.has(normalizedMime)) {
      throw new AttachmentError(
        "ATTACHMENT_TYPE_NOT_ALLOWED",
        `Attachment MIME type "${normalizedMime || "unknown"}" is not allowed`,
      );
    }

    const safeFilename = sanitizeFilename(input.filename);
    const scanResult = await this.scanner.scan({
      buffer: input.buffer,
      filename: safeFilename,
      mimeType: normalizedMime,
    });
    if (!scanResult.clean) {
      throw new AttachmentError(
        "ATTACHMENT_SCAN_FAILED",
        scanResult.reason ?? "Attachment failed security scan",
      );
    }

    const sha256 = createHash("sha256").update(input.buffer).digest("hex");
    const attachmentId = randomUUID();
    const dbName = this.getDbName?.();
    const storageKey = await this.storage.put(
      {
        ...(dbName ? { dbName } : {}),
        appId: runtime.appId,
        modelId: runtime.modelId,
        attachmentId,
      },
      input.buffer,
      normalizedMime,
    );

    try {
      const inserted = await this.db
        .insertInto("_sys_attachments")
        .values({
          id: attachmentId,
          app_id: runtime.appId,
          model_id: runtime.modelId,
          record_id: recordId,
          company_id: runtime.scope === "company" ? companyId : null,
          filename: safeFilename,
          mime_type: normalizedMime,
          size_bytes: sizeBytes,
          sha256,
          storage_driver: this.storage.driver,
          storage_key: storageKey,
          uploaded_by: authUser.id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toDto(inserted);
    } catch (err) {
      await this.storage.delete(storageKey).catch(() => {});
      throw err;
    }
  }

  async downloadAttachment(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    attachmentId: string,
    companyId: string | null,
    authUser: AuthUser,
  ): Promise<DownloadAttachmentResult> {
    assertValidUuidOrThrow(attachmentId, "attachment id");
    const { runtime } = await this.resolveModelAndRecord(
      appApiName,
      modelApiName,
      recordId,
      companyId,
      authUser,
      "read",
    );

    let query = this.db
      .selectFrom("_sys_attachments")
      .selectAll()
      .where("id", "=", attachmentId)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);

    if (runtime.scope === "company") {
      query = query.where("company_id", "=", companyId);
    }

    const row = await query.executeTakeFirst();
    if (!row) {
      throw new AttachmentError("ATTACHMENT_NOT_FOUND", `Attachment "${attachmentId}" not found`);
    }

    let stream: Readable;
    try {
      stream = await this.storage.getStream(row.storage_key);
    } catch (err) {
      if (err instanceof AttachmentError && err.code === "ATTACHMENT_NOT_FOUND") {
        const segments = row.storage_key.split("/");
        if (segments.length === 4) {
          stream = await this.storage.getStream(segments.slice(1).join("/"));
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }
    return {
      attachment: toDto(row),
      stream,
    };
  }

  async deleteAttachment(
    appApiName: string,
    modelApiName: string,
    recordId: string,
    attachmentId: string,
    companyId: string | null,
    authUser: AuthUser,
  ): Promise<{ deleted: true; id: string }> {
    assertValidUuidOrThrow(attachmentId, "attachment id");
    const { runtime, record } = await this.resolveModelAndRecord(
      appApiName,
      modelApiName,
      recordId,
      companyId,
      authUser,
      ["update", "delete"],
    );
    await this.assertRecordMutable(runtime, recordId, record);

    let query = this.db
      .deleteFrom("_sys_attachments")
      .where("id", "=", attachmentId)
      .where("model_id", "=", runtime.modelId)
      .where("record_id", "=", recordId);

    if (runtime.scope === "company") {
      query = query.where("company_id", "=", companyId);
    }

    const deleted = await query.returning(["id", "storage_key"]).executeTakeFirst();
    if (!deleted) {
      throw new AttachmentError("ATTACHMENT_NOT_FOUND", `Attachment "${attachmentId}" not found`);
    }

    await this.storage.delete(deleted.storage_key);
    return { deleted: true, id: deleted.id };
  }
}
