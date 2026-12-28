import {
  canonicalizeSmappJson,
  type DesiredFieldSpec,
  type DesiredModelSpec,
  type FormLayout,
  MAX_ROW_DECORATIONS,
  type ModelSettings,
  type ModelViewConfig,
  type RowDecorationRule,
  type SmappField,
  type SmappFormLayoutPatch,
  type SmappModelExtension,
  type StatButtonOverride,
} from "@erp/shared";
import { sql } from "kysely";
import { generateId } from "../metadata/ids.js";
import { applyModelChangeInTrx } from "../metadata/rebuild/executor.js";
import { planModelChange } from "../metadata/rebuild/planner.js";
import { type DbExecutor, getModelWithFields } from "../metadata/repository.js";
import { compileScriptSource } from "../scripting/compiler.js";
import { PackageError } from "./errors.js";
import { SEALED_SOURCE_PLACEHOLDER } from "./locks.js";

const EXT_ID_PREFIX = "ext_";
const EXT_ID_HEX_SUFFIX = /^[0-9a-f]{16}$/;

export function extensionOwnerPrefix(extendingAppApiName: string): string {
  return `${EXT_ID_PREFIX}${extendingAppApiName}__`;
}

export function makeExtensionRecordId(extendingAppApiName: string): string {
  return `${extensionOwnerPrefix(extendingAppApiName)}${generateId()}`;
}

export function isOwnedByExtension(recordId: string, extendingAppApiName: string): boolean {
  const prefix = extensionOwnerPrefix(extendingAppApiName);
  return recordId.startsWith(prefix) && EXT_ID_HEX_SUFFIX.test(recordId.slice(prefix.length));
}

function isRelationFieldType(type: string): boolean {
  return type === "many_to_one" || type === "one_to_many" || type === "many_to_many";
}

export function buildExtensionFieldConfig(
  field: SmappField,
  resolvedTargetModelId?: string,
  resolvedInverseFieldId?: string,
): Record<string, unknown> {
  const base: Record<string, unknown> = { ...field.config };
  if (field.type === "many_to_one" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      onDelete: field.relation.onDelete,
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
    };
  }
  if (field.type === "many_to_many" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
    };
  }
  if (field.type === "one_to_many" && field.relation) {
    return {
      ...base,
      ...(resolvedTargetModelId ? { targetModelId: resolvedTargetModelId } : {}),
      ...(resolvedInverseFieldId ? { inverseFieldId: resolvedInverseFieldId } : {}),
      ...(field.relation.columns ? { columns: field.relation.columns } : {}),
      ...(field.relation.sumColumns ? { sumColumns: field.relation.sumColumns } : {}),
      ...(field.relation.domain !== undefined ? { domain: field.relation.domain } : {}),
      ...(field.relation.allowLinkExisting !== undefined
        ? { allowLinkExisting: field.relation.allowLinkExisting }
        : {}),
      ...(field.relation.allowCreateNew !== undefined
        ? { allowCreateNew: field.relation.allowCreateNew }
        : {}),
      ...(field.relation.allowReassign !== undefined
        ? { allowReassign: field.relation.allowReassign }
        : {}),
    };
  }
  return base;
}

function layoutContainsFieldId(layout: FormLayout, fieldId: string): boolean {
  if (layout.headerFieldIds?.includes(fieldId)) return true;
  if (layout.sections?.some((s) => s.fieldIds.includes(fieldId))) return true;
  if (layout.tabs?.some((t) => t.fieldIds.includes(fieldId))) return true;
  return false;
}

export function applyFormLayoutPatchesIdempotent(
  existingLayout: FormLayout | undefined,
  patches: readonly SmappFormLayoutPatch[],
  fieldApiToId: ReadonlyMap<string, string>,
): FormLayout {
  const layout: FormLayout = {
    ...(existingLayout?.headerFieldIds
      ? { headerFieldIds: [...existingLayout.headerFieldIds] }
      : {}),
    ...(existingLayout?.hiddenFieldIds
      ? { hiddenFieldIds: [...existingLayout.hiddenFieldIds] }
      : {}),
    ...(existingLayout?.sections
      ? { sections: existingLayout.sections.map((s) => ({ ...s, fieldIds: [...s.fieldIds] })) }
      : {}),
    ...(existingLayout?.tabs
      ? { tabs: existingLayout.tabs.map((t) => ({ ...t, fieldIds: [...t.fieldIds] })) }
      : {}),
    ...(existingLayout?.fieldSpans ? { fieldSpans: { ...existingLayout.fieldSpans } } : {}),
  };

  const mapApis = (apis: readonly string[]): string[] =>
    apis.map((a) => fieldApiToId.get(a)).filter((id): id is string => typeof id === "string");

  for (const patch of patches) {
    if (patch.op === "append_section" && patch.section) {
      const sections = layout.sections ?? [];
      if (!sections.some((s) => s.id === patch.section?.id)) {
        sections.push({
          id: patch.section.id,
          title: patch.section.title,
          ...(patch.section.collapsed !== undefined ? { collapsed: patch.section.collapsed } : {}),
          fieldIds: mapApis(patch.section.fields),
        });
        layout.sections = sections;
      }
      continue;
    }

    if (patch.op === "add_tab" && patch.tab) {
      const tabs = layout.tabs ?? [];
      if (!tabs.some((t) => t.id === patch.tab?.id)) {
        tabs.push({
          id: patch.tab.id,
          title: patch.tab.title,
          fieldIds: mapApis(patch.tab.fields),
        });
        layout.tabs = tabs;
      }
      continue;
    }

    if (patch.op === "hide_field" && patch.field) {
      const fieldId = fieldApiToId.get(patch.field);
      if (!fieldId) continue;
      if (layout.headerFieldIds) {
        layout.headerFieldIds = layout.headerFieldIds.filter((id) => id !== fieldId);
      }
      if (layout.sections) {
        layout.sections = layout.sections.map((s) => ({
          ...s,
          fieldIds: s.fieldIds.filter((id) => id !== fieldId),
        }));
      }
      if (layout.tabs) {
        layout.tabs = layout.tabs.map((t) => ({
          ...t,
          fieldIds: t.fieldIds.filter((id) => id !== fieldId),
        }));
      }
      const hidden = layout.hiddenFieldIds ? [...layout.hiddenFieldIds] : [];
      if (!hidden.includes(fieldId)) {
        hidden.push(fieldId);
      }
      layout.hiddenFieldIds = hidden;
      continue;
    }

    if (
      (patch.op === "insert_after" || patch.op === "insert_before") &&
      patch.target &&
      patch.field
    ) {
      const targetId = fieldApiToId.get(patch.target);
      const fieldId = fieldApiToId.get(patch.field);
      if (!targetId || !fieldId) continue;
      if (layoutContainsFieldId(layout, fieldId)) continue;

      let inserted = false;
      const offset = patch.op === "insert_after" ? 1 : 0;

      if (layout.sections) {
        for (const section of layout.sections) {
          const idx = section.fieldIds.indexOf(targetId);
          if (idx !== -1) {
            section.fieldIds.splice(idx + offset, 0, fieldId);
            inserted = true;
            break;
          }
        }
      }
      if (!inserted && layout.tabs) {
        for (const tab of layout.tabs) {
          const idx = tab.fieldIds.indexOf(targetId);
          if (idx !== -1) {
            tab.fieldIds.splice(idx + offset, 0, fieldId);
            inserted = true;
            break;
          }
        }
      }
      if (!inserted && layout.headerFieldIds) {
        const idx = layout.headerFieldIds.indexOf(targetId);
        if (idx !== -1) {
          layout.headerFieldIds.splice(idx + offset, 0, fieldId);
          inserted = true;
        }
      }
      if (!inserted) {
        const sections = layout.sections ?? [];
        const last = sections[sections.length - 1];
        if (last) {
          last.fieldIds.push(fieldId);
        } else {
          sections.push({
            id: "ext_fields",
            title: "Additional Fields",
            fieldIds: [fieldId],
          });
        }
        layout.sections = sections;
      }
    }
  }

  return layout;
}

function mergeViewDecorationsIdempotent(
  existingConfig: ModelViewConfig | null | undefined,
  incoming: readonly RowDecorationRule[],
): ModelViewConfig {
  const base: ModelViewConfig = { ...(existingConfig ?? {}) };
  const current = base.rowDecorations ? [...base.rowDecorations] : [];
  const seen = new Set(current.map((r) => canonicalizeSmappJson(r)));

  for (const rule of incoming) {
    const key = canonicalizeSmappJson(rule);
    if (seen.has(key)) continue;
    if (current.length >= MAX_ROW_DECORATIONS) break;
    current.push(rule);
    seen.add(key);
  }

  base.rowDecorations = current;
  return base;
}

export function statButtonKey(btn: StatButtonOverride): string {
  return `${btn.appApiName}.${btn.modelApiName}.${btn.filterFieldApiName}`;
}

export function removeStatButtonsByKeys(
  existing: readonly StatButtonOverride[] | undefined,
  keysToRemove: ReadonlySet<string>,
): StatButtonOverride[] | undefined {
  if (!existing) return undefined;
  return existing.filter((btn) => !keysToRemove.has(statButtonKey(btn)));
}

export function revertFormLayoutPatches(
  existingLayout: FormLayout | undefined,
  patches: readonly SmappFormLayoutPatch[],
  fieldApiToId: ReadonlyMap<string, string>,
  ownedFieldIds: ReadonlySet<string> = new Set(),
): FormLayout | undefined {
  if (!existingLayout) return undefined;

  const addedSectionIds = new Set<string>();
  const addedTabIds = new Set<string>();
  const unhideFieldIds = new Set<string>();
  const insertedFieldIds = new Set<string>();

  for (const patch of patches) {
    if (patch.op === "append_section" && patch.section) {
      addedSectionIds.add(patch.section.id);
    } else if (patch.op === "add_tab" && patch.tab) {
      addedTabIds.add(patch.tab.id);
    } else if (patch.op === "hide_field" && patch.field) {
      const fid = fieldApiToId.get(patch.field);
      if (fid) unhideFieldIds.add(fid);
    } else if ((patch.op === "insert_after" || patch.op === "insert_before") && patch.field) {
      const fid = fieldApiToId.get(patch.field);
      if (fid) insertedFieldIds.add(fid);
    }
  }

  const removeSet = new Set<string>([...insertedFieldIds, ...ownedFieldIds]);
  const next: FormLayout = {};

  if (existingLayout.headerFieldIds) {
    next.headerFieldIds = existingLayout.headerFieldIds.filter((id) => !removeSet.has(id));
  }
  if (existingLayout.hiddenFieldIds) {
    next.hiddenFieldIds = existingLayout.hiddenFieldIds.filter(
      (id) => !unhideFieldIds.has(id) && !ownedFieldIds.has(id),
    );
  }
  if (existingLayout.sections) {
    next.sections = existingLayout.sections
      .filter((s) => !addedSectionIds.has(s.id))
      .map((s) => ({
        ...s,
        fieldIds: s.fieldIds.filter((id) => !removeSet.has(id)),
      }));
  }
  if (existingLayout.tabs) {
    next.tabs = existingLayout.tabs
      .filter((t) => !addedTabIds.has(t.id))
      .map((t) => ({
        ...t,
        fieldIds: t.fieldIds.filter((id) => !removeSet.has(id)),
      }));
  }
  if (existingLayout.fieldSpans) {
    const keptSpans: Record<string, 1 | 2> = {};
    for (const [fid, span] of Object.entries(existingLayout.fieldSpans)) {
      if (!ownedFieldIds.has(fid)) {
        keptSpans[fid] = span;
      }
    }
    if (Object.keys(keptSpans).length > 0) {
      next.fieldSpans = keptSpans;
    }
  }

  return next;
}

export function mergeStatButtonsIdempotent(
  existing: readonly StatButtonOverride[] | undefined,
  incoming: readonly StatButtonOverride[],
): StatButtonOverride[] {
  const merged = existing ? [...existing] : [];
  const indexByKey = new Map(merged.map((btn, i) => [statButtonKey(btn), i]));

  for (const btn of incoming) {
    const key = statButtonKey(btn);
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      merged[existingIdx] = btn;
    } else if (merged.length < 20) {
      indexByKey.set(key, merged.length);
      merged.push(btn);
    }
  }

  return merged;
}

export interface ApplyModelExtensionsContext {
  extendingAppApiName: string;
  extensions: readonly SmappModelExtension[];
  targetModelLookup: ReadonlyMap<string, string>;
  localScriptNameToId: ReadonlyMap<string, string>;
  actorId: string | null;
  markManaged: boolean;
  confirmWarnings?: boolean;
}

/**
 * Applies cross-app `modelExtensions` idempotently inside the package apply transaction.
 * Adds real Postgres columns via the M2 schema planner/executor (preserving target scope
 * and multi-company isolation), upserts scripts/actions, and merges layout/decoration/statButton
 * patches without duplicating on re-apply.
 */
export async function applyModelExtensionsInTrx(
  trx: DbExecutor,
  ctx: ApplyModelExtensionsContext,
): Promise<void> {
  if (ctx.extensions.length === 0) return;

  const apps = await trx.selectFrom("_sys_apps").select(["id", "api_name", "is_locked"]).execute();
  const appByApiName = new Map(apps.map((a) => [a.api_name, a]));

  for (const ext of ctx.extensions) {
    const targetApp = appByApiName.get(ext.targetAppApiName);
    const targetAppId = targetApp?.id;
    const targetModelId = ctx.targetModelLookup.get(
      `${ext.targetAppApiName}.${ext.targetModelApiName}`,
    );
    if (!targetApp || !targetAppId || !targetModelId) continue;

    if (targetApp.is_locked && ext.targetAppApiName !== ctx.extendingAppApiName) {
      throw new PackageError(
        "APP_LOCKED",
        `Cannot extend locked target app "${ext.targetAppApiName}"`,
      );
    }

    // 1. Additive fields via M2 schema planner/executor
    const newlyAddedFieldApiNames = new Set<string>();
    if (ext.fields && ext.fields.length > 0) {
      const currentModel = await getModelWithFields(trx, targetModelId);
      if (currentModel) {
        const existingByApi = new Map(currentModel.fields.map((f) => [f.apiName, f]));
        const newFields = ext.fields.filter((f) => !existingByApi.has(f.apiName));

        if (newFields.length > 0) {
          for (const nf of newFields) {
            newlyAddedFieldApiNames.add(nf.apiName);
          }
          const desiredFields: DesiredFieldSpec[] = currentModel.fields.map((ef) => ({
            id: ef.id,
            apiName: ef.apiName,
            label: ef.label,
            type: ef.type,
            required: ef.required,
            unique: ef.unique,
            config: ef.config,
          }));

          for (const nf of newFields) {
            let relTargetModelId: string | undefined;
            if (isRelationFieldType(nf.type) && nf.relation) {
              relTargetModelId = ctx.targetModelLookup.get(
                `${nf.relation.targetAppApiName}.${nf.relation.targetModelApiName}`,
              );
            }
            let relInverseFieldId: string | undefined;
            if (nf.type === "one_to_many" && relTargetModelId && nf.relation?.inverseFieldApiName) {
              const inv = await trx
                .selectFrom("_sys_fields")
                .select("id")
                .where("model_id", "=", relTargetModelId)
                .where("api_name", "=", nf.relation.inverseFieldApiName)
                .where("status", "=", "active")
                .executeTakeFirst();
              relInverseFieldId = inv?.id;
            }
            desiredFields.push({
              clientKey: `ext_${nf.apiName}`,
              apiName: nf.apiName,
              label: nf.label,
              type: nf.type,
              required: nf.required,
              unique: nf.unique,
              config: buildExtensionFieldConfig(nf, relTargetModelId, relInverseFieldId),
              ...(nf.readableRoles !== undefined ? { readableRoles: nf.readableRoles } : {}),
              ...(nf.writableRoles !== undefined ? { writableRoles: nf.writableRoles } : {}),
            });
          }

          const desiredSpec: DesiredModelSpec = {
            apiName: currentModel.apiName,
            label: currentModel.label,
            fields: desiredFields,
          };

          const m2Plan = await planModelChange(trx, targetModelId, desiredSpec, {
            allowPackageManaged: true,
          });
          if (!m2Plan.isNoop) {
            if (
              (m2Plan.highestClass === "destructive" ||
                m2Plan.highestClass === "needs_confirmation") &&
              !ctx.confirmWarnings
            ) {
              throw new PackageError(
                "PACKAGE_CONFIRMATION_REQUIRED",
                `Extension on "${ext.targetAppApiName}.${ext.targetModelApiName}" requires ${m2Plan.highestClass} confirmation; set confirmWarnings: true to proceed`,
              );
            }
            const ack =
              m2Plan.highestClass === "destructive"
                ? ("destructive" as const)
                : m2Plan.highestClass === "needs_confirmation"
                  ? ("needs_confirmation" as const)
                  : undefined;
            await applyModelChangeInTrx(trx, targetModelId, desiredSpec, m2Plan.planHash, ack, {
              appliedBy: ctx.actorId,
              allowPackageManaged: true,
            });
          }
        }
      }
    }

    // 2. Extension scripts (attached to target model, upserted by (app_id, name))
    const extScriptNameToId = new Map<string, string>();
    for (const sc of ext.scripts ?? []) {
      const isSealed = Boolean(sc.sealed);
      const sourceTsToStore = isSealed ? SEALED_SOURCE_PLACEHOLDER : (sc.sourceTs ?? "");
      const compiledJs = isSealed
        ? (sc.compiledJs ?? "")
        : await compileScriptSource(sourceTsToStore, {
            trigger: sc.trigger,
            resolveLibrary: async (libName) => {
              const libRow = await trx
                .selectFrom("_sys_scripts")
                .select(["name", "source_ts"])
                .where("app_id", "=", targetAppId)
                .where("name", "=", libName)
                .where("trigger", "=", "library")
                .where("enabled", "=", true)
                .executeTakeFirst();
              return libRow ? { name: libRow.name, sourceTs: libRow.source_ts } : null;
            },
          });

      const existingScript = await trx
        .selectFrom("_sys_scripts")
        .select([
          "id",
          "model_id",
          "label",
          "trigger",
          "watch_fields",
          "revision",
          "source_ts",
          "compiled_js",
          "sealed",
          "package_managed",
          "enabled",
          "sdk_version",
        ])
        .where("app_id", "=", targetAppId)
        .where("name", "=", sc.name)
        .executeTakeFirst();

      if (existingScript) {
        if (!isOwnedByExtension(existingScript.id, ctx.extendingAppApiName)) {
          throw new PackageError(
            "PACKAGE_INVALID",
            `Extension script "${ext.targetAppApiName}.${sc.name}" collides with an existing script not owned by "${ctx.extendingAppApiName}"`,
          );
        }

        const nextWatchFields = sc.watchFields ?? null;
        const nextSdkVersion = sc.sdkVersion ?? null;
        const scriptUnchanged =
          existingScript.model_id === targetModelId &&
          existingScript.label === sc.label &&
          existingScript.trigger === sc.trigger &&
          canonicalizeSmappJson(existingScript.watch_fields) ===
            canonicalizeSmappJson(nextWatchFields) &&
          existingScript.source_ts === sourceTsToStore &&
          existingScript.compiled_js === compiledJs &&
          existingScript.sealed === isSealed &&
          existingScript.package_managed === ctx.markManaged &&
          existingScript.enabled === sc.enabled &&
          existingScript.sdk_version === nextSdkVersion;

        if (!scriptUnchanged) {
          await trx
            .insertInto("_sys_script_versions")
            .values({
              id: generateId(),
              script_id: existingScript.id,
              revision: existingScript.revision,
              source_ts: existingScript.source_ts,
              compiled_js: existingScript.compiled_js,
              created_by: ctx.actorId,
            })
            .onConflict((oc) => oc.columns(["script_id", "revision"]).doNothing())
            .execute();

          await trx
            .updateTable("_sys_scripts")
            .set({
              model_id: targetModelId,
              label: sc.label,
              trigger: sc.trigger,
              watch_fields: nextWatchFields ? sql`${JSON.stringify(nextWatchFields)}::jsonb` : null,
              source_ts: sourceTsToStore,
              compiled_js: compiledJs,
              sealed: isSealed,
              package_managed: ctx.markManaged,
              enabled: sc.enabled,
              sdk_version: nextSdkVersion,
              revision: existingScript.revision + 1,
              updated_by: ctx.actorId,
              updated_at: new Date(),
            })
            .where("id", "=", existingScript.id)
            .execute();
        }
        extScriptNameToId.set(sc.name, existingScript.id);
      } else {
        const scriptId = makeExtensionRecordId(ctx.extendingAppApiName);
        await trx
          .insertInto("_sys_scripts")
          .values({
            id: scriptId,
            app_id: targetAppId,
            model_id: targetModelId,
            name: sc.name,
            label: sc.label,
            trigger: sc.trigger,
            watch_fields: sc.watchFields ? sql`${JSON.stringify(sc.watchFields)}::jsonb` : null,
            source_ts: sourceTsToStore,
            compiled_js: compiledJs,
            sealed: isSealed,
            package_managed: ctx.markManaged,
            enabled: sc.enabled,
            sdk_version: sc.sdkVersion ?? null,
            revision: 1,
            created_by: ctx.actorId,
            updated_by: ctx.actorId,
          })
          .execute();
        extScriptNameToId.set(sc.name, scriptId);
      }
    }

    // 3. Extension actions (upserted by (model_id, name))
    const ownedActionIds = new Set<string>();
    for (const a of ext.actions ?? []) {
      let scriptId =
        extScriptNameToId.get(a.scriptName) ?? ctx.localScriptNameToId.get(a.scriptName);
      if (!scriptId) {
        const existingTargetScript = await trx
          .selectFrom("_sys_scripts")
          .select("id")
          .where("app_id", "=", targetAppId)
          .where("name", "=", a.scriptName)
          .executeTakeFirst();
        scriptId = existingTargetScript?.id;
      }
      if (!scriptId) continue;

      const existingAction = await trx
        .selectFrom("_sys_actions")
        .select([
          "id",
          "script_id",
          "label",
          "placement",
          "form_location",
          "variant",
          "required_permission",
          "allowed_roles",
          "visibility_expr",
          "confirm_title",
          "confirm_message",
          "position",
          "package_managed",
          "enabled",
          "revision",
        ])
        .where("model_id", "=", targetModelId)
        .where("name", "=", a.name)
        .executeTakeFirst();

      if (existingAction) {
        if (!isOwnedByExtension(existingAction.id, ctx.extendingAppApiName)) {
          throw new PackageError(
            "PACKAGE_INVALID",
            `Extension action "${ext.targetAppApiName}.${ext.targetModelApiName}.${a.name}" collides with an existing action not owned by "${ctx.extendingAppApiName}"`,
          );
        }

        const nextFormLocation = a.formLocation ?? "bar";
        const nextVisibilityExpr = a.visibilityExpr ?? null;
        const nextConfirmTitle = a.confirmTitle ?? null;
        const nextConfirmMessage = a.confirmMessage ?? null;
        const actionUnchanged =
          existingAction.script_id === scriptId &&
          existingAction.label === a.label &&
          existingAction.placement === a.placement &&
          existingAction.form_location === nextFormLocation &&
          existingAction.variant === a.variant &&
          existingAction.required_permission === a.requiredPermission &&
          canonicalizeSmappJson(existingAction.allowed_roles) ===
            canonicalizeSmappJson(a.allowedRoles) &&
          existingAction.visibility_expr === nextVisibilityExpr &&
          existingAction.confirm_title === nextConfirmTitle &&
          existingAction.confirm_message === nextConfirmMessage &&
          existingAction.position === a.position &&
          existingAction.package_managed === ctx.markManaged &&
          existingAction.enabled === a.enabled;

        if (!actionUnchanged) {
          await trx
            .updateTable("_sys_actions")
            .set({
              script_id: scriptId,
              label: a.label,
              placement: a.placement,
              form_location: nextFormLocation,
              variant: a.variant,
              required_permission: a.requiredPermission,
              allowed_roles: sql`${JSON.stringify(a.allowedRoles)}::jsonb`,
              visibility_expr: nextVisibilityExpr,
              confirm_title: nextConfirmTitle,
              confirm_message: nextConfirmMessage,
              position: a.position,
              package_managed: ctx.markManaged,
              enabled: a.enabled,
              revision: existingAction.revision + 1,
              updated_by: ctx.actorId,
              updated_at: new Date(),
            })
            .where("id", "=", existingAction.id)
            .execute();
        }
        ownedActionIds.add(existingAction.id);
      } else {
        const actionId = makeExtensionRecordId(ctx.extendingAppApiName);
        await trx
          .insertInto("_sys_actions")
          .values({
            id: actionId,
            app_id: targetAppId,
            model_id: targetModelId,
            script_id: scriptId,
            name: a.name,
            label: a.label,
            placement: a.placement,
            form_location: a.formLocation ?? "bar",
            variant: a.variant,
            required_permission: a.requiredPermission,
            allowed_roles: sql`${JSON.stringify(a.allowedRoles)}::jsonb`,
            visibility_expr: a.visibilityExpr ?? null,
            confirm_title: a.confirmTitle ?? null,
            confirm_message: a.confirmMessage ?? null,
            position: a.position,
            package_managed: ctx.markManaged,
            enabled: a.enabled,
            revision: 1,
            created_by: ctx.actorId,
            updated_by: ctx.actorId,
          })
          .execute();
        ownedActionIds.add(actionId);
      }
    }

    // 4. Settings patches: formLayoutPatches, viewDecorations, statButtons (idempotent)
    const hasSettingsPatches =
      (ext.formLayoutPatches && ext.formLayoutPatches.length > 0) ||
      (ext.viewDecorations && ext.viewDecorations.length > 0) ||
      (ext.statButtons && ext.statButtons.length > 0);

    const updatedModel = await getModelWithFields(trx, targetModelId);
    if (hasSettingsPatches && updatedModel) {
      const fieldApiToId = new Map(updatedModel.fields.map((f) => [f.apiName, f.id]));
      const nextSettings: ModelSettings = { ...updatedModel.settings };

      if (ext.formLayoutPatches && ext.formLayoutPatches.length > 0) {
        nextSettings.formLayout = applyFormLayoutPatchesIdempotent(
          nextSettings.formLayout,
          ext.formLayoutPatches,
          fieldApiToId,
        );
      }
      if (ext.viewDecorations && ext.viewDecorations.length > 0) {
        nextSettings.viewConfig = mergeViewDecorationsIdempotent(
          nextSettings.viewConfig,
          ext.viewDecorations,
        );
      }
      if (ext.statButtons && ext.statButtons.length > 0) {
        nextSettings.statButtons = mergeStatButtonsIdempotent(
          nextSettings.statButtons,
          ext.statButtons,
        );
      }

      if (canonicalizeSmappJson(nextSettings) !== canonicalizeSmappJson(updatedModel.settings)) {
        await trx
          .updateTable("_sys_models")
          .set({ settings: sql`${JSON.stringify(nextSettings)}::jsonb` })
          .where("id", "=", targetModelId)
          .execute();
      }
    }

    // 5. Sync _sys_model_extensions row so SDK-installed extensions appear in Builder UI
    const extendingApp = appByApiName.get(ctx.extendingAppApiName);
    if (extendingApp) {
      const existingExtRow = await trx
        .selectFrom("_sys_model_extensions")
        .select(["id", "owned_field_ids", "owned_script_ids", "owned_action_ids"])
        .where("extending_app_id", "=", extendingApp.id)
        .where("target_model_id", "=", targetModelId)
        .executeTakeFirst();

      const mergedFieldIds = new Set<string>();
      if (existingExtRow && Array.isArray(existingExtRow.owned_field_ids)) {
        for (const fid of existingExtRow.owned_field_ids) {
          if (typeof fid === "string") mergedFieldIds.add(fid);
        }
      }
      if (updatedModel && ext.fields && ext.fields.length > 0) {
        const fieldByApi = new Map(updatedModel.fields.map((f) => [f.apiName, f]));
        for (const f of ext.fields) {
          const targetField = fieldByApi.get(f.apiName);
          if (!targetField) continue;
          // Never claim ownership of an existing vendor/base package_managed field.
          if (newlyAddedFieldApiNames.has(f.apiName) || !targetField.packageManaged) {
            mergedFieldIds.add(targetField.id);
          }
        }
      }

      const mergedScriptIds = new Set<string>(extScriptNameToId.values());
      if (existingExtRow && Array.isArray(existingExtRow.owned_script_ids)) {
        for (const sid of existingExtRow.owned_script_ids) {
          if (typeof sid === "string") mergedScriptIds.add(sid);
        }
      }

      const mergedActionIds = new Set<string>(ownedActionIds);
      if (existingExtRow && Array.isArray(existingExtRow.owned_action_ids)) {
        for (const aid of existingExtRow.owned_action_ids) {
          if (typeof aid === "string") mergedActionIds.add(aid);
        }
      }

      const nextPatches = ext.formLayoutPatches ?? [];
      const nextStatButtons = ext.statButtons ?? [];

      if (existingExtRow) {
        await trx
          .updateTable("_sys_model_extensions")
          .set({
            owned_field_ids: sql`${JSON.stringify(Array.from(mergedFieldIds))}::jsonb`,
            form_layout_patches: sql`${JSON.stringify(nextPatches)}::jsonb`,
            stat_buttons: sql`${JSON.stringify(nextStatButtons)}::jsonb`,
            owned_script_ids: sql`${JSON.stringify(Array.from(mergedScriptIds))}::jsonb`,
            owned_action_ids: sql`${JSON.stringify(Array.from(mergedActionIds))}::jsonb`,
            updated_at: new Date(),
          })
          .where("id", "=", existingExtRow.id)
          .execute();
      } else {
        await trx
          .insertInto("_sys_model_extensions")
          .values({
            id: generateId(),
            extending_app_id: extendingApp.id,
            target_model_id: targetModelId,
            owned_field_ids: sql`${JSON.stringify(Array.from(mergedFieldIds))}::jsonb`,
            form_layout_patches: sql`${JSON.stringify(nextPatches)}::jsonb`,
            stat_buttons: sql`${JSON.stringify(nextStatButtons)}::jsonb`,
            owned_script_ids: sql`${JSON.stringify(Array.from(mergedScriptIds))}::jsonb`,
            owned_action_ids: sql`${JSON.stringify(Array.from(mergedActionIds))}::jsonb`,
          })
          .execute();
      }
    }
  }
}
