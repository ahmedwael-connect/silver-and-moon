import { z } from "zod";

export const DEFAULT_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

export const DEFAULT_ALLOWED_ATTACHMENT_MIMES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/msword",
  "application/vnd.ms-excel",
] as const;

export const DEFAULT_ALLOWED_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export const AttachmentDtoSchema = z.object({
  id: z.string().uuid(),
  appId: z.string().min(1),
  modelId: z.string().min(1),
  recordId: z.string().uuid().nullable(),
  fieldApiName: z.string().nullable().optional(),
  filename: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string().min(1),
  uploadedBy: z.string().nullable(),
  createdAt: z.string().min(1),
});
export type AttachmentDto = z.infer<typeof AttachmentDtoSchema>;

export const AttachmentListResponseSchema = z.object({
  data: z.array(AttachmentDtoSchema),
});
export type AttachmentListResponse = z.infer<typeof AttachmentListResponseSchema>;
