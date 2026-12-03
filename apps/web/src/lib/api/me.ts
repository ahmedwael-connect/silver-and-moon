import {
  type ChangeOwnPasswordInput,
  type UserSessionListResponse,
  UserSessionListResponseSchema,
} from "@erp/shared";
import { apiRequest } from "@/lib/api/client";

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
