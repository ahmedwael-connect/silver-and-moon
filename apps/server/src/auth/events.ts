import type { DbClient } from "../db/client.js";

export type AuthEventType =
  | "login_ok"
  | "login_failed"
  | "login_locked"
  | "logout"
  | "logout_all"
  | "password_changed"
  | "password_reset"
  | "user_created"
  | "user_updated"
  | "session_revoked"
  | "company_created"
  | "company_updated"
  | "membership_changed";

export interface RecordAuthEventInput {
  event: AuthEventType;
  userId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: Record<string, unknown>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class AuthEventLogger {
  constructor(private readonly db: DbClient) {}

  async record(input: RecordAuthEventInput): Promise<void> {
    const rawUserId = input.userId ?? null;
    const isUuid = rawUserId !== null && UUID_REGEX.test(rawUserId);
    const detail: Record<string, unknown> = { ...(input.detail ?? {}) };
    if (rawUserId !== null && !isUuid && detail.actorId === undefined) {
      detail.actorId = rawUserId;
    }

    await this.db
      .insertInto("_sys_auth_events")
      .values({
        event: input.event,
        user_id: isUuid ? rawUserId : null,
        email: input.email ?? null,
        ip: input.ip ?? null,
        user_agent: input.userAgent ?? null,
        detail,
      })
      .execute();
  }
}
