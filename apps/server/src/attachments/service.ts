import { createHash, randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import {
  type AttachmentDto,
  type AuthUser,
  DEFAULT_ALLOWED_ATTACHMENT_MIMES,
  DEFAULT_ALLOWED_IMAGE_MIMES,
  DEFAULT_ATTACHMENT_MAX_BYTES,
  validateUuid,
} from "@erp/shared";
import type { Selectable } from "kysely";
import { DataError } from "../data/errors.js";
import { canReadField, canWriteField } from "../data/field-acl.js";
import { PermissionService } from "../data/permissions.js";
import type { ModelRuntime, ModelRuntimeCache } from "../data/runtime.js";
import { checkRecordMatchesRule, RecordService } from "../data/service.js";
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
    ...(row.field_api_name ? { fieldApiName: row.field_api_name } : {}),
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    uploadedBy: row.uploaded_by,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/**
 * Verifies leading magic bytes for common image and PDF MIME types so a renamed
 * executable or HTML payload cannot masquerade as an image/document.
 */
function matchesMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/png") {
    return (
      buffer.byteLength >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (mimeType === "image/jpeg") {
    return buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/gif") {
    if (buffer.byteLength < 6) return false;
    const header = buffer.subarray(0, 6).toString("ascii");
    return header === "GIF87a" || header === "GIF89a";
  }
  if (mimeType === "image/webp") {
    return (
      buffer.byteLength >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mimeType === "application/pdf") {
    return buffer.byteLength >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return true;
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

    const ruleAction: "read" | "update" | "delete" = Array.isArray(requiredAction)
      ? requiredAction[0]
      : requiredAction;
    const allowed = await checkRecordMatchesRule(
      this.db,
      runtime,
      recordId,
      authUser,
      ruleAction,
      companyId,
    );
    if (!allowed) {
      throw new DataError("RECORD_NOT_FOUND", `Record "${recordId}" not found`);
    }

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

  async readAttachmentBufferForRecord(params: {
    attachmentId: string;
    modelId: string;
    recordId: string;
    companyId: string | null;
  }): Promise<{ filename: string; contentType: string; buffer: Buffer } | null> {
    try {
      assertValidUuidOrThrow(params.attachmentId, "attachment id");
    } catch {
      return null;
    }
    let query = this.db
      .selectFrom("_sys_attachments")
      .select(["id", "filename", "mime_type", "storage_key"])
      .where("id", "=", params.attachmentId)
      .where("model_id", "=", params.modelId)
      .where("record_id", "=", params.recordId);

    if (params.companyId !== null) {
      query = query.where("company_id", "=", params.companyId);
    }

    const row = await query.executeTakeFirst();
    if (!row) {
      return null;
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
          return null;
        }
      } else {
        throw err;
      }
    }

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
    }
    return {
      filename: row.filename,
      contentType: row.mime_type,
      buffer: Buffer.concat(chunks),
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

  async uploadFieldAttachment(
    appApiName: string,
    modelApiName: string,
    fieldApiName: string,
    companyId: string | null,
    authUser: AuthUser,
    input: UploadAttachmentInput,
  ): Promise<AttachmentDto> {
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    await this.permissions.assertAnyPermission(authUser, runtime.modelId, ["create", "update"]);

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    const field = runtime.fields.find((f) => f.apiName === fieldApiName);
    if (!field || (field.type !== "image" && field.type !== "file")) {
      throw new AttachmentError(
        "INVALID_INPUT",
        `Field "${fieldApiName}" is not an image or file field on "${appApiName}.${modelApiName}"`,
      );
    }

    if (!canWriteField(authUser, field)) {
      throw new DataError(
        "PERMISSION_DENIED",
        `You do not have write permission for field "${fieldApiName}"`,
      );
    }

    const configuredMax =
      typeof field.config.maxSizeBytes === "number" && field.config.maxSizeBytes > 0
        ? field.config.maxSizeBytes
        : this.maxBytes;
    const effectiveMaxBytes = Math.min(configuredMax, this.maxBytes);
    const sizeBytes = input.buffer.byteLength;
    if (sizeBytes > effectiveMaxBytes) {
      throw new AttachmentError(
        "ATTACHMENT_TOO_LARGE",
        `File exceeds maximum allowed size of ${effectiveMaxBytes} bytes`,
      );
    }

    const normalizedMime = (input.mimeType.split(";")[0] ?? "").trim().toLowerCase();
    if (!normalizedMime) {
      throw new AttachmentError("ATTACHMENT_TYPE_NOT_ALLOWED", "File MIME type is required");
    }

    const configuredMimes = Array.isArray(field.config.allowedMimeTypes)
      ? field.config.allowedMimeTypes
          .filter((m): m is string => typeof m === "string")
          .map((m) => m.trim().toLowerCase())
          .filter(Boolean)
      : null;

    if (field.type === "image") {
      if (!normalizedMime.startsWith("image/")) {
        throw new AttachmentError(
          "ATTACHMENT_TYPE_NOT_ALLOWED",
          `Image field "${fieldApiName}" requires an image/* MIME type (got "${normalizedMime}")`,
        );
      }
      const serverAllowedImages = new Set<string>(
        [...DEFAULT_ALLOWED_IMAGE_MIMES].filter((m) => this.allowedMimes.has(m)),
      );
      const allowedImageSet = new Set<string>(
        configuredMimes && configuredMimes.length > 0
          ? configuredMimes.filter((m) => serverAllowedImages.has(m))
          : serverAllowedImages,
      );
      if (!allowedImageSet.has(normalizedMime)) {
        throw new AttachmentError(
          "ATTACHMENT_TYPE_NOT_ALLOWED",
          `Image MIME type "${normalizedMime}" is not allowed for field "${fieldApiName}"`,
        );
      }
    } else {
      const allowedFileSet = new Set<string>(
        configuredMimes && configuredMimes.length > 0
          ? configuredMimes.filter((m) => this.allowedMimes.has(m))
          : this.allowedMimes,
      );
      if (!allowedFileSet.has(normalizedMime)) {
        throw new AttachmentError(
          "ATTACHMENT_TYPE_NOT_ALLOWED",
          `File MIME type "${normalizedMime}" is not allowed for field "${fieldApiName}"`,
        );
      }
    }

    if (!matchesMagicBytes(input.buffer, normalizedMime)) {
      throw new AttachmentError(
        "ATTACHMENT_TYPE_NOT_ALLOWED",
        `File content does not match declared MIME type "${normalizedMime}"`,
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
          record_id: null,
          field_api_name: fieldApiName,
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

  async downloadFieldAttachment(
    appApiName: string,
    modelApiName: string,
    attachmentId: string,
    companyId: string | null,
    authUser: AuthUser,
  ): Promise<DownloadAttachmentResult> {
    assertValidUuidOrThrow(attachmentId, "attachment id");
    const runtime = await this.cache.resolveByApiName(this.db, appApiName, modelApiName);
    if (!runtime) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${appApiName}.${modelApiName}" not found`);
    }

    await this.permissions.assertPermission(authUser, runtime.modelId, "read");

    if (runtime.scope === "company" && !companyId) {
      throw new DataError(
        "NO_COMPANY_ACCESS",
        "An active company membership is required to access this model",
      );
    }

    let query = this.db
      .selectFrom("_sys_attachments")
      .selectAll()
      .where("id", "=", attachmentId)
      .where("model_id", "=", runtime.modelId)
      .where("field_api_name", "is not", null);

    if (runtime.scope === "company") {
      query = query.where("company_id", "=", companyId);
    }

    const row = await query.executeTakeFirst();
    if (!row || !row.field_api_name) {
      throw new AttachmentError("ATTACHMENT_NOT_FOUND", `Attachment "${attachmentId}" not found`);
    }

    const field = runtime.fields.find((f) => f.apiName === row.field_api_name);
    if (field && !canReadField(authUser, field)) {
      throw new DataError(
        "PERMISSION_DENIED",
        `You do not have read permission for field "${row.field_api_name}"`,
      );
    }

    if (row.record_id) {
      const allowed = await checkRecordMatchesRule(
        this.db,
        runtime,
        row.record_id,
        authUser,
        "read",
        companyId,
      );
      if (!allowed) {
        throw new AttachmentError("ATTACHMENT_NOT_FOUND", `Attachment "${attachmentId}" not found`);
      }
    }

    const stream = await this.storage.getStream(row.storage_key);
    return {
      attachment: toDto(row),
      stream,
    };
  }
}
