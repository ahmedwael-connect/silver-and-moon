import { z } from "zod";
import { isSafeRelativeAppPath } from "./actions.js";

export const NOTIFICATION_VARIANTS = ["info", "success", "warning", "error"] as const;

export type NotificationVariant = (typeof NOTIFICATION_VARIANTS)[number];

export const NotificationVariantSchema = z.enum(NOTIFICATION_VARIANTS);

export const NotificationDtoSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().min(1),
  companyId: z.string().uuid().nullable(),
  title: z.string().min(1),
  body: z.string(),
  variant: NotificationVariantSchema,
  linkPath: z.string().nullable(),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});

export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const NotificationListResponseSchema = z.object({
  notifications: z.array(NotificationDtoSchema),
  unreadCount: z.number().int().nonnegative(),
});

export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;

export const UnreadCountResponseSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});

export type UnreadCountResponse = z.infer<typeof UnreadCountResponseSchema>;

export const MarkReadResponseSchema = z.object({
  notification: NotificationDtoSchema,
});

export type MarkReadResponse = z.infer<typeof MarkReadResponseSchema>;

export const MarkAllReadResponseSchema = z.object({
  updatedCount: z.number().int().nonnegative(),
});

export type MarkAllReadResponse = z.infer<typeof MarkAllReadResponseSchema>;

export const SmtpStatusDtoSchema = z.object({
  configured: z.boolean(),
  host: z.string().nullable(),
  port: z.number().int().positive().nullable(),
  secure: z.boolean(),
  from: z.string().min(1),
});

export type SmtpStatusDto = z.infer<typeof SmtpStatusDtoSchema>;

export const SendTestEmailInputSchema = z.object({
  to: z.string().trim().email(),
  subject: z.string().trim().min(1).max(200).optional(),
  text: z.string().trim().min(1).max(4000).optional(),
});

export type SendTestEmailInput = z.infer<typeof SendTestEmailInputSchema>;

export const SendTestEmailResponseSchema = z.object({
  jobId: z.string().uuid().nullable(),
  delivered: z.boolean(),
  mode: z.enum(["smtp", "capture"]),
  messageId: z.string().nullable(),
});

export type SendTestEmailResponse = z.infer<typeof SendTestEmailResponseSchema>;

export const SafeNotificationLinkSchema = z.string().min(1).max(500).refine(isSafeRelativeAppPath, {
  message: "Notification linkPath must be a safe relative path starting with /",
});
