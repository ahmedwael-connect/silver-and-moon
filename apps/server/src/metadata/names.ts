import { API_NAME_PATTERN, RESERVED_FIELD_NAMES as SHARED_RESERVED_FIELD_NAMES } from "@erp/shared";
import { MetadataError } from "./errors.js";

export const RESERVED_FIELD_NAMES: ReadonlySet<string> = new Set(SHARED_RESERVED_FIELD_NAMES);

export function validateApiName(name: string, kind: "app" | "model" | "field"): void {
  if (!API_NAME_PATTERN.test(name)) {
    throw new MetadataError(
      "INVALID_API_NAME",
      `Invalid ${kind} api_name "${name}": must match ^[a-z][a-z0-9_]{0,39}$`,
    );
  }

  if (kind === "field" && RESERVED_FIELD_NAMES.has(name)) {
    throw new MetadataError(
      "RESERVED_FIELD_NAME",
      `Field api_name "${name}" is reserved by the platform`,
    );
  }
}
