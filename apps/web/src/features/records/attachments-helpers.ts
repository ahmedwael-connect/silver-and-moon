import { DEFAULT_ALLOWED_ATTACHMENT_MIMES, DEFAULT_ATTACHMENT_MAX_BYTES } from "@erp/shared";

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export type AttachmentValidationResult =
  { ok: true } | { ok: false; code: "ATTACHMENT_TOO_LARGE" | "ATTACHMENT_TYPE_NOT_ALLOWED" };

export function validateAttachmentFile(
  file: { size: number; type: string },
  options?: { maxBytes?: number; allowedMimes?: readonly string[] },
): AttachmentValidationResult {
  const maxBytes = options?.maxBytes ?? DEFAULT_ATTACHMENT_MAX_BYTES;
  if (file.size > maxBytes) {
    return { ok: false, code: "ATTACHMENT_TOO_LARGE" };
  }
  const allowed = new Set(
    (options?.allowedMimes ?? DEFAULT_ALLOWED_ATTACHMENT_MIMES).map((m) => m.trim().toLowerCase()),
  );
  const normalizedMime = (file.type.split(";")[0] ?? "").trim().toLowerCase();
  if (!normalizedMime || !allowed.has(normalizedMime)) {
    return { ok: false, code: "ATTACHMENT_TYPE_NOT_ALLOWED" };
  }
  return { ok: true };
}

export function buildAttachmentDownloadUrl(params: {
  app: string;
  model: string;
  recordId: string;
  attachmentId: string;
}): string {
  return `/data/${encodeURIComponent(params.app)}/${encodeURIComponent(params.model)}/${encodeURIComponent(params.recordId)}/attachments/${encodeURIComponent(params.attachmentId)}/download`;
}

export function canMutateAttachments(params: {
  canUpdate: boolean;
  isArchived: boolean;
  isLocked: boolean;
}): boolean {
  return params.canUpdate && !params.isArchived && !params.isLocked;
}
