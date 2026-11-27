import type { ErrorDetail } from "@erp/shared";
import { FIELD_RUNTIME_REGISTRY } from "./field-runtime.js";
import type { ModelRuntime, RuntimeField } from "./runtime.js";

export const MAX_VALIDATION_ERRORS = 50;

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

    if (
      field.type === "text" &&
      field.required &&
      typeof value === "string" &&
      value.trim().length === 0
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

    dbValues.set(field, fieldRt.toDb(value, field));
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

    if (
      field.type === "text" &&
      field.required &&
      typeof value === "string" &&
      value.trim().length === 0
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

    dbValues.set(field, fieldRt.toDb(value, field));
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, dbValues };
}
