import {
  ADMIN_LIST_DEFAULT_LIMIT,
  ADMIN_LIST_MAX_LIMIT,
  AUTH_EVENT_TYPES,
  type AuthEventType,
  type ErrorDetail,
  STEP_CLASSES,
  type StepClass,
} from "@erp/shared";
import { AuthError } from "./errors.js";

const STRICT_INT_PATTERN = /^-?\d+$/;
const CATALOG_ID_PATTERN = /^[0-9a-f]{16}$/i;
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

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

export interface ParsedAdminChangeLogQuery extends ParsedAdminPagingQuery {
  appId?: string;
  modelId?: string;
  highestClass?: StepClass;
}

export interface ParsedAdminAuthEventsQuery extends ParsedAdminPagingQuery {
  event?: AuthEventType;
  email?: string;
  from?: Date;
  to?: Date;
}

function parsePagingFields(
  rec: Record<string, unknown>,
  details: ErrorDetail[],
): ParsedAdminPagingQuery {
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

  return { limit, offset, withTotal };
}

function throwIfDetails(details: ErrorDetail[]): void {
  if (details.length > 0) {
    throw new AuthError(
      "VALIDATION_FAILED",
      details.map((d) => d.message).join("; "),
      undefined,
      details,
    );
  }
}

export function parseAdminChangeLogQuery(raw: unknown): ParsedAdminChangeLogQuery {
  const rec = asQueryRecord(raw);
  const details: ErrorDetail[] = [];
  const paging = parsePagingFields(rec, details);

  let appId: string | undefined;
  if (rec.appId !== undefined && rec.appId !== "") {
    if (typeof rec.appId !== "string" || !CATALOG_ID_PATTERN.test(rec.appId.trim())) {
      details.push({
        field: "appId",
        code: "VALIDATION_FAILED",
        message: "appId must be a valid 16-hex catalog ID",
      });
    } else {
      appId = rec.appId.trim();
    }
  }

  let modelId: string | undefined;
  if (rec.modelId !== undefined && rec.modelId !== "") {
    if (typeof rec.modelId !== "string" || !CATALOG_ID_PATTERN.test(rec.modelId.trim())) {
      details.push({
        field: "modelId",
        code: "VALIDATION_FAILED",
        message: "modelId must be a valid 16-hex catalog ID",
      });
    } else {
      modelId = rec.modelId.trim();
    }
  }

  let highestClass: StepClass | undefined;
  if (rec.highestClass !== undefined && rec.highestClass !== "") {
    if (
      typeof rec.highestClass !== "string" ||
      !(STEP_CLASSES as readonly string[]).includes(rec.highestClass)
    ) {
      details.push({
        field: "highestClass",
        code: "VALIDATION_FAILED",
        message: `highestClass must be one of: ${STEP_CLASSES.join(", ")}`,
      });
    } else {
      highestClass = rec.highestClass as StepClass;
    }
  }

  throwIfDetails(details);

  return {
    ...paging,
    ...(appId !== undefined ? { appId } : {}),
    ...(modelId !== undefined ? { modelId } : {}),
    ...(highestClass !== undefined ? { highestClass } : {}),
  };
}

function parseIsoDateBoundary(raw: string, endOfDay: boolean): Date | null {
  const trimmed = raw.trim();
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const parsed = new Date(`${trimmed}${suffix}`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseAdminAuthEventsQuery(raw: unknown): ParsedAdminAuthEventsQuery {
  const rec = asQueryRecord(raw);
  const details: ErrorDetail[] = [];
  const paging = parsePagingFields(rec, details);

  let event: AuthEventType | undefined;
  if (rec.event !== undefined && rec.event !== "") {
    if (
      typeof rec.event !== "string" ||
      !(AUTH_EVENT_TYPES as readonly string[]).includes(rec.event)
    ) {
      details.push({
        field: "event",
        code: "VALIDATION_FAILED",
        message: `event must be one of: ${AUTH_EVENT_TYPES.join(", ")}`,
      });
    } else {
      event = rec.event as AuthEventType;
    }
  }

  let email: string | undefined;
  if (rec.email !== undefined) {
    if (typeof rec.email !== "string") {
      details.push({
        field: "email",
        code: "VALIDATION_FAILED",
        message: "email must be a string",
      });
    } else {
      const trimmed = rec.email.trim();
      if (trimmed.length > 0) {
        email = trimmed;
      }
    }
  }

  let from: Date | undefined;
  if (rec.from !== undefined && rec.from !== "") {
    if (typeof rec.from !== "string") {
      details.push({
        field: "from",
        code: "VALIDATION_FAILED",
        message: "from must be a valid ISO date",
      });
    } else {
      const parsed = parseIsoDateBoundary(rec.from, false);
      if (!parsed) {
        details.push({
          field: "from",
          code: "VALIDATION_FAILED",
          message: "from must be a valid ISO date",
        });
      } else {
        from = parsed;
      }
    }
  }

  let to: Date | undefined;
  if (rec.to !== undefined && rec.to !== "") {
    if (typeof rec.to !== "string") {
      details.push({
        field: "to",
        code: "VALIDATION_FAILED",
        message: "to must be a valid ISO date",
      });
    } else {
      const parsed = parseIsoDateBoundary(rec.to, true);
      if (!parsed) {
        details.push({
          field: "to",
          code: "VALIDATION_FAILED",
          message: "to must be a valid ISO date",
        });
      } else {
        to = parsed;
      }
    }
  }

  if (from !== undefined && to !== undefined && from.getTime() > to.getTime()) {
    details.push({
      field: "from",
      code: "VALIDATION_FAILED",
      message: "from must be earlier than or equal to to",
    });
  }

  throwIfDetails(details);

  return {
    ...paging,
    ...(event !== undefined ? { event } : {}),
    ...(email !== undefined ? { email } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  };
}
