import type { DesiredModelSpec } from "@erp/shared";
import type { Kysely } from "kysely";
import type { Database } from "../db/client.js";
import { PackageError } from "./errors.js";

export const SEALED_SOURCE_PLACEHOLDER = "/* Protected by publisher */";

export async function assertAppUnlocked(
  db: Kysely<Database>,
  appId: string,
  action: string,
): Promise<void> {
  const app = await db
    .selectFrom("_sys_apps")
    .select(["is_locked", "api_name"])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (app?.is_locked) {
    throw new PackageError("APP_LOCKED", `Cannot ${action} locked app "${app.api_name}"`);
  }
}

export function assertPackageItemUnlocked(packageManaged: boolean, itemKind: string): void {
  if (packageManaged) {
    throw new PackageError(
      "APP_LOCKED",
      `Cannot modify or delete vendor-managed ${itemKind} in a locked app`,
    );
  }
}

function stableEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(rec).sort()) {
      const val = rec[key];
      if (val !== undefined) {
        out[key] = sortKeys(val);
      }
    }
    return out;
  }
  return value;
}

export interface LockedModelFieldSnapshot {
  id: string;
  apiName: string;
  label: string;
  type: string;
  required: boolean;
  unique: boolean;
  config: Record<string, unknown>;
  packageManaged: boolean;
}

export function assertModelChangeAllowed(
  currentModel: {
    apiName: string;
    label: string;
    packageManaged: boolean;
  },
  currentFields: LockedModelFieldSnapshot[],
  desired: DesiredModelSpec,
): void {
  if ("archive" in desired && desired.archive) {
    assertPackageItemUnlocked(currentModel.packageManaged, "model");
    return;
  }

  if (currentModel.packageManaged) {
    if (desired.apiName !== currentModel.apiName || desired.label !== currentModel.label) {
      throw new PackageError(
        "APP_LOCKED",
        `Cannot rename vendor-managed model "${currentModel.apiName}" in a locked app`,
      );
    }
  }

  type DesiredField = (typeof desired.fields)[number];
  const desiredById = new Map<string, DesiredField>();
  for (const field of desired.fields) {
    if (field.id) {
      desiredById.set(field.id, field);
    }
  }

  for (const field of currentFields) {
    if (!field.packageManaged) {
      continue;
    }
    const next = desiredById.get(field.id);
    if (!next) {
      throw new PackageError(
        "APP_LOCKED",
        `Cannot remove vendor-managed field "${field.apiName}" in a locked app`,
      );
    }
    if (
      next.apiName !== field.apiName ||
      next.label !== field.label ||
      next.type !== field.type ||
      next.required !== field.required ||
      next.unique !== field.unique ||
      !stableEqual(next.config ?? {}, field.config ?? {})
    ) {
      throw new PackageError(
        "APP_LOCKED",
        `Cannot modify vendor-managed field "${field.apiName}" in a locked app`,
      );
    }
  }
}
