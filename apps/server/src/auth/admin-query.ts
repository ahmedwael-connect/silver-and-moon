import { ADMIN_LIST_DEFAULT_LIMIT, ADMIN_LIST_MAX_LIMIT, type ErrorDetail } from "@erp/shared";
import { AuthError } from "./errors.js";

const STRICT_INT_PATTERN = /^-?\d+$/;

export interface ParsedAdminPagingQuery {
  limit: number;
  offset: number;
  withTotal: boolean;
}

export interface ParsedAdminUsersQuery extends ParsedAdminPagingQuery {
  q?: string;
  isActive?: boolean;
}

function asQueryRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function parseStrictInt(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isInteger(raw) ? raw : null;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!STRICT_INT_PATTERN.test(trimmed)) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function parseStrictBool(raw: unknown): boolean | null {
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "string") {
    const lower = raw.trim().toLowerCase();
    if (lower === "true") return true;
    if (lower === "false") return false;
  }
  return null;
}

export function parseAdminPagingQuery(raw: unknown): ParsedAdminPagingQuery {
  const rec = asQueryRecord(raw);
  const details: ErrorDetail[] = [];

  let limit = ADMIN_LIST_DEFAULT_LIMIT;
  if (rec.limit !== undefined && rec.limit !== "") {
    const parsed = parseStrictInt(rec.limit);
    if (parsed === null || parsed < 1 || parsed > ADMIN_LIST_MAX_LIMIT) {
      details.push({
        field: "limit",
        code: "VALIDATION_FAILED",
        message: `limit must be an integer between 1 and ${ADMIN_LIST_MAX_LIMIT}`,
      });
    } else {
      limit = parsed;
    }
  }

  let offset = 0;
  if (rec.offset !== undefined && rec.offset !== "") {
    const parsed = parseStrictInt(rec.offset);
    if (parsed === null || parsed < 0) {
      details.push({
        field: "offset",
        code: "VALIDATION_FAILED",
        message: "offset must be a non-negative integer",
      });
    } else {
      offset = parsed;
    }
  }

  let withTotal = false;
  if (rec.withTotal !== undefined && rec.withTotal !== "") {
    const parsed = parseStrictBool(rec.withTotal);
    if (parsed === null) {
      details.push({
        field: "withTotal",
        code: "VALIDATION_FAILED",
        message: "withTotal must be true or false",
      });
    } else {
      withTotal = parsed;
    }
  }

  if (details.length > 0) {
    throw new AuthError(
      "VALIDATION_FAILED",
      details.map((d) => d.message).join("; "),
      undefined,
      details,
    );
  }

  return { limit, offset, withTotal };
}

export function parseAdminUsersQuery(raw: unknown): ParsedAdminUsersQuery {
  const rec = asQueryRecord(raw);
  const details: ErrorDetail[] = [];

  let limit = ADMIN_LIST_DEFAULT_LIMIT;
  if (rec.limit !== undefined && rec.limit !== "") {
    const parsed = parseStrictInt(rec.limit);
    if (parsed === null || parsed < 1 || parsed > ADMIN_LIST_MAX_LIMIT) {
      details.push({
        field: "limit",
        code: "VALIDATION_FAILED",
        message: `limit must be an integer between 1 and ${ADMIN_LIST_MAX_LIMIT}`,
      });
    } else {
      limit = parsed;
    }
  }

  let offset = 0;
  if (rec.offset !== undefined && rec.offset !== "") {
    const parsed = parseStrictInt(rec.offset);
    if (parsed === null || parsed < 0) {
      details.push({
        field: "offset",
        code: "VALIDATION_FAILED",
        message: "offset must be a non-negative integer",
      });
    } else {
      offset = parsed;
    }
  }

  let withTotal = false;
  if (rec.withTotal !== undefined && rec.withTotal !== "") {
    const parsed = parseStrictBool(rec.withTotal);
    if (parsed === null) {
      details.push({
        field: "withTotal",
        code: "VALIDATION_FAILED",
        message: "withTotal must be true or false",
      });
    } else {
      withTotal = parsed;
    }
  }

  let isActive: boolean | undefined;
  if (rec.isActive !== undefined && rec.isActive !== "") {
    const parsed = parseStrictBool(rec.isActive);
    if (parsed === null) {
      details.push({
        field: "isActive",
        code: "VALIDATION_FAILED",
        message: "isActive must be true or false",
      });
    } else {
      isActive = parsed;
    }
  }

  let q: string | undefined;
  if (rec.q !== undefined) {
    if (typeof rec.q !== "string") {
      details.push({
        field: "q",
        code: "VALIDATION_FAILED",
        message: "q must be a string",
      });
    } else {
      const trimmed = rec.q.trim();
      if (trimmed.length > 0) {
        q = trimmed;
      }
    }
  }

  if (details.length > 0) {
    throw new AuthError(
      "VALIDATION_FAILED",
      details.map((d) => d.message).join("; "),
      undefined,
      details,
    );
  }

  return {
    limit,
    offset,
    withTotal,
    ...(q !== undefined ? { q } : {}),
    ...(isActive !== undefined ? { isActive } : {}),
  };
}

export function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}
