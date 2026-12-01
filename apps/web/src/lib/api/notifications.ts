import {
  type MarkAllReadResponse,
  MarkAllReadResponseSchema,
  type MarkReadResponse,
  MarkReadResponseSchema,
  type NotificationListResponse,
  NotificationListResponseSchema,
  type SendTestEmailInput,
  type SendTestEmailResponse,
  SendTestEmailResponseSchema,
  type SmtpStatusDto,
  SmtpStatusDtoSchema,
  type UnreadCountResponse,
  UnreadCountResponseSchema,
} from "@erp/shared";
import { apiRequest } from "./client";

export interface ListMyNotificationsParams {
  limit?: number;
  unreadOnly?: boolean;
}

export async function listMyNotifications(
  params?: ListMyNotificationsParams,
  signal?: AbortSignal,
): Promise<NotificationListResponse> {
  const qs = new URLSearchParams();
  if (params?.limit !== undefined) qs.set("limit", String(params.limit));
  if (params?.unreadOnly !== undefined) qs.set("unreadOnly", String(params.unreadOnly));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";

  return apiRequest<NotificationListResponse>(`/me/notifications${suffix}`, {
    schema: NotificationListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function fetchUnreadNotificationCount(
  signal?: AbortSignal,
): Promise<UnreadCountResponse> {
  return apiRequest<UnreadCountResponse>("/me/notifications/unread-count", {
    schema: UnreadCountResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function markNotificationRead(notificationId: string): Promise<MarkReadResponse> {
  return apiRequest<MarkReadResponse>(
    `/me/notifications/${encodeURIComponent(notificationId)}/read`,
    {
      method: "POST",
      schema: MarkReadResponseSchema,
    },
  );
}

export async function markAllNotificationsRead(): Promise<MarkAllReadResponse> {
  return apiRequest<MarkAllReadResponse>("/me/notifications/read-all", {
    method: "POST",
    schema: MarkAllReadResponseSchema,
  });
}

export async function fetchSmtpStatus(signal?: AbortSignal): Promise<SmtpStatusDto> {
  return apiRequest<SmtpStatusDto>("/admin/notifications/status", {
    schema: SmtpStatusDtoSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function sendTestEmail(input: SendTestEmailInput): Promise<SendTestEmailResponse> {
  return apiRequest<SendTestEmailResponse>("/admin/notifications/test-email", {
    method: "POST",
    body: input,
    schema: SendTestEmailResponseSchema,
  });
}
