import type { AdminAuthEventListResponse, AuthEventType } from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import type { DbExecutor } from "../metadata/repository.js";
import { escapeLikePattern, parseAdminAuthEventsQuery } from "./admin-query.js";

export type { AuthEventType };

export interface RecordAuthEventInput {
  event: AuthEventType;
  userId?: string | null;
  email?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  detail?: Record<string, unknown>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Explicit allow-list of non-secret detail keys surfaced on GET /admin/auth-events.
 * Prevents accidental leakage of tokens, hashes, passwords, or raw cookies even
 * if a future caller attaches unexpected fields to detail.
 */
const SAFE_AUTH_EVENT_DETAIL_KEYS = new Set([
  "actorId",
  "role",
  "modelCount",
  "companyId",
  "companyCode",
  "targetUserId",
  "reason",
  "count",
  "keyId",
  "keyPrefix",
  "keyName",
]);

function sanitizeAuthEventDetail(raw: unknown): Record<string, unknown> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const source = raw as Record<string, unknown>;
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!SAFE_AUTH_EVENT_DETAIL_KEYS.has(key)) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      value === null
    ) {
      safe[key] = value;
    }
  }
  return safe;
}

export class AuthEventLogger {
  constructor(private readonly db: DbClient) {}

  async record(input: RecordAuthEventInput, executor: DbExecutor = this.db): Promise<void> {
    const rawUserId = input.userId ?? null;
    const isUuid = rawUserId !== null && UUID_REGEX.test(rawUserId);
    const detail: Record<string, unknown> = { ...(input.detail ?? {}) };
    if (rawUserId !== null && !isUuid && detail.actorId === undefined) {
      detail.actorId = rawUserId;
    }

    await executor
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

  async listAuthEvents(rawQuery: unknown): Promise<AdminAuthEventListResponse> {
    const query = parseAdminAuthEventsQuery(rawQuery);

    let base = this.db.selectFrom("_sys_auth_events as e");
    if (query.event !== undefined) {
      base = base.where("e.event", "=", query.event);
    }
    if (query.email !== undefined) {
      const pattern = `%${escapeLikePattern(query.email)}%`;
      base = base.where(sql<boolean>`e.email ILIKE ${pattern} ESCAPE '\\'`);
    }
    if (query.from !== undefined) {
      base = base.where("e.at", ">=", query.from);
    }
    if (query.to !== undefined) {
      base = base.where("e.at", "<=", query.to);
    }

    const rows = await base
      .select([
        "e.id",
        "e.event",
        "e.user_id",
        "e.email",
        "e.ip",
        "e.detail",
        "e.at",
        sql<number>`COUNT(*) OVER()::int`.as("total_count"),
      ])
      .orderBy("e.at", "desc")
      .orderBy("e.id", "desc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;

    let total: number | undefined;
    if (query.withTotal) {
      if (pageRows[0] !== undefined) {
        total = Number(pageRows[0].total_count);
      } else if (query.offset === 0) {
        total = 0;
      } else {
        const countRow = await base
          .select(sql<number>`COUNT(*)::int`.as("cnt"))
          .executeTakeFirstOrThrow();
        total = Number(countRow.cnt);
      }
    }

    return {
      data: pageRows.map((row) => ({
        id: row.id,
        event: row.event as AuthEventType,
        userId: row.user_id,
        email: row.email,
        ip: row.ip,
        detail: sanitizeAuthEventDetail(row.detail),
        createdAt: row.at.toISOString(),
      })),
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }
}
