import { createHash, randomBytes } from "node:crypto";
import type { AuthUser, UserSessionDto } from "@erp/shared";
import type { DbClient } from "../db/client.js";

export const DEFAULT_IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
export const DEFAULT_ABSOLUTE_TIMEOUT_MS = 14 * 24 * 60 * 60 * 1000;
export const SLIDING_TOUCH_INTERVAL_MS = 60 * 1000;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export function hashSessionToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/**
 * Derives a deterministic, non-reversible session identifier from token_hash
 * so clients can reference and revoke sessions without ever seeing token_hash.
 */
export function deriveSessionId(tokenHash: string): string {
  return createHash("sha256").update(`session-id:${tokenHash}`, "utf8").digest("hex").slice(0, 24);
}

export interface SessionServiceOptions {
  now?: () => Date;
  idleTimeoutMs?: number;
  absoluteTimeoutMs?: number;
  touchIntervalMs?: number;
}

export interface CreatedSession {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export interface SessionLookupResult {
  user: AuthUser;
  tokenHash: string;
}

export class SessionService {
  private readonly now: () => Date;
  private readonly idleTimeoutMs: number;
  private readonly absoluteTimeoutMs: number;
  private readonly touchIntervalMs: number;

  constructor(
    private readonly db: DbClient,
    options?: SessionServiceOptions,
  ) {
    this.now = options?.now ?? ((): Date => new Date());
    this.idleTimeoutMs = options?.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
    this.absoluteTimeoutMs = options?.absoluteTimeoutMs ?? DEFAULT_ABSOLUTE_TIMEOUT_MS;
    this.touchIntervalMs = options?.touchIntervalMs ?? SLIDING_TOUCH_INTERVAL_MS;
  }

  async createSession(
    userId: string,
    meta?: { ip?: string | null; userAgent?: string | null },
  ): Promise<CreatedSession> {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashSessionToken(token);
    const current = this.now();
    const expiresAt = new Date(current.getTime() + this.absoluteTimeoutMs);

    await this.db
      .insertInto("_sys_sessions")
      .values({
        token_hash: tokenHash,
        user_id: userId,
        created_at: current,
        last_used_at: current,
        expires_at: expiresAt,
        ip: meta?.ip ?? null,
        user_agent: meta?.userAgent ?? null,
      })
      .execute();

    return { token, tokenHash, expiresAt };
  }

  async lookupSession(rawToken: string): Promise<SessionLookupResult | null> {
    if (!SESSION_TOKEN_PATTERN.test(rawToken)) {
      return null;
    }

    const tokenHash = hashSessionToken(rawToken);
    const row = await this.db
      .selectFrom("_sys_sessions as s")
      .innerJoin("_sys_users as u", "u.id", "s.user_id")
      .select([
        "s.token_hash",
        "s.user_id",
        "s.last_used_at",
        "s.expires_at",
        "u.email",
        "u.display_name",
        "u.is_active",
      ])
      .where("s.token_hash", "=", tokenHash)
      .executeTakeFirst();

    if (!row || !row.is_active) {
      return null;
    }

    const current = this.now();
    const nowMs = current.getTime();
    const isAbsoluteExpired = nowMs >= row.expires_at.getTime();
    const isIdleExpired = nowMs - row.last_used_at.getTime() >= this.idleTimeoutMs;

    if (isAbsoluteExpired || isIdleExpired) {
      await this.db.deleteFrom("_sys_sessions").where("token_hash", "=", tokenHash).execute();
      return null;
    }

    if (nowMs - row.last_used_at.getTime() >= this.touchIntervalMs) {
      await this.db
        .updateTable("_sys_sessions")
        .set({ last_used_at: current })
        .where("token_hash", "=", tokenHash)
        .execute();
    }

    const roleRows = await this.db
      .selectFrom("_sys_user_roles")
      .select("role")
      .where("user_id", "=", row.user_id)
      .execute();

    return {
      tokenHash,
      user: {
        id: row.user_id,
        email: row.email,
        displayName: row.display_name,
        roles: roleRows.map((r) => r.role).sort(),
      },
    };
  }

  async revokeSession(tokenHash: string): Promise<void> {
    await this.db.deleteFrom("_sys_sessions").where("token_hash", "=", tokenHash).execute();
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.db.deleteFrom("_sys_sessions").where("user_id", "=", userId).execute();
  }

  async revokeOtherUserSessions(userId: string, keepTokenHash: string): Promise<number> {
    const result = await this.db
      .deleteFrom("_sys_sessions")
      .where("user_id", "=", userId)
      .where("token_hash", "!=", keepTokenHash)
      .executeTakeFirst();
    return Number(result.numDeletedRows ?? 0);
  }

  async listActiveUserSessions(
    userId: string,
    currentTokenHash?: string,
  ): Promise<UserSessionDto[]> {
    const current = this.now();
    const idleCutoff = new Date(current.getTime() - this.idleTimeoutMs);

    const rows = await this.db
      .selectFrom("_sys_sessions")
      .select(["token_hash", "ip", "user_agent", "created_at", "expires_at"])
      .where("user_id", "=", userId)
      .where("expires_at", ">", current)
      .where("last_used_at", ">", idleCutoff)
      .orderBy("created_at", "desc")
      .execute();

    return rows.map((row) => ({
      id: deriveSessionId(row.token_hash),
      ipAddress: row.ip,
      userAgent: row.user_agent,
      createdAt: row.created_at.toISOString(),
      expiresAt: row.expires_at.toISOString(),
      isCurrent: currentTokenHash !== undefined && row.token_hash === currentTokenHash,
    }));
  }

  async revokeUserSessionById(userId: string, sessionId: string): Promise<boolean> {
    const rows = await this.db
      .selectFrom("_sys_sessions")
      .select(["token_hash"])
      .where("user_id", "=", userId)
      .execute();

    const match = rows.find((row) => deriveSessionId(row.token_hash) === sessionId);
    if (!match) {
      return false;
    }

    const res = await this.db
      .deleteFrom("_sys_sessions")
      .where("user_id", "=", userId)
      .where("token_hash", "=", match.token_hash)
      .executeTakeFirst();
    return Number(res.numDeletedRows ?? 0) > 0;
  }
}
