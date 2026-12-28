import {
  canonicalizeSmappJson,
  type DesiredFieldSpec,
  type DesiredModelSpec,
  type ModelExtensionActionInput,
  type ModelExtensionDto,
  type ModelExtensionFieldInput,
  type ModelExtensionScriptInput,
  type ModelSettings,
  type ParsedCreateModelExtensionInput,
  type ParsedUpdateModelExtensionInput,
  type SmappField,
  type SmappFormLayoutPatch,
  type StatButtonOverride,
} from "@erp/shared";
import { type Kysely, sql } from "kysely";
import type { Database } from "../db/client.js";
import {
  applyFormLayoutPatchesIdempotent,
  buildExtensionFieldConfig,
  isOwnedByExtension,
  makeExtensionRecordId,
  mergeStatButtonsIdempotent,
  removeStatButtonsByKeys,
  revertFormLayoutPatches,
  statButtonKey,
} from "../packages/model-extensions.js";
import { assertAppUnlocked } from "../packages/locks.js";
import { compileScriptSource } from "../scripting/compiler.js";
import { generateId } from "./ids.js";
import { applyModelChangeInTrx } from "./rebuild/executor.js";
import { planModelChange } from "./rebuild/planner.js";
import { type DbExecutor, getModelWithFields } from "./repository.js";

export class ModelExtensionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "ModelExtensionError";
  }
}

export interface ModelExtensionActor {
  id: string | null;
}

function isRelationFieldType(type: string): boolean {
  return type === "many_to_one" || type === "one_to_many" || type === "many_to_many";
}

function parseJsonArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function toSmappField(f: ModelExtensionFieldInput): SmappField {
  return {
    apiName: f.apiName,
    label: f.label,
    type: f.type,
    required: f.required ?? false,
    unique: f.unique ?? false,
    config: f.config ?? {},
    ...(f.relation
      ? {
          relation: {
            targetAppApiName: f.relation.targetAppApiName,
            targetModelApiName: f.relation.targetModelApiName,
            onDelete: f.relation.onDelete ?? "set_null",
            ...(f.relation.kind ? { kind: f.relation.kind } : {}),
            ...(f.relation.inverseFieldApiName
              ? { inverseFieldApiName: f.relation.inverseFieldApiName }
              : {}),
            ...(f.relation.columns ? { columns: f.relation.columns } : {}),
            ...(f.relation.sumColumns ? { sumColumns: f.relation.sumColumns } : {}),
          },
        }
      : {}),
  };
}

async function resolveTargetModel(
  db: DbExecutor,
  extendingAppId: string,
  input: {
    targetModelId?: string;
    targetAppApiName?: string;
    targetModelApiName?: string;
  },
): Promise<{
  id: string;
  appId: string;
  apiName: string;
  label: string;
  appApiName: string;
  appLocked: boolean;
}> {
  let query = db
    .selectFrom("_sys_models")
    .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
    .select([
      "_sys_models.id as id",
      "_sys_models.app_id as app_id",
      "_sys_models.api_name as api_name",
      "_sys_models.label as label",
      "_sys_apps.api_name as app_api_name",
      "_sys_apps.is_locked as app_locked",
    ])
    .where("_sys_models.status", "=", "active");

  if (input.targetModelId) {
    query = query.where("_sys_models.id", "=", input.targetModelId);
  } else {
    query = query
      .where("_sys_apps.api_name", "=", input.targetAppApiName ?? "")
      .where("_sys_models.api_name", "=", input.targetModelApiName ?? "");
  }

  const row = await query.executeTakeFirst();
  if (!row) {
    throw new ModelExtensionError(
      "TARGET_MODEL_NOT_FOUND",
      "Target model for extension was not found",
      404,
    );
  }
  if (row.app_id === extendingAppId) {
    throw new ModelExtensionError(
      "SAME_APP_EXTENSION",
      "An app cannot extend one of its own models; add fields directly instead",
      400,
    );
  }
  return {
    id: row.id,
    appId: row.app_id,
    apiName: row.api_name,
    label: row.label,
    appApiName: row.app_api_name,
    appLocked: row.app_locked,
  };
}

async function resolveRelationTargetModelId(
  trx: DbExecutor,
  targetAppApiName: string,
  targetModelApiName: string,
): Promise<string | undefined> {
  const row = await trx
    .selectFrom("_sys_models")
    .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
    .select("_sys_models.id as id")
    .where("_sys_apps.api_name", "=", targetAppApiName)
    .where("_sys_models.api_name", "=", targetModelApiName)
    .where("_sys_models.status", "=", "active")
    .executeTakeFirst();
  return row?.id;
}

async function loadExtensionDto(
  db: DbExecutor,
  extRow: {
    id: string;
    extending_app_id: string;
    target_model_id: string;
    owned_field_ids: unknown;
    form_layout_patches: unknown;
    stat_buttons: unknown;
    owned_script_ids: unknown;
    owned_action_ids: unknown;
    created_at: Date;
    updated_at: Date;
  },
  extendingAppApiName: string,
): Promise<ModelExtensionDto | null> {
  const targetModel = await db
    .selectFrom("_sys_models")
    .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
    .select([
      "_sys_models.id as id",
      "_sys_models.api_name as api_name",
      "_sys_models.label as label",
      "_sys_apps.api_name as app_api_name",
      "_sys_apps.is_locked as app_locked",
    ])
    .where("_sys_models.id", "=", extRow.target_model_id)
    .executeTakeFirst();
  if (!targetModel) return null;

  const ownedFieldIds = parseJsonArray<string>(extRow.owned_field_ids).filter(
    (id): id is string => typeof id === "string",
  );
  const ownedScriptIds = parseJsonArray<string>(extRow.owned_script_ids).filter(
    (id): id is string => typeof id === "string",
  );
  const ownedActionIds = parseJsonArray<string>(extRow.owned_action_ids).filter(
    (id): id is string => typeof id === "string",
  );

  const fields: ModelExtensionDto["fields"] = [];
  if (ownedFieldIds.length > 0) {
    const fRows = await db
      .selectFrom("_sys_fields")
      .leftJoin("_sys_relations", "_sys_relations.field_id", "_sys_fields.id")
      .select([
        "_sys_fields.id",
        "_sys_fields.api_name",
        "_sys_fields.label",
        "_sys_fields.type",
        "_sys_fields.required",
        "_sys_fields.is_unique",
        "_sys_fields.config",
        "_sys_relations.target_model_id",
        "_sys_relations.on_delete",
        "_sys_relations.kind as relation_kind",
        "_sys_relations.inverse_field_id",
      ])
      .where("_sys_fields.id", "in", ownedFieldIds)
      .where("_sys_fields.status", "=", "active")
      .orderBy("_sys_fields.position", "asc")
      .execute();

    for (const f of fRows) {
      let relation: ModelExtensionDto["fields"][number]["relation"];
      if (f.target_model_id) {
        const relTarget = await db
          .selectFrom("_sys_models")
          .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
          .select(["_sys_models.api_name as model_api_name", "_sys_apps.api_name as app_api_name"])
          .where("_sys_models.id", "=", f.target_model_id)
          .executeTakeFirst();
        if (relTarget) {
          let inverseFieldApiName: string | undefined;
          if (f.inverse_field_id) {
            const inv = await db
              .selectFrom("_sys_fields")
              .select("api_name")
              .where("id", "=", f.inverse_field_id)
              .executeTakeFirst();
            inverseFieldApiName = inv?.api_name;
          }
          const cfg = (f.config ?? {}) as Record<string, unknown>;
          relation = {
            targetAppApiName: relTarget.app_api_name,
            targetModelApiName: relTarget.model_api_name,
            onDelete: f.on_delete ?? "set_null",
            ...(f.relation_kind ? { kind: f.relation_kind } : {}),
            ...(inverseFieldApiName ? { inverseFieldApiName } : {}),
            ...(Array.isArray(cfg.columns)
              ? { columns: cfg.columns.filter((c): c is string => typeof c === "string") }
              : {}),
            ...(Array.isArray(cfg.sumColumns)
              ? { sumColumns: cfg.sumColumns.filter((c): c is string => typeof c === "string") }
              : {}),
          };
        }
      }
      const rawCfg = (f.config ?? {}) as Record<string, unknown>;
      const cleanedCfg: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(rawCfg)) {
        if (k === "targetModelId" || k === "inverseFieldId" || k === "onDelete") continue;
        cleanedCfg[k] = v;
      }
      fields.push({
        apiName: f.api_name,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.is_unique,
        config: cleanedCfg,
        ...(relation ? { relation } : {}),
      });
    }
  }

  const scripts: ModelExtensionDto["scripts"] = [];
  const scriptIdToName = new Map<string, string>();
  if (ownedScriptIds.length > 0) {
    const sRows = await db
      .selectFrom("_sys_scripts")
      .select(["id", "name", "label", "trigger", "source_ts", "enabled"])
      .where("id", "in", ownedScriptIds)
      .execute();
    for (const s of sRows) {
      scriptIdToName.set(s.id, s.name);
      scripts.push({
        name: s.name,
        label: s.label,
        trigger: s.trigger,
        source: s.source_ts,
        enabled: s.enabled,
      });
    }
  }

  const actions: ModelExtensionDto["actions"] = [];
  if (ownedActionIds.length > 0) {
    const aRows = await db
      .selectFrom("_sys_actions")
      .select([
        "id",
        "script_id",
        "name",
        "label",
        "placement",
        "form_location",
        "variant",
        "confirm_message",
      ])
      .where("id", "in", ownedActionIds)
      .execute();
    for (const a of aRows) {
      let scriptName = scriptIdToName.get(a.script_id);
      if (!scriptName) {
        const s = await db
          .selectFrom("_sys_scripts")
          .select("name")
          .where("id", "=", a.script_id)
          .executeTakeFirst();
        scriptName = s?.name;
      }
      if (!scriptName) continue;
      actions.push({
        name: a.name,
        label: a.label,
        scriptName,
        placement: a.placement,
        formLocation: a.form_location,
        variant: a.variant,
        ...(a.confirm_message !== null ? { confirmMessage: a.confirm_message } : {}),
      });
    }
  }

  return {
    id: extRow.id,
    extendingAppId: extRow.extending_app_id,
    extendingAppApiName,
    targetModelId: extRow.target_model_id,
    targetAppApiName: targetModel.app_api_name,
    targetModelApiName: targetModel.api_name,
    targetModelLabel: targetModel.label,
    targetAppLocked: targetModel.app_locked,
    ownedFieldIds,
    fields,
    formLayoutPatches: parseJsonArray<SmappFormLayoutPatch>(extRow.form_layout_patches),
    statButtons: parseJsonArray<StatButtonOverride>(extRow.stat_buttons),
    scripts,
    actions,
    createdAt: extRow.created_at.toISOString(),
    updatedAt: extRow.updated_at.toISOString(),
  };
}

export async function listAppExtensions(
  db: Kysely<Database>,
  appId: string,
): Promise<ModelExtensionDto[]> {
  const app = await db
    .selectFrom("_sys_apps")
    .select(["id", "api_name"])
    .where("id", "=", appId)
    .executeTakeFirst();
  if (!app) {
    throw new ModelExtensionError("APP_NOT_FOUND", `App "${appId}" not found`, 404);
  }

  const rows = await db
    .selectFrom("_sys_model_extensions")
    .select([
      "id",
      "extending_app_id",
      "target_model_id",
      "owned_field_ids",
      "form_layout_patches",
      "stat_buttons",
      "owned_script_ids",
      "owned_action_ids",
      "created_at",
      "updated_at",
    ])
    .where("extending_app_id", "=", appId)
    .orderBy("created_at", "asc")
    .execute();

  const result: ModelExtensionDto[] = [];
  for (const row of rows) {
    const dto = await loadExtensionDto(db, row, app.api_name);
    if (dto) result.push(dto);
  }
  return result;
}

async function applyExtensionChangesInTrx(
  trx: DbExecutor,
  extendingApp: { id: string; apiName: string },
  targetModel: { id: string; appId: string; apiName: string; appApiName: string },
  existingRow: {
    id: string;
    owned_field_ids: unknown;
    form_layout_patches: unknown;
    stat_buttons: unknown;
    owned_script_ids: unknown;
    owned_action_ids: unknown;
  } | null,
  input: {
    fields?: ModelExtensionFieldInput[];
    formLayoutPatches?: SmappFormLayoutPatch[];
    statButtons?: StatButtonOverride[];
    scripts?: ModelExtensionScriptInput[];
    actions?: ModelExtensionActionInput[];
  },
  actorId: string | null,
): Promise<ModelExtensionDto> {
  const prevOwnedFieldIds = new Set(
    parseJsonArray<string>(existingRow?.owned_field_ids).filter(
      (id): id is string => typeof id === "string",
    ),
  );
  const prevPatches = parseJsonArray<SmappFormLayoutPatch>(existingRow?.form_layout_patches);
  const prevStatButtons = parseJsonArray<StatButtonOverride>(existingRow?.stat_buttons);
  const prevScriptIds = parseJsonArray<string>(existingRow?.owned_script_ids).filter(
    (id): id is string => typeof id === "string",
  );
  const prevActionIds = parseJsonArray<string>(existingRow?.owned_action_ids).filter(
    (id): id is string => typeof id === "string",
  );

  // 1. Additive / updated extension-owned fields via M2 planner/executor
  const nextOwnedFieldIds = new Set(prevOwnedFieldIds);
  if (input.fields !== undefined) {
    const currentModel = await getModelWithFields(trx, targetModel.id);
    if (!currentModel) {
      throw new ModelExtensionError("TARGET_MODEL_NOT_FOUND", "Target model not found", 404);
    }
    const existingByApi = new Map(currentModel.fields.map((f) => [f.apiName, f]));
    const desiredFields: DesiredFieldSpec[] = currentModel.fields.map((ef) => ({
      id: ef.id,
      apiName: ef.apiName,
      label: ef.label,
      type: ef.type,
      required: ef.required,
      unique: ef.unique,
      config: ef.config,
    }));

    const desiredById = new Map(desiredFields.map((f, i) => [f.id ?? "", i]));
    const incomingFieldApiNames: string[] = [];
    let schemaChanged = false;

    for (const inf of input.fields) {
      incomingFieldApiNames.push(inf.apiName);
      const smappField = toSmappField(inf);
      let relTargetModelId: string | undefined;
      if (isRelationFieldType(inf.type) && inf.relation) {
        relTargetModelId = await resolveRelationTargetModelId(
          trx,
          inf.relation.targetAppApiName,
          inf.relation.targetModelApiName,
        );
      }
      let relInverseFieldId: string | undefined;
      if (inf.type === "one_to_many" && relTargetModelId && inf.relation?.inverseFieldApiName) {
        const inv = await trx
          .selectFrom("_sys_fields")
          .select("id")
          .where("model_id", "=", relTargetModelId)
          .where("api_name", "=", inf.relation.inverseFieldApiName)
          .where("status", "=", "active")
          .executeTakeFirst();
        relInverseFieldId = inv?.id;
      }
      const nextConfig = buildExtensionFieldConfig(smappField, relTargetModelId, relInverseFieldId);

      const existingField = existingByApi.get(inf.apiName);
      if (existingField) {
        // Never mutate base fields or fields not owned by this extension
        if (prevOwnedFieldIds.has(existingField.id)) {
          const idx = desiredById.get(existingField.id);
          if (idx !== undefined) {
            const cur = desiredFields[idx];
            if (
              cur &&
              (cur.label !== inf.label ||
                cur.required !== (inf.required ?? false) ||
                cur.unique !== (inf.unique ?? false) ||
                canonicalizeSmappJson(cur.config) !== canonicalizeSmappJson(nextConfig))
            ) {
              desiredFields[idx] = {
                ...cur,
                label: inf.label,
                required: inf.required ?? false,
                unique: inf.unique ?? false,
                config: nextConfig,
              };
              schemaChanged = true;
            }
          }
        }
      } else {
        desiredFields.push({
          clientKey: `ext_${inf.apiName}`,
          apiName: inf.apiName,
          label: inf.label,
          type: inf.type,
          required: inf.required ?? false,
          unique: inf.unique ?? false,
          config: nextConfig,
        });
        schemaChanged = true;
      }
    }

    if (schemaChanged) {
      const desiredSpec: DesiredModelSpec = {
        apiName: currentModel.apiName,
        label: currentModel.label,
        fields: desiredFields,
      };
      // Note: allowPackageManaged is false so base/vendor fields on locked targets can NEVER be altered
      const m2Plan = await planModelChange(trx, targetModel.id, desiredSpec);
      if (!m2Plan.isNoop) {
        const ack =
          m2Plan.highestClass === "destructive"
            ? ("destructive" as const)
            : m2Plan.highestClass === "needs_confirmation"
              ? ("needs_confirmation" as const)
              : undefined;
        await applyModelChangeInTrx(trx, targetModel.id, desiredSpec, m2Plan.planHash, ack, {
          appliedBy: actorId,
        });
      }

      const afterModel = await getModelWithFields(trx, targetModel.id);
      if (afterModel) {
        const afterByApi = new Map(afterModel.fields.map((f) => [f.apiName, f]));
        for (const apiName of incomingFieldApiNames) {
          const added = afterByApi.get(apiName);
          if (added && !existingByApi.has(apiName)) {
            nextOwnedFieldIds.add(added.id);
          }
        }
      }
    }
  }

  // 2. Scripts (ext_<app>__<16hex>)
  const nextScriptIds = new Set<string>(prevScriptIds);
  const scriptNameToId = new Map<string, string>();
  if (input.scripts !== undefined) {
    const keptScriptIds = new Set<string>();
    for (const sc of input.scripts) {
      const compiledJs = await compileScriptSource(sc.source, {
        trigger: sc.trigger,
        resolveLibrary: async (libName) => {
          const libRow = await trx
            .selectFrom("_sys_scripts")
            .select(["name", "source_ts"])
            .where("app_id", "=", targetModel.appId)
            .where("name", "=", libName)
            .where("trigger", "=", "library")
            .where("enabled", "=", true)
            .executeTakeFirst();
          return libRow ? { name: libRow.name, sourceTs: libRow.source_ts } : null;
        },
      });

      const existingScript = await trx
        .selectFrom("_sys_scripts")
        .select(["id", "revision", "source_ts", "compiled_js"])
        .where("app_id", "=", targetModel.appId)
        .where("name", "=", sc.name)
        .executeTakeFirst();

      if (existingScript) {
        if (!isOwnedByExtension(existingScript.id, extendingApp.apiName)) {
          throw new ModelExtensionError(
            "EXTENSION_SCRIPT_COLLISION",
            `Script "${sc.name}" collides with an existing script on "${targetModel.appApiName}" not owned by "${extendingApp.apiName}"`,
            409,
          );
        }
        await trx
          .updateTable("_sys_scripts")
          .set({
            model_id: targetModel.id,
            label: sc.label ?? sc.name,
            trigger: sc.trigger,
            source_ts: sc.source,
            compiled_js: compiledJs,
            enabled: sc.enabled ?? true,
            revision: existingScript.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingScript.id)
          .execute();
        keptScriptIds.add(existingScript.id);
        scriptNameToId.set(sc.name, existingScript.id);
      } else {
        const scriptId = makeExtensionRecordId(extendingApp.apiName);
        await trx
          .insertInto("_sys_scripts")
          .values({
            id: scriptId,
            app_id: targetModel.appId,
            model_id: targetModel.id,
            name: sc.name,
            label: sc.label ?? sc.name,
            trigger: sc.trigger,
            watch_fields: null,
            source_ts: sc.source,
            compiled_js: compiledJs,
            sealed: false,
            package_managed: false,
            enabled: sc.enabled ?? true,
            sdk_version: null,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
        keptScriptIds.add(scriptId);
        scriptNameToId.set(sc.name, scriptId);
      }
    }

    // Delete any previously owned scripts that were removed in PATCH (only after actions are updated if referenced)
    nextScriptIds.clear();
    for (const sid of keptScriptIds) {
      nextScriptIds.add(sid);
    }
  } else {
    // Load existing owned script names for action linking
    if (prevScriptIds.length > 0) {
      const sRows = await trx
        .selectFrom("_sys_scripts")
        .select(["id", "name"])
        .where("id", "in", prevScriptIds)
        .execute();
      for (const s of sRows) {
        scriptNameToId.set(s.name, s.id);
      }
    }
  }

  // 3. Actions (ext_<app>__<16hex>)
  const nextActionIds = new Set<string>(prevActionIds);
  if (input.actions !== undefined) {
    const keptActionIds = new Set<string>();
    for (const act of input.actions) {
      let scriptId = scriptNameToId.get(act.scriptName);
      if (!scriptId) {
        const targetScript = await trx
          .selectFrom("_sys_scripts")
          .select("id")
          .where("app_id", "=", targetModel.appId)
          .where("name", "=", act.scriptName)
          .executeTakeFirst();
        scriptId = targetScript?.id;
      }
      if (!scriptId) {
        throw new ModelExtensionError(
          "ACTION_SCRIPT_NOT_FOUND",
          `Action "${act.name}" references unknown script "${act.scriptName}"`,
          400,
        );
      }

      const existingAction = await trx
        .selectFrom("_sys_actions")
        .select(["id", "revision"])
        .where("model_id", "=", targetModel.id)
        .where("name", "=", act.name)
        .executeTakeFirst();

      if (existingAction) {
        if (!isOwnedByExtension(existingAction.id, extendingApp.apiName)) {
          throw new ModelExtensionError(
            "EXTENSION_ACTION_COLLISION",
            `Action "${act.name}" collides with an existing action on "${targetModel.appApiName}.${targetModel.apiName}"`,
            409,
          );
        }
        await trx
          .updateTable("_sys_actions")
          .set({
            script_id: scriptId,
            label: act.label,
            placement: act.placement ?? "form",
            form_location: act.formLocation ?? "bar",
            variant: act.variant ?? "default",
            confirm_message: act.confirmMessage ?? null,
            revision: existingAction.revision + 1,
            updated_by: actorId,
            updated_at: new Date(),
          })
          .where("id", "=", existingAction.id)
          .execute();
        keptActionIds.add(existingAction.id);
      } else {
        const actionId = makeExtensionRecordId(extendingApp.apiName);
        await trx
          .insertInto("_sys_actions")
          .values({
            id: actionId,
            app_id: targetModel.appId,
            model_id: targetModel.id,
            script_id: scriptId,
            name: act.name,
            label: act.label,
            placement: act.placement ?? "form",
            form_location: act.formLocation ?? "bar",
            variant: act.variant ?? "default",
            required_permission: "update",
            allowed_roles: sql`'[]'::jsonb`,
            visibility_expr: null,
            confirm_title: null,
            confirm_message: act.confirmMessage ?? null,
            position: 0,
            package_managed: false,
            enabled: true,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .execute();
        keptActionIds.add(actionId);
      }
    }

    for (const oldAid of prevActionIds) {
      if (!keptActionIds.has(oldAid) && isOwnedByExtension(oldAid, extendingApp.apiName)) {
        await trx.deleteFrom("_sys_actions").where("id", "=", oldAid).execute();
      }
    }
    nextActionIds.clear();
    for (const aid of keptActionIds) {
      nextActionIds.add(aid);
    }
  }

  // Now remove orphaned scripts that are no longer in nextScriptIds
  if (input.scripts !== undefined) {
    for (const oldSid of prevScriptIds) {
      if (!nextScriptIds.has(oldSid) && isOwnedByExtension(oldSid, extendingApp.apiName)) {
        await trx.deleteFrom("_sys_scripts").where("id", "=", oldSid).execute();
      }
    }
  }

  // 4. Target model settings: formLayoutPatches & statButtons
  const nextPatches = input.formLayoutPatches ?? prevPatches;
  const nextStatButtons = input.statButtons ?? prevStatButtons;

  if (input.formLayoutPatches !== undefined || input.statButtons !== undefined) {
    const modelNow = await getModelWithFields(trx, targetModel.id);
    if (modelNow) {
      const fieldApiToId = new Map(modelNow.fields.map((f) => [f.apiName, f.id]));
      const nextSettings: ModelSettings = { ...modelNow.settings };

      if (input.formLayoutPatches !== undefined) {
        const reverted = existingRow
          ? revertFormLayoutPatches(nextSettings.formLayout, prevPatches, fieldApiToId)
          : nextSettings.formLayout;
        nextSettings.formLayout = applyFormLayoutPatchesIdempotent(
          reverted,
          nextPatches,
          fieldApiToId,
        );
      }

      if (input.statButtons !== undefined) {
        const prevKeys = new Set(prevStatButtons.map(statButtonKey));
        const stripped = removeStatButtonsByKeys(nextSettings.statButtons, prevKeys);
        nextSettings.statButtons = mergeStatButtonsIdempotent(stripped, nextStatButtons);
      }

      if (canonicalizeSmappJson(nextSettings) !== canonicalizeSmappJson(modelNow.settings)) {
        await trx
          .updateTable("_sys_models")
          .set({ settings: sql`${JSON.stringify(nextSettings)}::jsonb` })
          .where("id", "=", targetModel.id)
          .execute();
      }
    }
  }

  // 5. Persist _sys_model_extensions row + _sys_change_log
  let extId: string;
  const now = new Date();
  if (existingRow) {
    extId = existingRow.id;
    await trx
      .updateTable("_sys_model_extensions")
      .set({
        owned_field_ids: sql`${JSON.stringify(Array.from(nextOwnedFieldIds))}::jsonb`,
        form_layout_patches: sql`${JSON.stringify(nextPatches)}::jsonb`,
        stat_buttons: sql`${JSON.stringify(nextStatButtons)}::jsonb`,
        owned_script_ids: sql`${JSON.stringify(Array.from(nextScriptIds))}::jsonb`,
        owned_action_ids: sql`${JSON.stringify(Array.from(nextActionIds))}::jsonb`,
        updated_at: now,
      })
      .where("id", "=", extId)
      .execute();
  } else {
    extId = generateId();
    await trx
      .insertInto("_sys_model_extensions")
      .values({
        id: extId,
        extending_app_id: extendingApp.id,
        target_model_id: targetModel.id,
        owned_field_ids: sql`${JSON.stringify(Array.from(nextOwnedFieldIds))}::jsonb`,
        form_layout_patches: sql`${JSON.stringify(nextPatches)}::jsonb`,
        stat_buttons: sql`${JSON.stringify(nextStatButtons)}::jsonb`,
        owned_script_ids: sql`${JSON.stringify(Array.from(nextScriptIds))}::jsonb`,
        owned_action_ids: sql`${JSON.stringify(Array.from(nextActionIds))}::jsonb`,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  await trx
    .insertInto("_sys_change_log")
    .values({
      id: generateId(),
      app_id: extendingApp.id,
      model_id: targetModel.id,
      revision_from: 0,
      revision_to: 0,
      plan_hash: extId,
      highest_class: "safe",
      steps: sql`${JSON.stringify([
        {
          op: existingRow ? "update_model_extension" : "create_model_extension",
          extensionId: extId,
          extendingAppId: extendingApp.id,
          extendingAppApiName: extendingApp.apiName,
          ownedFieldCount: nextOwnedFieldIds.size,
          patchCount: nextPatches.length,
          statButtonCount: nextStatButtons.length,
          scriptCount: nextScriptIds.size,
          actionCount: nextActionIds.size,
        },
      ])}::jsonb`,
      applied_by: actorId,
    })
    .execute();

  const finalRow = await trx
    .selectFrom("_sys_model_extensions")
    .selectAll()
    .where("id", "=", extId)
    .executeTakeFirstOrThrow();

  const dto = await loadExtensionDto(trx, finalRow, extendingApp.apiName);
  if (!dto) {
    throw new ModelExtensionError("TARGET_MODEL_NOT_FOUND", "Target model not found", 404);
  }
  return dto;
}

export async function upsertAppExtension(
  db: Kysely<Database>,
  extendingAppId: string,
  input: ParsedCreateModelExtensionInput,
  actor: ModelExtensionActor,
): Promise<ModelExtensionDto> {
  await assertAppUnlocked(db, extendingAppId, "modify");

  return db.transaction().execute(async (trx) => {
    const extendingApp = await trx
      .selectFrom("_sys_apps")
      .select(["id", "api_name"])
      .where("id", "=", extendingAppId)
      .executeTakeFirst();
    if (!extendingApp) {
      throw new ModelExtensionError("APP_NOT_FOUND", `App "${extendingAppId}" not found`, 404);
    }

    const targetModel = await resolveTargetModel(trx, extendingAppId, {
      ...(input.targetModelId ? { targetModelId: input.targetModelId } : {}),
      ...(input.targetAppApiName ? { targetAppApiName: input.targetAppApiName } : {}),
      ...(input.targetModelApiName ? { targetModelApiName: input.targetModelApiName } : {}),
    });

    const existingRow = await trx
      .selectFrom("_sys_model_extensions")
      .select([
        "id",
        "owned_field_ids",
        "form_layout_patches",
        "stat_buttons",
        "owned_script_ids",
        "owned_action_ids",
      ])
      .where("extending_app_id", "=", extendingAppId)
      .where("target_model_id", "=", targetModel.id)
      .executeTakeFirst();

    return applyExtensionChangesInTrx(
      trx,
      { id: extendingApp.id, apiName: extendingApp.api_name },
      targetModel,
      existingRow ?? null,
      {
        fields: input.fields,
        formLayoutPatches: input.formLayoutPatches,
        statButtons: input.statButtons,
        scripts: input.scripts,
        actions: input.actions,
      },
      actor.id,
    );
  });
}

export async function updateAppExtension(
  db: Kysely<Database>,
  extendingAppId: string,
  extensionId: string,
  input: ParsedUpdateModelExtensionInput,
  actor: ModelExtensionActor,
): Promise<ModelExtensionDto> {
  await assertAppUnlocked(db, extendingAppId, "modify");

  return db.transaction().execute(async (trx) => {
    const extendingApp = await trx
      .selectFrom("_sys_apps")
      .select(["id", "api_name"])
      .where("id", "=", extendingAppId)
      .executeTakeFirst();
    if (!extendingApp) {
      throw new ModelExtensionError("APP_NOT_FOUND", `App "${extendingAppId}" not found`, 404);
    }

    const existingRow = await trx
      .selectFrom("_sys_model_extensions")
      .select([
        "id",
        "target_model_id",
        "owned_field_ids",
        "form_layout_patches",
        "stat_buttons",
        "owned_script_ids",
        "owned_action_ids",
      ])
      .where("id", "=", extensionId)
      .where("extending_app_id", "=", extendingAppId)
      .executeTakeFirst();
    if (!existingRow) {
      throw new ModelExtensionError("EXTENSION_NOT_FOUND", "Model extension not found", 404);
    }

    const targetModel = await resolveTargetModel(trx, extendingAppId, {
      targetModelId: existingRow.target_model_id,
    });

    return applyExtensionChangesInTrx(
      trx,
      { id: extendingApp.id, apiName: extendingApp.api_name },
      targetModel,
      existingRow,
      input,
      actor.id,
    );
  });
}

export async function deleteAppExtension(
  db: Kysely<Database>,
  extendingAppId: string,
  extensionId: string,
  actor: ModelExtensionActor,
): Promise<{ deleted: true; archivedFieldIds: string[]; targetModelId: string }> {
  await assertAppUnlocked(db, extendingAppId, "modify");

  return db.transaction().execute(async (trx) => {
    const extendingApp = await trx
      .selectFrom("_sys_apps")
      .select(["id", "api_name"])
      .where("id", "=", extendingAppId)
      .executeTakeFirst();
    if (!extendingApp) {
      throw new ModelExtensionError("APP_NOT_FOUND", `App "${extendingAppId}" not found`, 404);
    }

    const existingRow = await trx
      .selectFrom("_sys_model_extensions")
      .select([
        "id",
        "target_model_id",
        "owned_field_ids",
        "form_layout_patches",
        "stat_buttons",
        "owned_script_ids",
        "owned_action_ids",
      ])
      .where("id", "=", extensionId)
      .where("extending_app_id", "=", extendingAppId)
      .executeTakeFirst();
    if (!existingRow) {
      throw new ModelExtensionError("EXTENSION_NOT_FOUND", "Model extension not found", 404);
    }

    const ownedFieldIds = parseJsonArray<string>(existingRow.owned_field_ids).filter(
      (id): id is string => typeof id === "string",
    );
    const ownedScriptIds = parseJsonArray<string>(existingRow.owned_script_ids).filter(
      (id): id is string => typeof id === "string",
    );
    const ownedActionIds = parseJsonArray<string>(existingRow.owned_action_ids).filter(
      (id): id is string => typeof id === "string",
    );
    const patches = parseJsonArray<SmappFormLayoutPatch>(existingRow.form_layout_patches);
    const statButtons = parseJsonArray<StatButtonOverride>(existingRow.stat_buttons);

    // 1. Delete owned actions then owned scripts (verified via isOwnedByExtension)
    for (const actionId of ownedActionIds) {
      if (isOwnedByExtension(actionId, extendingApp.api_name)) {
        await trx.deleteFrom("_sys_actions").where("id", "=", actionId).execute();
      }
    }
    for (const scriptId of ownedScriptIds) {
      if (isOwnedByExtension(scriptId, extendingApp.api_name)) {
        await trx.deleteFrom("_sys_scripts").where("id", "=", scriptId).execute();
      }
    }

    // 2. Revert form_layout_patches and remove extension statButtons from target model settings
    const modelNow = await getModelWithFields(trx, existingRow.target_model_id);
    if (modelNow) {
      const fieldApiToId = new Map(modelNow.fields.map((f) => [f.apiName, f.id]));
      const nextSettings: ModelSettings = { ...modelNow.settings };
      const ownedFieldSet = new Set(ownedFieldIds);

      if (nextSettings.formLayout) {
        nextSettings.formLayout = revertFormLayoutPatches(
          nextSettings.formLayout,
          patches,
          fieldApiToId,
          ownedFieldSet,
        );
      }
      if (statButtons.length > 0 && nextSettings.statButtons) {
        const removeKeys = new Set(statButtons.map(statButtonKey));
        nextSettings.statButtons = removeStatButtonsByKeys(nextSettings.statButtons, removeKeys);
      }

      if (canonicalizeSmappJson(nextSettings) !== canonicalizeSmappJson(modelNow.settings)) {
        await trx
          .updateTable("_sys_models")
          .set({ settings: sql`${JSON.stringify(nextSettings)}::jsonb` })
          .where("id", "=", existingRow.target_model_id)
          .execute();
      }
    }

    // 3. Archive (NEVER hard-drop) owned_field_ids via M2 so customer data stays preserved in z_*
    const archivedFieldIds: string[] = [];
    if (ownedFieldIds.length > 0 && modelNow) {
      const ownedSet = new Set(ownedFieldIds);
      const archivableIds = new Set<string>();
      for (const f of modelNow.fields) {
        // Never archive vendor/base package_managed fields even if referenced in owned_field_ids.
        if (ownedSet.has(f.id) && !f.packageManaged) {
          archivableIds.add(f.id);
          archivedFieldIds.push(f.id);
        }
      }
      if (archivedFieldIds.length > 0) {
        const remainingFields = modelNow.fields.filter((f) => !archivableIds.has(f.id));
        const desiredSpec: DesiredModelSpec = {
          apiName: modelNow.apiName,
          label: modelNow.label,
          fields: remainingFields.map((f) => ({
            id: f.id,
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            required: f.required,
            unique: f.unique,
            config: f.config,
          })),
        };
        const m2Plan = await planModelChange(trx, existingRow.target_model_id, desiredSpec);
        if (!m2Plan.isNoop) {
          const ack =
            m2Plan.highestClass === "destructive"
              ? ("destructive" as const)
              : m2Plan.highestClass === "needs_confirmation"
                ? ("needs_confirmation" as const)
                : undefined;
          await applyModelChangeInTrx(
            trx,
            existingRow.target_model_id,
            desiredSpec,
            m2Plan.planHash,
            ack,
            {
              appliedBy: actor.id,
            },
          );
        }
      }
    }

    // 4. Delete _sys_model_extensions row & log
    await trx.deleteFrom("_sys_model_extensions").where("id", "=", extensionId).execute();

    await trx
      .insertInto("_sys_change_log")
      .values({
        id: generateId(),
        app_id: extendingApp.id,
        model_id: existingRow.target_model_id,
        revision_from: 0,
        revision_to: 0,
        plan_hash: extensionId,
        highest_class: "safe",
        steps: sql`${JSON.stringify([
          {
            op: "delete_model_extension",
            extensionId,
            extendingAppId: extendingApp.id,
            extendingAppApiName: extendingApp.api_name,
            archivedFieldIds,
          },
        ])}::jsonb`,
        applied_by: actor.id,
      })
      .execute();

    return {
      deleted: true,
      archivedFieldIds,
      targetModelId: existingRow.target_model_id,
    };
  });
}
