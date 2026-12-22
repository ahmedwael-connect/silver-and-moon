import type { AuthUser, StatButton, StatButtonOverride } from "@erp/shared";
import type { DbClient } from "../db/client.js";

export interface IncomingRelationRow {
  target_model_id: string;
  model_id: string;
  app_api_name: string;
  model_api_name: string;
  model_label: string;
  field_api_name: string;
}

export interface DiscoverStatButtonsInput {
  modelId: string;
  user: AuthUser;
  overrides?: readonly StatButtonOverride[];
}

function buildButtonsFromRows(
  rows: readonly IncomingRelationRow[],
  readableModelIds: ReadonlySet<string>,
  overrides?: readonly StatButtonOverride[],
): StatButton[] {
  const overrideMap = new Map<string, StatButtonOverride>();
  if (overrides) {
    for (const ov of overrides) {
      overrideMap.set(`${ov.appApiName}.${ov.modelApiName}.${ov.filterFieldApiName}`, ov);
    }
  }

  const buttons: StatButton[] = [];
  for (const row of rows) {
    if (!readableModelIds.has(row.model_id)) continue;
    const key = `${row.app_api_name}.${row.model_api_name}.${row.field_api_name}`;
    const ov = overrideMap.get(key);
    if (ov?.hidden) continue;

    buttons.push({
      key,
      app: row.app_api_name,
      model: row.model_api_name,
      filterField: row.field_api_name,
      label: ov?.label ?? row.model_label,
      ...(ov?.icon ? { icon: ov.icon } : {}),
      ...(ov?.position !== undefined ? { position: ov.position } : {}),
    });
  }

  buttons.sort((a, b) => {
    const posA = a.position ?? Number.MAX_SAFE_INTEGER;
    const posB = b.position ?? Number.MAX_SAFE_INTEGER;
    if (posA !== posB) return posA - posB;
    return a.label.localeCompare(b.label);
  });

  return buttons;
}

/**
 * Discovers active `many_to_one` inverse relations pointing to every target model
 * in a single batched query for the catalog.
 */
export async function resolveStatButtonsBatch(
  db: DbClient,
  input: {
    modelIds: readonly string[];
    user: AuthUser;
    overridesByModelId: ReadonlyMap<string, readonly StatButtonOverride[] | undefined>;
    readableModelIds: ReadonlySet<string>;
  },
): Promise<Map<string, StatButton[]>> {
  const result = new Map<string, StatButton[]>();
  if (input.modelIds.length === 0) {
    return result;
  }

  const incomingRows = await db
    .selectFrom("_sys_relations as rel")
    .innerJoin("_sys_fields as f", "f.id", "rel.field_id")
    .innerJoin("_sys_models as m", "m.id", "f.model_id")
    .innerJoin("_sys_apps as a", "a.id", "m.app_id")
    .select([
      "rel.target_model_id",
      "m.id as model_id",
      "a.api_name as app_api_name",
      "m.api_name as model_api_name",
      "m.label as model_label",
      "f.api_name as field_api_name",
    ])
    .where("rel.target_model_id", "in", input.modelIds)
    .where("rel.kind", "=", "many_to_one")
    .where("f.status", "=", "active")
    .where("m.status", "=", "active")
    .where("a.installed_state", "=", "installed")
    .orderBy("m.label", "asc")
    .orderBy("f.api_name", "asc")
    .execute();

  const grouped = new Map<string, IncomingRelationRow[]>();
  for (const row of incomingRows) {
    const list = grouped.get(row.target_model_id) ?? [];
    list.push(row);
    grouped.set(row.target_model_id, list);
  }

  for (const targetModelId of input.modelIds) {
    const rows = grouped.get(targetModelId) ?? [];
    if (rows.length === 0) {
      result.set(targetModelId, []);
      continue;
    }
    const overrides = input.overridesByModelId.get(targetModelId);
    result.set(targetModelId, buildButtonsFromRows(rows, input.readableModelIds, overrides));
  }

  return result;
}

/**
 * Discovers active `many_to_one` inverse relations pointing to `modelId` across
 * installed apps, filters them to models the user can read, and applies optional
 * Builder overrides (`hidden`, `label`, `icon`, `position`).
 */
export async function resolveStatButtonsForModel(
  db: DbClient,
  input: DiscoverStatButtonsInput,
): Promise<StatButton[]> {
  const { modelId, user, overrides } = input;
  const isAdmin = user.roles.includes("admin");

  const incomingRows = await db
    .selectFrom("_sys_relations as rel")
    .innerJoin("_sys_fields as f", "f.id", "rel.field_id")
    .innerJoin("_sys_models as m", "m.id", "f.model_id")
    .innerJoin("_sys_apps as a", "a.id", "m.app_id")
    .select([
      "rel.target_model_id",
      "m.id as model_id",
      "a.api_name as app_api_name",
      "m.api_name as model_api_name",
      "m.label as model_label",
      "f.api_name as field_api_name",
    ])
    .where("rel.target_model_id", "=", modelId)
    .where("rel.kind", "=", "many_to_one")
    .where("f.status", "=", "active")
    .where("m.status", "=", "active")
    .where("a.installed_state", "=", "installed")
    .orderBy("m.label", "asc")
    .orderBy("f.api_name", "asc")
    .execute();

  if (incomingRows.length === 0) {
    return [];
  }

  let readableModelIds: Set<string>;
  if (isAdmin) {
    readableModelIds = new Set(incomingRows.map((r) => r.model_id));
  } else if (user.roles.length === 0) {
    readableModelIds = new Set();
  } else {
    const modelIds = Array.from(new Set(incomingRows.map((r) => r.model_id)));
    const permRows = await db
      .selectFrom("_sys_permissions")
      .select(["model_id", "can_read"])
      .where("model_id", "in", modelIds)
      .where("role", "in", user.roles)
      .execute();
    readableModelIds = new Set(permRows.filter((p) => Boolean(p.can_read)).map((p) => p.model_id));
  }

  return buildButtonsFromRows(incomingRows, readableModelIds, overrides);
}
