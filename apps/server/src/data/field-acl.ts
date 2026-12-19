import type { AuthUser, DataRecord, FilterNode, RecordHistoryChange } from "@erp/shared";
import { DataError } from "./errors.js";
import type { ModelRuntime, RuntimeField } from "./runtime.js";

export type FieldAclSubject = Pick<RuntimeField, "apiName" | "readableRoles" | "writableRoles">;

function isAdmin(user: AuthUser): boolean {
  return user.roles.includes("admin");
}

function normalizeRoles(roles: string[] | null | undefined): string[] | null {
  if (!roles || roles.length === 0) {
    return null;
  }
  return roles;
}

export function canReadField(user: AuthUser, field: FieldAclSubject): boolean {
  if (isAdmin(user)) {
    return true;
  }
  const allowed = normalizeRoles(field.readableRoles);
  if (!allowed) {
    return true;
  }
  return allowed.some((role) => user.roles.includes(role));
}

export function canWriteField(user: AuthUser, field: FieldAclSubject): boolean {
  if (isAdmin(user)) {
    return true;
  }
  if (!canReadField(user, field)) {
    return false;
  }
  const allowed = normalizeRoles(field.writableRoles);
  if (!allowed) {
    return true;
  }
  return allowed.some((role) => user.roles.includes(role));
}

export function getUnreadableFieldNames(user: AuthUser, runtime: ModelRuntime): Set<string> {
  const denied = new Set<string>();
  if (isAdmin(user)) {
    return denied;
  }
  for (const field of runtime.fields) {
    if (!canReadField(user, field)) {
      denied.add(field.apiName);
    }
  }
  return denied;
}

export function stripUnreadableRecord(
  user: AuthUser,
  runtime: ModelRuntime,
  record: DataRecord,
): DataRecord {
  const denied = getUnreadableFieldNames(user, runtime);
  if (denied.size === 0) {
    return record;
  }
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (!denied.has(key)) {
      next[key] = value;
    }
  }
  return next as DataRecord;
}

export function stripUnreadableRecords(
  user: AuthUser,
  runtime: ModelRuntime,
  records: DataRecord[],
): DataRecord[] {
  const denied = getUnreadableFieldNames(user, runtime);
  if (denied.size === 0) {
    return records;
  }
  return records.map((record) => {
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(record)) {
      if (!denied.has(key)) {
        next[key] = value;
      }
    }
    return next as DataRecord;
  });
}

export function collectFilterFieldNames(node: FilterNode): Set<string> {
  const names = new Set<string>();
  const visit = (cur: FilterNode): void => {
    if ("and" in cur) {
      for (const child of cur.and) visit(child);
      return;
    }
    if ("or" in cur) {
      for (const child of cur.or) visit(child);
      return;
    }
    if ("not" in cur) {
      visit(cur.not);
      return;
    }
    names.add(cur.field);
  };
  visit(node);
  return names;
}

export function assertFilterFieldsReadable(
  user: AuthUser,
  runtime: ModelRuntime,
  ast: FilterNode | null | undefined,
): void {
  if (!ast || isAdmin(user)) {
    return;
  }
  const denied = getUnreadableFieldNames(user, runtime);
  if (denied.size === 0) {
    return;
  }
  const referenced = collectFilterFieldNames(ast);
  for (const fieldName of referenced) {
    if (denied.has(fieldName)) {
      throw new DataError(
        "FIELD_ACCESS_DENIED",
        `Read access denied for filter field "${fieldName}"`,
        [{ field: fieldName, code: "FIELD_ACCESS_DENIED", message: "Field is not readable" }],
      );
    }
  }
}

export function assertSortFieldsReadable(
  user: AuthUser,
  runtime: ModelRuntime,
  rawSort: string | undefined,
): void {
  if (!rawSort || isAdmin(user)) {
    return;
  }
  const denied = getUnreadableFieldNames(user, runtime);
  if (denied.size === 0) {
    return;
  }
  for (const token of rawSort.split(",")) {
    const fieldName = token.startsWith("-") ? token.slice(1) : token;
    if (fieldName && denied.has(fieldName)) {
      throw new DataError(
        "FIELD_ACCESS_DENIED",
        `Read access denied for sort field "${fieldName}"`,
        [{ field: fieldName, code: "FIELD_ACCESS_DENIED", message: "Field is not readable" }],
      );
    }
  }
}

export function assertWriteFieldsAllowed(
  user: AuthUser,
  runtime: ModelRuntime,
  payload: Record<string, unknown>,
): void {
  if (isAdmin(user)) {
    return;
  }
  const deniedDetails: Array<{ field: string; code: string; message: string }> = [];
  for (const key of Object.keys(payload)) {
    const field = runtime.fieldsByApiName.get(key);
    if (!field) {
      continue;
    }
    if (!canWriteField(user, field)) {
      deniedDetails.push({
        field: field.apiName,
        code: "FIELD_ACCESS_DENIED",
        message: `Write access denied for field "${field.apiName}"`,
      });
    }
  }
  if (deniedDetails.length > 0) {
    const first = deniedDetails[0];
    throw new DataError(
      "FIELD_ACCESS_DENIED",
      first ? first.message : "Field write access denied",
      deniedDetails,
    );
  }
}

export function stripUnreadableHistoryChanges(
  user: AuthUser,
  runtime: ModelRuntime,
  changes: Record<string, RecordHistoryChange>,
): Record<string, RecordHistoryChange> {
  const denied = getUnreadableFieldNames(user, runtime);
  if (denied.size === 0) {
    return changes;
  }
  const next: Record<string, RecordHistoryChange> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!denied.has(key)) {
      next[key] = value;
    }
  }
  return next;
}
