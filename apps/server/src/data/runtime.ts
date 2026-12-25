import type {
  FieldDto,
  FieldType,
  ModelLedgerConfig,
  ModelScope,
  OnDeleteAction,
  RelationKind,
  StatButtonOverride,
  WorkflowTransition,
} from "@erp/shared";
import { physicalColumnName, physicalSchemaName, physicalTableName } from "../metadata/ids.js";
import { type DbExecutor, getModelWithFields } from "../metadata/repository.js";

const GENERATED_PHYSICAL_IDENTIFIER_RE = /^[amfzj]_[0-9a-f]{16}(_[0-9]+)?$/;
const ALLOWED_SYSTEM_COLUMNS = new Set([
  "id",
  "company_id",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
]);

export function assertPhysicalIdentifier(name: string): string {
  if (!GENERATED_PHYSICAL_IDENTIFIER_RE.test(name) && !ALLOWED_SYSTEM_COLUMNS.has(name)) {
    throw new Error(`Invalid physical identifier "${name}"`);
  }
  return name;
}

export interface RuntimeRelation {
  fieldId: string;
  targetModelId: string;
  onDelete: OnDeleteAction;
  kind?: RelationKind;
  inverseFieldId?: string | null;
  junctionTable?: string | null;
}

export function isPhysicalField(field: Pick<RuntimeField, "type">): boolean {
  return field.type !== "one_to_many" && field.type !== "many_to_many";
}

export interface RuntimeField {
  id: string;
  apiName: string;
  label: string;
  type: FieldType;
  required: boolean;
  unique: boolean;
  config: Record<string, unknown>;
  position: number;
  physicalColumn: string;
  readableRoles?: string[] | null;
  writableRoles?: string[] | null;
  relation?: RuntimeRelation;
}

export interface RuntimeWorkflow {
  id: string;
  fieldId: string;
  fieldApiName: string;
  label: string | null;
  isPrimary: boolean;
  showInForm: boolean;
  position: number;
  initialState: string;
  lockedStates: readonly string[];
  transitions: readonly WorkflowTransition[];
}

export interface ModelRuntime {
  modelId: string;
  appId: string;
  appApiName: string;
  modelApiName: string;
  scope: ModelScope;
  revision: number;
  softDelete: boolean;
  displayFieldId: string | null;
  displayTemplate: string | null;
  statButtons?: readonly StatButtonOverride[];
  ledgerConfig: ModelLedgerConfig | null;
  workflow: RuntimeWorkflow | null;
  workflows: readonly RuntimeWorkflow[];
  physicalSchema: string;
  physicalTable: string;
  fields: readonly RuntimeField[];
  fieldsByApiName: ReadonlyMap<string, RuntimeField>;
  fieldsByPhysicalColumn: ReadonlyMap<string, RuntimeField>;
  fieldsById: ReadonlyMap<string, RuntimeField>;
}

function toRuntimeField(field: FieldDto): RuntimeField {
  return {
    id: field.id,
    apiName: field.apiName,
    label: field.label,
    type: field.type,
    required: field.required,
    unique: field.unique,
    config: field.config,
    position: field.position,
    physicalColumn: isPhysicalField(field) ? physicalColumnName(field.id) : "",
    readableRoles: field.readableRoles ?? null,
    writableRoles: field.writableRoles ?? null,
    ...(field.relation ? { relation: field.relation } : {}),
  };
}

export interface ModelRuntimeCacheOptions {
  getNamespace?: () => string;
}

export class ModelRuntimeCache {
  private readonly byModelKey = new Map<string, ModelRuntime>();
  private readonly getNamespace: () => string;

  constructor(options?: ModelRuntimeCacheOptions) {
    this.getNamespace = options?.getNamespace ?? (() => "default");
  }

  private cacheKey(modelId: string): string {
    return `${this.getNamespace()}:${modelId}`;
  }

  async resolveByApiName(
    db: DbExecutor,
    appApiName: string,
    modelApiName: string,
  ): Promise<ModelRuntime | null> {
    const head = await db
      .selectFrom("_sys_models as m")
      .innerJoin("_sys_apps as a", "a.id", "m.app_id")
      .select(["m.id", "m.revision"])
      .where("a.api_name", "=", appApiName)
      .where("a.installed_state", "=", "installed")
      .where("m.api_name", "=", modelApiName)
      .where("m.status", "=", "active")
      .executeTakeFirst();

    if (!head) {
      return null;
    }

    const key = this.cacheKey(head.id);
    const cached = this.byModelKey.get(key);
    if (
      cached &&
      cached.revision === head.revision &&
      cached.appApiName === appApiName &&
      cached.modelApiName === modelApiName
    ) {
      return cached;
    }

    return this.loadAndCache(db, head.id, appApiName);
  }

  async getById(db: DbExecutor, modelId: string): Promise<ModelRuntime | null> {
    const head = await db
      .selectFrom("_sys_models as m")
      .innerJoin("_sys_apps as a", "a.id", "m.app_id")
      .select(["m.id", "m.revision", "a.api_name as app_api_name"])
      .where("m.id", "=", modelId)
      .where("a.installed_state", "=", "installed")
      .where("m.status", "=", "active")
      .executeTakeFirst();

    if (!head) {
      this.byModelKey.delete(this.cacheKey(modelId));
      return null;
    }

    const cached = this.byModelKey.get(this.cacheKey(head.id));
    if (cached && cached.revision === head.revision) {
      return cached;
    }

    return this.loadAndCache(db, head.id, head.app_api_name);
  }

  invalidate(modelId: string): void {
    this.byModelKey.delete(this.cacheKey(modelId));
  }

  clear(): void {
    this.byModelKey.clear();
  }

  private async loadAndCache(
    db: DbExecutor,
    modelId: string,
    appApiName: string,
  ): Promise<ModelRuntime | null> {
    const full = await getModelWithFields(db, modelId);
    if (!full || full.status !== "active") {
      this.byModelKey.delete(this.cacheKey(modelId));
      return null;
    }

    const fields = full.fields.map(toRuntimeField);
    const fieldsByApiName = new Map<string, RuntimeField>();
    const fieldsByPhysicalColumn = new Map<string, RuntimeField>();
    const fieldsById = new Map<string, RuntimeField>();

    for (const f of fields) {
      if (isPhysicalField(f)) {
        assertPhysicalIdentifier(f.physicalColumn);
        fieldsByPhysicalColumn.set(f.physicalColumn, f);
      }
      fieldsByApiName.set(f.apiName, f);
      fieldsById.set(f.id, f);
    }

    const physicalSchema = assertPhysicalIdentifier(physicalSchemaName(full.appId));
    const physicalTable = assertPhysicalIdentifier(physicalTableName(full.id));

    const wfRows = await db
      .selectFrom("_sys_workflows")
      .select([
        "id",
        "field_id",
        "label",
        "is_primary",
        "show_in_form",
        "position",
        "initial_state",
        "locked_states",
        "transitions",
      ])
      .where("model_id", "=", full.id)
      .where("enabled", "=", true)
      .orderBy("is_primary", "desc")
      .orderBy("position", "asc")
      .orderBy("created_at", "asc")
      .execute();

    const workflows: RuntimeWorkflow[] = [];
    for (const wfRow of wfRows) {
      const wfField = fieldsById.get(wfRow.field_id);
      if (wfField && wfField.type === "select") {
        workflows.push({
          id: wfRow.id,
          fieldId: wfRow.field_id,
          fieldApiName: wfField.apiName,
          label: wfRow.label ?? null,
          isPrimary: Boolean(wfRow.is_primary),
          showInForm: Boolean(wfRow.show_in_form),
          position: wfRow.position ?? 0,
          initialState: wfRow.initial_state,
          lockedStates: Array.isArray(wfRow.locked_states) ? wfRow.locked_states : [],
          transitions: Array.isArray(wfRow.transitions) ? wfRow.transitions : [],
        });
      }
    }

    const workflow: RuntimeWorkflow | null =
      workflows.find((w) => w.isPrimary) ?? workflows[0] ?? null;

    const runtime: ModelRuntime = {
      modelId: full.id,
      appId: full.appId,
      appApiName,
      modelApiName: full.apiName,
      scope: full.scope,
      revision: full.revision,
      softDelete: Boolean(full.settings?.softDelete),
      displayFieldId: full.settings?.displayFieldId ?? null,
      displayTemplate: full.settings?.displayTemplate ?? null,
      ...(full.settings?.statButtons ? { statButtons: full.settings.statButtons } : {}),
      ledgerConfig: full.settings?.ledgerConfig ?? null,
      workflow,
      workflows,
      physicalSchema,
      physicalTable,
      fields,
      fieldsByApiName,
      fieldsByPhysicalColumn,
      fieldsById,
    };

    this.byModelKey.set(this.cacheKey(modelId), runtime);
    return runtime;
  }
}
