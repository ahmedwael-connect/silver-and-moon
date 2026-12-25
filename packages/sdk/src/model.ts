import type {
  ModelScope,
  RowDecorationRule,
  SmappFormLayout,
  SmappFormLayoutPatch,
  SmappIndex,
  SmappModelSettings,
  SmappPermission,
  StatButtonOverride,
} from "@erp/shared";
import type { FieldRecord, InferModelFields } from "./fields.js";
import type { ActionDefinition, ScriptDefinition, ScriptSource } from "./logic.js";

export type ModelPermissionSpec = Omit<SmappPermission, "modelApiName">;

export interface ModelHooksSpec {
  readonly beforeCreate?: ScriptSource;
  readonly afterCreate?: ScriptSource;
  readonly beforeUpdate?: ScriptSource;
  readonly afterUpdate?: ScriptSource;
  readonly beforeDelete?: ScriptSource;
  readonly afterDelete?: ScriptSource;
  readonly fieldChange?: ScriptSource;
  readonly onLoad?: ScriptSource;
  readonly [trigger: string]: ScriptSource | undefined;
}

export interface ModelSpec<TFields extends FieldRecord = FieldRecord> {
  readonly label: string;
  readonly description?: string;
  readonly scope?: ModelScope;
  readonly fields: TFields;
  readonly indexes?: readonly SmappIndex[];
  readonly formLayout?: SmappFormLayout;
  readonly settings?: SmappModelSettings;
  readonly hooks?: ModelHooksSpec;
  readonly actions?: Readonly<Record<string, ActionDefinition>>;
  readonly permissions?: readonly ModelPermissionSpec[];
}

export interface ModelDefinition<TFields extends FieldRecord = FieldRecord> {
  readonly _kind: "model";
  readonly _recordType?: InferModelFields<TFields>;
  readonly apiName: string;
  readonly label: string;
  readonly description?: string;
  readonly scope: ModelScope;
  readonly fields: TFields;
  readonly indexes: readonly SmappIndex[];
  readonly formLayout?: SmappFormLayout;
  readonly settings?: SmappModelSettings;
  readonly hooks: ModelHooksSpec;
  readonly actions: Readonly<Record<string, ActionDefinition>>;
  readonly permissions: readonly ModelPermissionSpec[];
}

export function defineModel<TFields extends FieldRecord>(
  apiName: string,
  spec: ModelSpec<TFields>,
): ModelDefinition<TFields> {
  return {
    _kind: "model",
    apiName,
    label: spec.label,
    ...(spec.description !== undefined ? { description: spec.description } : {}),
    scope: spec.scope ?? "company",
    fields: spec.fields,
    indexes: spec.indexes ?? [],
    ...(spec.formLayout !== undefined ? { formLayout: spec.formLayout } : {}),
    ...(spec.settings !== undefined ? { settings: spec.settings } : {}),
    hooks: spec.hooks ?? {},
    actions: spec.actions ?? {},
    permissions: spec.permissions ?? [],
  };
}

export interface ModelExtensionSpec<TFields extends FieldRecord = FieldRecord> {
  readonly fields?: TFields;
  readonly hooks?: ModelHooksSpec;
  readonly actions?: Readonly<Record<string, ActionDefinition>>;
  readonly scripts?: readonly ScriptDefinition[];
  readonly formLayoutPatches?: readonly SmappFormLayoutPatch[];
  readonly viewDecorations?: readonly RowDecorationRule[];
  readonly statButtons?: readonly StatButtonOverride[];
}

export interface ModelExtensionDefinition<TFields extends FieldRecord = FieldRecord> {
  readonly _kind: "model_extension";
  readonly targetAppApiName: string;
  readonly targetModelApiName: string;
  readonly fields: TFields;
  readonly hooks: ModelHooksSpec;
  readonly actions: Readonly<Record<string, ActionDefinition>>;
  readonly scripts: readonly ScriptDefinition[];
  readonly formLayoutPatches: readonly SmappFormLayoutPatch[];
  readonly viewDecorations: readonly RowDecorationRule[];
  readonly statButtons: readonly StatButtonOverride[];
}

/**
 * Extends an existing model owned by another app (e.g. `"contacts.partner"`).
 */
export function extendModel<TFields extends FieldRecord = FieldRecord>(
  target: string,
  spec: ModelExtensionSpec<TFields>,
): ModelExtensionDefinition<TFields> {
  const parts = target.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error(
      `Invalid extendModel target "${target}": expected "<appApiName>.<modelApiName>" (e.g. "contacts.partner")`,
    );
  }
  const [targetAppApiName, targetModelApiName] = parts;
  return {
    _kind: "model_extension",
    targetAppApiName,
    targetModelApiName,
    fields: (spec.fields ?? {}) as TFields,
    hooks: spec.hooks ?? {},
    actions: spec.actions ?? {},
    scripts: spec.scripts ?? [],
    formLayoutPatches: spec.formLayoutPatches ?? [],
    viewDecorations: spec.viewDecorations ?? [],
    statButtons: spec.statButtons ?? [],
  };
}
