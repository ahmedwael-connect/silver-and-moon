import {
  type AcknowledgeLevel,
  type AppDto,
  type Plan,
  type RenameAppInput,
  RenameAppInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../../db/client.js";
import { assertAppUnlocked } from "../../packages/locks.js";
import { MetadataError } from "../errors.js";
import { generateId } from "../ids.js";
import { validateApiName } from "../names.js";
import { findAppByApiName, findAppById, insertChangeLog } from "../repository.js";
import { type ApplyModelChangeResult, applyModelChange } from "./executor.js";
import { planModelChange } from "./planner.js";

const DDL_ADVISORY_LOCK_KEY = 7357001;

export async function planArchiveModel(db: DbClient, modelId: string): Promise<Plan> {
  return planModelChange(db, modelId, { archive: true });
}

export async function applyArchiveModel(
  db: DbClient,
  modelId: string,
  planHash: string,
  acknowledge?: AcknowledgeLevel,
  appliedBy?: string | null,
): Promise<ApplyModelChangeResult> {
  return applyModelChange(
    db,
    modelId,
    { archive: true },
    planHash,
    acknowledge,
    appliedBy !== undefined ? { appliedBy } : undefined,
  );
}

export async function renameApp(
  db: DbClient,
  appId: string,
  rawInput: RenameAppInput,
  appliedBy: string | null = null,
): Promise<AppDto> {
  const parsed = RenameAppInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    throw new MetadataError("INVALID_INPUT", msg);
  }

  const { apiName, label } = parsed.data;
  if (apiName === undefined && label === undefined) {
    throw new MetadataError("INVALID_INPUT", "At least one of apiName or label must be provided");
  }

  if (apiName !== undefined) {
    validateApiName(apiName, "app");
  }

  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);

    const existing = await findAppById(trx, appId);
    if (!existing) {
      throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found`);
    }

    await assertAppUnlocked(trx, appId, "rename");

    const nextApiName = apiName ?? existing.apiName;
    const nextLabel = label ?? existing.label;

    if (nextApiName !== existing.apiName) {
      const collision = await findAppByApiName(trx, nextApiName);
      if (collision && collision.id !== appId) {
        throw new MetadataError(
          "APP_NAME_TAKEN",
          `App with api_name "${nextApiName}" already exists`,
        );
      }
    }

    await trx
      .updateTable("_sys_apps")
      .set({
        api_name: nextApiName,
        label: nextLabel,
      })
      .where("id", "=", appId)
      .execute();

    await insertChangeLog(trx, {
      id: generateId(),
      appId,
      modelId: null,
      revisionFrom: 0,
      revisionTo: 0,
      planHash: "rename_app",
      highestClass: "metadata_only",
      steps: [
        {
          id: "s1",
          op: "rename_app",
          class: "metadata_only",
          description: `Rename app "${existing.apiName}" -> "${nextApiName}" (${existing.label} -> ${nextLabel})`,
          sql: [],
        },
      ],
      appliedBy,
    });

    const updated = await findAppById(trx, appId);
    if (!updated) {
      throw new MetadataError("APP_NOT_FOUND", `App "${appId}" not found after update`);
    }
    return updated;
  });
}
