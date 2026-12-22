import {
  type ChangeOwnPasswordInput,
  type MyOpenActivityListResponse,
  MyOpenActivityListResponseSchema,
  type UserSessionListResponse,
  UserSessionListResponseSchema,
} from "@erp/shared";
import { apiRequest } from "@/lib/api/client";

export async function listMyOpenActivities(
  companyId: string | null,
  limit = 8,
  signal?: AbortSignal,
): Promise<MyOpenActivityListResponse> {
  const qs = new URLSearchParams({ limit: String(limit) });
  return apiRequest(`/me/activities?${qs.toString()}`, {
    companyId,
    schema: MyOpenActivityListResponseSchema,
    ...(signal ? { signal } : {}),
  });
}

export async function listMySessions(): Promise<UserSessionListResponse> {
  return apiRequest("/me/sessions", {
    schema: UserSessionListResponseSchema,
  });
}

export async function revokeMySession(sessionId: string): Promise<void> {
  await apiRequest(`/me/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
  });
}

export async function revokeOtherSessions(): Promise<{ ok: true; revokedCount: number }> {
  return apiRequest<{ ok: true; revokedCount: number }>("/me/sessions/others", {
    method: "DELETE",
  });
}

export async function changeOwnPassword(input: ChangeOwnPasswordInput): Promise<void> {
  await apiRequest("/me/password", {
    method: "POST",
    body: input,
  });
}
