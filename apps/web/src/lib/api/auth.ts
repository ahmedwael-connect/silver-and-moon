import { z } from "zod";
import { apiRequest } from "./client.js";

export const UserCompanyMembershipSchema = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
});

export const AuthMeSchema = z.object({
  id: z.string(),
  roles: z.array(z.string()),
  email: z.string().optional(),
  displayName: z.string().optional(),
  companies: z.array(UserCompanyMembershipSchema).optional(),
  canUseDevMode: z.boolean().optional(),
  database: z.string().optional(),
});

export type AuthMeUser = z.infer<typeof AuthMeSchema>;

export const LoginResponseSchema = z.object({
  token: z.string(),
  user: AuthMeSchema,
});

export const OkResponseSchema = z.object({
  ok: z.boolean(),
});

export async function fetchMe(options?: {
  signal?: AbortSignal;
  skipUnauthorizedRedirect?: boolean;
}): Promise<AuthMeUser> {
  return apiRequest("/auth/me", {
    schema: AuthMeSchema,
    ...(options?.signal ? { signal: options.signal } : {}),
    ...(options?.skipUnauthorizedRedirect !== undefined
      ? { skipUnauthorizedRedirect: options.skipUnauthorizedRedirect }
      : {}),
  });
}

export async function loginRequest(
  email: string,
  password: string,
  database?: string,
): Promise<AuthMeUser> {
  await apiRequest("/auth/login", {
    method: "POST",
    body: {
      email,
      password,
      ...(database ? { database } : {}),
    },
    schema: LoginResponseSchema,
    skipUnauthorizedRedirect: true,
  });
  return fetchMe({ skipUnauthorizedRedirect: true });
}

export async function logoutRequest(): Promise<void> {
  await apiRequest("/auth/logout", {
    method: "POST",
    schema: OkResponseSchema,
    skipUnauthorizedRedirect: true,
  });
}

export async function changePasswordRequest(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await apiRequest("/auth/change-password", {
    method: "POST",
    body: { currentPassword, newPassword },
    schema: OkResponseSchema,
    skipUnauthorizedRedirect: true,
  });
}
