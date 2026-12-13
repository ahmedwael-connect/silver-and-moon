import { type ErrorDetail, sanitizeRichTextHtml, validateUuid } from "@erp/shared";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import { isPhysicalField, type ModelRuntime, type RuntimeField } from "./runtime.js";

export const MAX_VALIDATION_ERRORS = 50;
export const MAX_NESTED_RELATION_OPS = 200;

function validateNestedRelationInput(field: RuntimeField, value: unknown): ErrorDetail | null {
  if (field.type === "many_to_many") {
    if (!Array.isArray(value)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `Field "${field.apiName}" must be an array of record IDs`,
      };
    }
    const deduped = new Set<string>();
    for (const item of value) {
      const check = validateUuid(item);
      if (!check.ok) {
        return {
          field: field.apiName,
          code: check.code,
          message: `Invalid target ID in "${field.apiName}": ${check.message}`,
        };
      }
      deduped.add(check.value);
    }
    if (deduped.size > MAX_NESTED_RELATION_OPS) {
      return {
        field: field.apiName,
        code: "TOO_MANY_ITEMS",
        message: `Field "${field.apiName}" cannot exceed ${MAX_NESTED_RELATION_OPS} items`,
      };
    }
    return null;
  }

  if (field.type === "one_to_many") {
    if (!isPlainObject(value)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `Field "${field.apiName}" must be an object with optional create/update/delete arrays`,
      };
    }
    const createArr = value.create;
    const updateArr = value.update;
    const deleteArr = value.delete;
    const linkArr = value.link;
    const unlinkArr = value.unlink;
    if (createArr !== undefined && !Array.isArray(createArr)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `"${field.apiName}.create" must be an array`,
      };
    }
    if (updateArr !== undefined && !Array.isArray(updateArr)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `"${field.apiName}.update" must be an array`,
      };
    }
    if (deleteArr !== undefined && !Array.isArray(deleteArr)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `"${field.apiName}.delete" must be an array`,
      };
    }
    if (linkArr !== undefined && !Array.isArray(linkArr)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `"${field.apiName}.link" must be an array`,
      };
    }
    if (unlinkArr !== undefined && !Array.isArray(unlinkArr)) {
      return {
        field: field.apiName,
        code: "INVALID_TYPE",
        message: `"${field.apiName}.unlink" must be an array`,
      };
    }
    const totalOps =
      (createArr?.length ?? 0) +
      (updateArr?.length ?? 0) +
      (deleteArr?.length ?? 0) +
      (linkArr?.length ?? 0) +
      (unlinkArr?.length ?? 0);
    if (totalOps > MAX_NESTED_RELATION_OPS) {
      return {
        field: field.apiName,
        code: "TOO_MANY_ITEMS",
        message: `Field "${field.apiName}" cannot exceed ${MAX_NESTED_RELATION_OPS} operations`,
      };
    }
    if (updateArr) {
      for (const item of updateArr) {
        if (!isPlainObject(item) || typeof item.id !== "string" || !isPlainObject(item.data)) {
          return {
            field: field.apiName,
            code: "INVALID_TYPE",
            message: `Each entry in "${field.apiName}.update" must be { id, data }`,
          };
        }
        const idCheck = validateUuid(item.id);
        if (!idCheck.ok) {
          return {
            field: field.apiName,
            code: idCheck.code,
            message: `Invalid ID in "${field.apiName}.update": ${idCheck.message}`,
          };
        }
      }
    }
    if (deleteArr) {
      for (const id of deleteArr) {
        const idCheck = validateUuid(id);
        if (!idCheck.ok) {
          return {
            field: field.apiName,
            code: idCheck.code,
            message: `Invalid ID in "${field.apiName}.delete": ${idCheck.message}`,
          };
        }
      }
    }
    if (linkArr) {
      for (const id of linkArr) {
        const idCheck = validateUuid(id);
        if (!idCheck.ok) {
          return {
            field: field.apiName,
            code: idCheck.code,
            message: `Invalid ID in "${field.apiName}.link": ${idCheck.message}`,
          };
        }
      }
    }
    if (unlinkArr) {
      for (const id of unlinkArr) {
        const idCheck = validateUuid(id);
        if (!idCheck.ok) {
          return {
            field: field.apiName,
            code: idCheck.code,
            message: `Invalid ID in "${field.apiName}.unlink": ${idCheck.message}`,
          };
        }
      }
    }
    return null;
  }

  return null;
}

export const SYSTEM_FIELD_KEYS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "companyId",
  "company_id",
]);

export type ValidationResult =
  { ok: true; dbValues: Map<RuntimeField, unknown> } | { ok: false; errors: ErrorDetail[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Applies persistent `field.config.defaultValue` for fields omitted from a create payload.
 */
export function applyFieldDefaults(runtime: ModelRuntime, body: unknown): unknown {
  if (!isPlainObject(body)) {
    return body;
  }
  let next: Record<string, unknown> | null = null;
  for (const field of runtime.fields) {
    if (field.apiName in body) {
      continue;
    }
    const def = field.config.defaultValue;
    if (def !== undefined && def !== null) {
      if (!next) {
        next = { ...body };
      }
      next[field.apiName] = def;
    }
  }
  return next ?? body;
}

function normalizeValidatedFieldValue(field: RuntimeField, value: unknown): unknown {
  if (field.type === "text" && field.config.widget === "richtext" && typeof value === "string") {
    return sanitizeRichTextHtml(value);
  }
  return value;
}

function pushError(errors: ErrorDetail[], detail: ErrorDetail): boolean {
  if (errors.length >= MAX_VALIDATION_ERRORS) {
    return false;
  }
  errors.push(detail);
  return errors.length < MAX_VALIDATION_ERRORS;
}

export function validateCreatePayload(runtime: ModelRuntime, body: unknown): ValidationResult {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      errors: [{ code: "INVALID_BODY", message: "Request body must be a JSON object" }],
    };
  }

  const errors: ErrorDetail[] = [];
  const dbValues = new Map<RuntimeField, unknown>();

  for (const key of Object.keys(body)) {
    if (SYSTEM_FIELD_KEYS.has(key)) {
      if (
        !pushError(errors, {
          field: key,
          code: "SYSTEM_FIELD",
          message: `System field "${key}" cannot be set in request body`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const field = runtime.fieldsByApiName.get(key);
    if (!field) {
      if (
        !pushError(errors, {
          field: key,
          code: "UNKNOWN_FIELD",
          message: `Unknown field "${key}"`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const value = body[key];
    if (!isPhysicalField(field)) {
      if (value !== undefined && value !== null) {
        const relErr = validateNestedRelationInput(field, value);
        if (relErr && !pushError(errors, relErr)) {
          return { ok: false, errors };
        }
      }
      continue;
    }

    if (value === null || value === undefined) {
      if (field.required) {
        if (
          !pushError(errors, {
            field: key,
            code: "REQUIRED_FIELD",
            message: `Field "${key}" is required`,
          })
        ) {
          return { ok: false, errors };
        }
      } else if (value === null) {
        dbValues.set(field, null);
      }
      continue;
    }

    const fieldRt = FIELD_RUNTIME_REGISTRY[field.type];
    const failure = fieldRt.validateInput(value, field);
    if (failure) {
      if (
        !pushError(errors, {
          field: key,
          code: failure.code,
          message: failure.message,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const normalizedValue = normalizeValidatedFieldValue(field, value);

    if (
      field.type === "text" &&
      field.required &&
      typeof normalizedValue === "string" &&
      normalizedValue.trim().length === 0
    ) {
      if (
        !pushError(errors, {
          field: key,
          code: "REQUIRED_FIELD",
          message: `Field "${key}" is required`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    dbValues.set(field, fieldRt.toDb(normalizedValue, field));
  }

  for (const field of runtime.fields) {
    if (field.required && !(field.apiName in body)) {
      if (
        !pushError(errors, {
          field: field.apiName,
          code: "REQUIRED_FIELD",
          message: `Field "${field.apiName}" is required`,
        })
      ) {
        return { ok: false, errors };
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, dbValues };
}

export function validatePatchPayload(runtime: ModelRuntime, body: unknown): ValidationResult {
  if (!isPlainObject(body)) {
    return {
      ok: false,
      errors: [{ code: "INVALID_BODY", message: "Request body must be a JSON object" }],
    };
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    return {
      ok: false,
      errors: [{ code: "EMPTY_BODY", message: "Update body must contain at least one field" }],
    };
  }

  const errors: ErrorDetail[] = [];
  const dbValues = new Map<RuntimeField, unknown>();

  for (const key of keys) {
    if (SYSTEM_FIELD_KEYS.has(key)) {
      if (
        !pushError(errors, {
          field: key,
          code: "SYSTEM_FIELD",
          message: `System field "${key}" cannot be modified`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const field = runtime.fieldsByApiName.get(key);
    if (!field) {
      if (
        !pushError(errors, {
          field: key,
          code: "UNKNOWN_FIELD",
          message: `Unknown field "${key}"`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const value = body[key];
    if (!isPhysicalField(field)) {
      if (value !== undefined && value !== null) {
        const relErr = validateNestedRelationInput(field, value);
        if (relErr && !pushError(errors, relErr)) {
          return { ok: false, errors };
        }
      }
      continue;
    }

    if (value === null) {
      if (field.required) {
        if (
          !pushError(errors, {
            field: key,
            code: "REQUIRED_FIELD",
            message: `Required field "${key}" cannot be set to null`,
          })
        ) {
          return { ok: false, errors };
        }
      } else {
        dbValues.set(field, null);
      }
      continue;
    }

    if (value === undefined) {
      continue;
    }

    const fieldRt = FIELD_RUNTIME_REGISTRY[field.type];
    const failure = fieldRt.validateInput(value, field);
    if (failure) {
      if (
        !pushError(errors, {
          field: key,
          code: failure.code,
          message: failure.message,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    const normalizedValue = normalizeValidatedFieldValue(field, value);

    if (
      field.type === "text" &&
      field.required &&
      typeof normalizedValue === "string" &&
      normalizedValue.trim().length === 0
    ) {
      if (
        !pushError(errors, {
          field: key,
          code: "REQUIRED_FIELD",
          message: `Field "${key}" is required`,
        })
      ) {
        return { ok: false, errors };
      }
      continue;
    }

    dbValues.set(field, fieldRt.toDb(normalizedValue, field));
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, dbValues };
}
