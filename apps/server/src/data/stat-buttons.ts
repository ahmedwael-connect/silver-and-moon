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

interface CustomTargetRow {
  model_id: string;
  app_api_name: string;
  model_api_name: string;
  model_label: string;
}

export interface DiscoverStatButtonsInput {
  modelId: string;
  user: AuthUser;
  overrides?: readonly StatButtonOverride[];
}

function statButtonKey(app: string, model: string, filterField: string): string {
  return `${app}.${model}.${filterField}`;
}

function attachOverrideFields(base: StatButton, ov: StatButtonOverride | undefined): StatButton {
  if (!ov) return base;
  return {
    ...base,
    ...(ov.icon ? { icon: ov.icon } : {}),
    ...(ov.position !== undefined ? { position: ov.position } : {}),
    ...(ov.domain !== undefined ? { domain: ov.domain } : {}),
    ...(ov.visibleWhen !== undefined ? { visibleWhen: ov.visibleWhen } : {}),
    ...(ov.hideWhenZero !== undefined ? { hideWhenZero: ov.hideWhenZero } : {}),
    ...(ov.isCustom !== undefined ? { isCustom: ov.isCustom } : {}),
    ...(ov.metric ? { metric: ov.metric } : {}),
    ...(ov.metricField ? { metricField: ov.metricField } : {}),
    ...(ov.metricFormat ? { metricFormat: ov.metricFormat } : {}),
    ...(ov.accent ? { accent: ov.accent } : {}),
    ...(ov.openSingleDirectly !== undefined ? { openSingleDirectly: ov.openSingleDirectly } : {}),
  };
}

function getActiveCustomOverrides(
  overrides: readonly StatButtonOverride[] | undefined,
): StatButtonOverride[] {
  if (!overrides) return [];
  return overrides.filter((ov) => ov.isCustom === true && !ov.hidden);
}

function buildButtonsFromRows(
  rows: readonly IncomingRelationRow[],
  readableModelIds: ReadonlySet<string>,
  overrides?: readonly StatButtonOverride[],
  customTargetByAppModel?: ReadonlyMap<string, CustomTargetRow>,
): StatButton[] {
  const overrideMap = new Map<string, StatButtonOverride>();
  if (overrides) {
    for (const ov of overrides) {
      overrideMap.set(statButtonKey(ov.appApiName, ov.modelApiName, ov.filterFieldApiName), ov);
    }
  }

  const seenKeys = new Set<string>();
  const buttons: StatButton[] = [];
  for (const row of rows) {
    if (!readableModelIds.has(row.model_id)) continue;
    const key = statButtonKey(row.app_api_name, row.model_api_name, row.field_api_name);
    seenKeys.add(key);
    const ov = overrideMap.get(key);
    if (ov?.hidden) continue;

    buttons.push(
      attachOverrideFields(
        {
          key,
          app: row.app_api_name,
          model: row.model_api_name,
          filterField: row.field_api_name,
          label: ov?.label ?? row.model_label,
        },
        ov,
      ),
    );
  }

  // Append validated custom manual Smart Buttons if target model exists and is readable.
  if (customTargetByAppModel) {
    for (const ov of getActiveCustomOverrides(overrides)) {
      const key = statButtonKey(ov.appApiName, ov.modelApiName, ov.filterFieldApiName);
      if (seenKeys.has(key)) continue;
      const target = customTargetByAppModel.get(`${ov.appApiName}.${ov.modelApiName}`);
      if (!target || !readableModelIds.has(target.model_id)) continue;
      seenKeys.add(key);

      buttons.push(
        attachOverrideFields(
          {
            key,
            app: target.app_api_name,
            model: target.model_api_name,
            filterField: ov.filterFieldApiName,
            label: ov.label ?? target.model_label,
            isCustom: true,
          },
          ov,
        ),
      );
    }
  }

  buttons.sort((a, b) => {
    const posA = a.position ?? Number.MAX_SAFE_INTEGER;
    const posB = b.position ?? Number.MAX_SAFE_INTEGER;
    if (posA !== posB) return posA - posB;
    return a.label.localeCompare(b.label);
  });

  return buttons;
}

async function resolveCustomTargets(
  db: DbClient,
  customOverrides: readonly StatButtonOverride[],
): Promise<Map<string, CustomTargetRow>> {
  const map = new Map<string, CustomTargetRow>();
  if (customOverrides.length === 0) return map;

  const appNames = Array.from(new Set(customOverrides.map((ov) => ov.appApiName)));
  const modelNames = Array.from(new Set(customOverrides.map((ov) => ov.modelApiName)));

  const rows = await db
    .selectFrom("_sys_models as m")
    .innerJoin("_sys_apps as a", "a.id", "m.app_id")
    .select([
      "m.id as model_id",
      "a.api_name as app_api_name",
      "m.api_name as model_api_name",
      "m.label as model_label",
    ])
    .where("a.api_name", "in", appNames)
    .where("m.api_name", "in", modelNames)
    .where("m.status", "=", "active")
    .where("a.installed_state", "=", "installed")
    .execute();

  for (const row of rows) {
    map.set(`${row.app_api_name}.${row.model_api_name}`, row);
  }
  return map;
}

/**
 * Discovers active `many_to_one` inverse relations pointing to every target model
 * in a single batched query for the catalog, and appends validated custom Smart Buttons.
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

  const allCustomOverrides: StatButtonOverride[] = [];
  for (const targetModelId of input.modelIds) {
    allCustomOverrides.push(
      ...getActiveCustomOverrides(input.overridesByModelId.get(targetModelId)),
    );
  }
  const customTargetByAppModel = await resolveCustomTargets(db, allCustomOverrides);

  for (const targetModelId of input.modelIds) {
    const rows = grouped.get(targetModelId) ?? [];
    const overrides = input.overridesByModelId.get(targetModelId);
    const hasCustom = getActiveCustomOverrides(overrides).length > 0;
    if (rows.length === 0 && !hasCustom) {
      result.set(targetModelId, []);
      continue;
    }
    result.set(
      targetModelId,
      buildButtonsFromRows(rows, input.readableModelIds, overrides, customTargetByAppModel),
    );
  }

  return result;
}

/**
 * Discovers active `many_to_one` inverse relations pointing to `modelId` across
 * installed apps, filters them to models the user can read, merges Builder overrides
 * (including `domain`, `visibleWhen`, `metric`, `accent`, `openSingleDirectly`),
 * and appends validated custom manual Smart Buttons.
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

  const customOverrides = getActiveCustomOverrides(overrides);
  if (incomingRows.length === 0 && customOverrides.length === 0) {
    return [];
  }

  const customTargetByAppModel = await resolveCustomTargets(db, customOverrides);

  const candidateModelIds = Array.from(
    new Set([
      ...incomingRows.map((r) => r.model_id),
      ...Array.from(customTargetByAppModel.values()).map((r) => r.model_id),
    ]),
  );

  let readableModelIds: Set<string>;
  if (isAdmin) {
    readableModelIds = new Set(candidateModelIds);
  } else if (user.roles.length === 0 || candidateModelIds.length === 0) {
    readableModelIds = new Set();
  } else {
    const permRows = await db
      .selectFrom("_sys_permissions")
      .select(["model_id", "can_read"])
      .where("model_id", "in", candidateModelIds)
      .where("role", "in", user.roles)
      .execute();
    readableModelIds = new Set(permRows.filter((p) => Boolean(p.can_read)).map((p) => p.model_id));
  }

  return buildButtonsFromRows(incomingRows, readableModelIds, overrides, customTargetByAppModel);
}
