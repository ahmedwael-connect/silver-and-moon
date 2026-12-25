import {
  type DesiredModelSpec,
  type ModelWithFieldsDto,
  type OneToManyWizardInput,
  OneToManyWizardInputSchema,
  type OneToManyWizardResult,
  type ParsedCreateFieldInput,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { assertAppUnlocked } from "../packages/locks.js";
import { type DdlFieldPlanInput, planCreateModel } from "./ddl.js";
import { MetadataError } from "./errors.js";
import {
  assertValidModelFormulas,
  validateFieldDefinition,
  verifyFieldSequences,
} from "./field-types.js";
import { generateId, physicalJunctionTableName } from "./ids.js";
import { validateApiName } from "./names.js";
import { applyModelChangeInTrx } from "./rebuild/executor.js";
import { planModelChange } from "./rebuild/planner.js";
import {
  type DbExecutor,
  findModelById,
  getModelWithFields,
  type InsertFieldParams,
  type InsertRelationParams,
  insertChangeLog,
  insertFields,
  insertModel,
  insertRelations,
} from "./repository.js";

const DDL_ADVISORY_LOCK_KEY = 7357001;

function modelToDesiredSpec(
  model: ModelWithFieldsDto,
): Extract<DesiredModelSpec, { apiName: string }> {
  return {
    apiName: model.apiName,
    label: model.label,
    scope: model.scope,
    fields: model.fields.map((field) => ({
      id: field.id,
      apiName: field.apiName,
      label: field.label,
      type: field.type,
      required: field.required,
      unique: field.unique,
      config: field.config,
      ...(field.readableRoles !== undefined ? { readableRoles: field.readableRoles } : {}),
      ...(field.writableRoles !== undefined ? { writableRoles: field.writableRoles } : {}),
    })),
  };
}

function getAcknowledgeForClass(
  highestClass: string,
): "needs_confirmation" | "destructive" | undefined {
  if (highestClass === "needs_confirmation") {
    return "needs_confirmation";
  }
  if (highestClass === "destructive") {
    return "destructive";
  }
  return undefined;
}

async function createChildModelInTrx(
  trx: DbExecutor,
  appId: string,
  childInput: {
    apiName: string;
    label: string;
    scope: "shared" | "company";
    fields: ParsedCreateFieldInput[];
  },
  appliedBy: string | null,
): Promise<ModelWithFieldsDto> {
  validateApiName(childInput.apiName, "model");

  const seenFieldNames = new Set<string>();
  const validatedFields = childInput.fields.map((field, position) => {
    validateApiName(field.apiName, "field");
    if (seenFieldNames.has(field.apiName)) {
      throw new MetadataError(
        "FIELD_NAME_TAKEN",
        `Duplicate field api_name "${field.apiName}" in model "${childInput.apiName}"`,
      );
    }
    seenFieldNames.add(field.apiName);

    const validated = validateFieldDefinition(field);
    return {
      id: generateId(),
      input: field,
      validated,
      position,
    };
  });

  await verifyFieldSequences(
    trx,
    appId,
    validatedFields.map((f) => ({ apiName: f.input.apiName, config: f.validated.config })),
  );

  assertValidModelFormulas(
    validatedFields.map((f) => ({
      apiName: f.input.apiName,
      type: f.input.type,
      required: f.input.required,
      config: f.validated.config,
    })),
  );

  const existingModel = await trx
    .selectFrom("_sys_models")
    .select("id")
    .where("app_id", "=", appId)
    .where("api_name", "=", childInput.apiName)
    .where("status", "=", "active")
    .executeTakeFirst();

  if (existingModel) {
    throw new MetadataError(
      "MODEL_NAME_TAKEN",
      `Model "${childInput.apiName}" already exists in this app`,
    );
  }

  const modelId = generateId();
  await insertModel(trx, {
    id: modelId,
    appId,
    apiName: childInput.apiName,
    label: childInput.label,
    scope: childInput.scope,
    revision: 1,
  });

  const fieldRows: InsertFieldParams[] = [];
  const relationRows: InsertRelationParams[] = [];
  const ddlFields: DdlFieldPlanInput[] = [];

  for (const item of validatedFields) {
    let resolvedRelation: DdlFieldPlanInput["relation"];
    let storedConfig = item.validated.config;

    if (item.validated.relation) {
      const requestedTargetId = item.validated.relation.targetModelId;
      let targetAppId: string;
      let targetModelId: string;
      let targetScope: "shared" | "company";

      if (requestedTargetId === "self") {
        targetAppId = appId;
        targetModelId = modelId;
        targetScope = childInput.scope;
        storedConfig = { ...storedConfig, targetModelId: modelId };
      } else {
        const targetModel = await findModelById(trx, requestedTargetId);
        if (!targetModel || targetModel.status !== "active") {
          throw new MetadataError(
            "RELATION_TARGET_NOT_FOUND",
            `Relation target model "${requestedTargetId}" not found`,
          );
        }
        if (childInput.scope === "shared" && targetModel.scope === "company") {
          throw new MetadataError(
            "SHARED_REFERENCES_COMPANY_MODEL",
            `Shared model "${childInput.apiName}" cannot have a relation targeting company-scoped model "${targetModel.apiName}"`,
          );
        }
        targetAppId = targetModel.appId;
        targetModelId = targetModel.id;
        targetScope = targetModel.scope;
      }

      let junctionTable: string | null = null;
      const inverseFieldId: string | null = item.validated.relation.inverseFieldId ?? null;
      if (item.validated.relation.kind === "one_to_many") {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `one_to_many field "${item.input.apiName}" cannot be created inline inside a new child model`,
        );
      } else if (item.validated.relation.kind === "many_to_many") {
        junctionTable = physicalJunctionTableName(item.id);
      }

      resolvedRelation = {
        kind: item.validated.relation.kind,
        targetAppId,
        targetModelId,
        targetScope,
        onDelete: item.validated.relation.onDelete,
      };

      relationRows.push({
        fieldId: item.id,
        targetModelId,
        onDelete: item.validated.relation.onDelete,
        kind: item.validated.relation.kind,
        inverseFieldId,
        junctionTable,
      });
    }

    fieldRows.push({
      id: item.id,
      modelId,
      apiName: item.input.apiName,
      label: item.input.label,
      type: item.input.type,
      required: item.input.required,
      isUnique: item.input.unique,
      config: storedConfig,
      position: item.position,
      readableRoles: item.input.readableRoles ?? null,
      writableRoles: item.input.writableRoles ?? null,
    });

    ddlFields.push({
      id: item.id,
      sqlType: item.validated.sqlType,
      required: item.input.required,
      unique: item.input.unique,
      ...(resolvedRelation ? { relation: resolvedRelation } : {}),
    });
  }

  await insertFields(trx, fieldRows);
  await insertRelations(trx, relationRows);

  const ddl = planCreateModel({
    appId,
    modelId,
    scope: childInput.scope,
    fields: ddlFields,
  });
  for (const stmt of ddl) {
    await sql.raw(stmt.sql).execute(trx);
  }

  await insertChangeLog(trx, {
    id: generateId(),
    appId,
    modelId,
    revisionFrom: 0,
    revisionTo: 1,
    planHash: "create_model",
    highestClass: "safe",
    steps: [
      {
        id: "s1",
        op: "create_model",
        class: "safe",
        description: `Create child model "${childInput.label}" (${childInput.apiName}) with ${fieldRows.length} field(s)`,
        sql: ddl.map((s) => s.sql),
      },
    ],
    appliedBy,
  });

  const created = await getModelWithFields(trx, modelId);
  if (!created) {
    throw new Error(`Created child model "${modelId}" could not be reloaded`);
  }
  return created;
}

export async function executeOneToManyWizard(
  db: DbClient,
  parentModelId: string,
  rawInput: OneToManyWizardInput,
  appliedBy: string | null = null,
): Promise<OneToManyWizardResult> {
  const parsed = OneToManyWizardInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    throw new MetadataError("INVALID_INPUT", msg);
  }
  const input = parsed.data;
  validateApiName(input.field.apiName, "field");

  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(${DDL_ADVISORY_LOCK_KEY})`.execute(trx);

    const parentModel = await getModelWithFields(trx, parentModelId);
    if (!parentModel || parentModel.status !== "active") {
      throw new MetadataError("MODEL_NOT_FOUND", `Parent model "${parentModelId}" not found`);
    }

    await assertAppUnlocked(trx, parentModel.appId, "update");

    if (parentModel.fields.some((f) => f.apiName === input.field.apiName)) {
      throw new MetadataError(
        "FIELD_NAME_TAKEN",
        `Field "${input.field.apiName}" already exists on model "${parentModel.apiName}"`,
      );
    }

    let targetModel: ModelWithFieldsDto;
    let inverseFieldId: string;
    let createdInverseFieldId: string | null = null;
    let createdChildModel = false;

    if (input.mode === "existing_model") {
      const existingTarget = await getModelWithFields(trx, input.targetModelId);
      if (!existingTarget || existingTarget.status !== "active") {
        throw new MetadataError(
          "RELATION_TARGET_NOT_FOUND",
          `Target model "${input.targetModelId}" not found`,
        );
      }

      if (existingTarget.scope === "shared" && parentModel.scope === "company") {
        throw new MetadataError(
          "SHARED_REFERENCES_COMPANY_MODEL",
          `Shared child model "${existingTarget.apiName}" cannot reference company-scoped parent model "${parentModel.apiName}"`,
        );
      }

      if (input.inverseFieldId) {
        const inv = existingTarget.fields.find((f) => f.id === input.inverseFieldId);
        if (!inv || inv.type !== "many_to_one") {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `Inverse field "${input.inverseFieldId}" must be an active many_to_one field on target model "${existingTarget.apiName}"`,
          );
        }
        const invTargetId =
          inv.relation?.targetModelId ??
          (typeof inv.config.targetModelId === "string" ? inv.config.targetModelId : undefined);
        if (invTargetId !== parentModel.id) {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `Inverse field "${inv.apiName}" does not target parent model "${parentModel.apiName}"`,
          );
        }
        targetModel = existingTarget;
        inverseFieldId = inv.id;
      } else if (input.autoInverse) {
        await assertAppUnlocked(trx, existingTarget.appId, "update");
        validateApiName(input.autoInverse.apiName, "field");

        if (existingTarget.fields.some((f) => f.apiName === input.autoInverse?.apiName)) {
          throw new MetadataError(
            "FIELD_NAME_TAKEN",
            `Field "${input.autoInverse.apiName}" already exists on target model "${existingTarget.apiName}"`,
          );
        }

        const isRequired = input.autoInverse.required ?? false;
        if (isRequired && input.autoInverse.onDelete === "set_null") {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `Inverse field "${input.autoInverse.apiName}" cannot combine required: true with onDelete: "set_null"`,
          );
        }

        const targetDesired = modelToDesiredSpec(existingTarget);
        targetDesired.fields = [
          ...(targetDesired.fields ?? []),
          {
            clientKey: `o2m_inv_${input.autoInverse.apiName}`,
            apiName: input.autoInverse.apiName,
            label: input.autoInverse.label,
            type: "many_to_one",
            required: isRequired,
            unique: false,
            config: {
              targetModelId: parentModel.id,
              onDelete: input.autoInverse.onDelete,
            },
          },
        ];

        const targetPlan = await planModelChange(trx, existingTarget.id, targetDesired);
        const appliedTarget = await applyModelChangeInTrx(
          trx,
          existingTarget.id,
          targetDesired,
          targetPlan.planHash,
          getAcknowledgeForClass(targetPlan.highestClass),
          { appliedBy },
        );

        const createdInv = appliedTarget.model.fields.find(
          (f) => f.apiName === input.autoInverse?.apiName,
        );
        if (!createdInv) {
          throw new Error(
            `Auto-created inverse field "${input.autoInverse.apiName}" could not be reloaded`,
          );
        }
        targetModel = appliedTarget.model;
        inverseFieldId = createdInv.id;
        createdInverseFieldId = createdInv.id;
      } else {
        throw new MetadataError(
          "INVALID_INPUT",
          "Either inverseFieldId or autoInverse must be provided",
        );
      }
    } else {
      const childScope = input.childModel.scope ?? parentModel.scope;
      if (childScope === "shared" && parentModel.scope === "company") {
        throw new MetadataError(
          "SHARED_REFERENCES_COMPANY_MODEL",
          `Shared child model "${input.childModel.apiName}" cannot reference company-scoped parent model "${parentModel.apiName}"`,
        );
      }

      validateApiName(input.inverseField.apiName, "field");
      if (input.childModel.fields.some((f) => f.apiName === input.inverseField.apiName)) {
        throw new MetadataError(
          "FIELD_NAME_TAKEN",
          `Duplicate field api_name "${input.inverseField.apiName}" in child model "${input.childModel.apiName}"`,
        );
      }

      const isRequired = input.inverseField.required ?? false;
      if (isRequired && input.inverseField.onDelete === "set_null") {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Inverse field "${input.inverseField.apiName}" cannot combine required: true with onDelete: "set_null"`,
        );
      }

      const inverseFieldInput: ParsedCreateFieldInput = {
        apiName: input.inverseField.apiName,
        label: input.inverseField.label,
        type: "many_to_one",
        required: isRequired,
        unique: false,
        config: {
          targetModelId: parentModel.id,
          onDelete: input.inverseField.onDelete,
        },
      };

      const createdChild = await createChildModelInTrx(
        trx,
        parentModel.appId,
        {
          apiName: input.childModel.apiName,
          label: input.childModel.label,
          scope: childScope,
          fields: [inverseFieldInput, ...input.childModel.fields],
        },
        appliedBy,
      );

      const createdInv = createdChild.fields.find((f) => f.apiName === input.inverseField.apiName);
      if (!createdInv) {
        throw new Error(
          `Created inverse field "${input.inverseField.apiName}" could not be reloaded`,
        );
      }

      targetModel = createdChild;
      inverseFieldId = createdInv.id;
      createdInverseFieldId = createdInv.id;
      createdChildModel = true;
    }

    const o2mConfig: Record<string, unknown> = {
      targetModelId: targetModel.id,
      inverseFieldId,
      ...(input.field.columns && input.field.columns.length > 0
        ? { columns: input.field.columns }
        : {}),
      ...(input.field.sumColumns && input.field.sumColumns.length > 0
        ? { sumColumns: input.field.sumColumns }
        : {}),
      ...(input.field.domain ? { domain: input.field.domain } : {}),
      ...(input.field.widget ? { widget: input.field.widget } : {}),
      ...(input.field.allowLinkExisting !== undefined
        ? { allowLinkExisting: input.field.allowLinkExisting }
        : {}),
      ...(input.field.allowCreateNew !== undefined
        ? { allowCreateNew: input.field.allowCreateNew }
        : {}),
      ...(input.field.allowReassign !== undefined
        ? { allowReassign: input.field.allowReassign }
        : {}),
    };

    const parentDesired = modelToDesiredSpec(parentModel);
    parentDesired.fields = [
      ...(parentDesired.fields ?? []),
      {
        clientKey: `o2m_${input.field.apiName}`,
        apiName: input.field.apiName,
        label: input.field.label,
        type: "one_to_many",
        required: false,
        unique: false,
        config: o2mConfig,
      },
    ];

    const parentPlan = await planModelChange(trx, parentModel.id, parentDesired);
    const appliedParent = await applyModelChangeInTrx(
      trx,
      parentModel.id,
      parentDesired,
      parentPlan.planHash,
      getAcknowledgeForClass(parentPlan.highestClass),
      { appliedBy },
    );

    const createdField = appliedParent.model.fields.find((f) => f.apiName === input.field.apiName);
    if (!createdField) {
      throw new Error(`Created one_to_many field "${input.field.apiName}" could not be reloaded`);
    }

    const reloadedParent = await getModelWithFields(trx, parentModel.id, {
      includeRelationTargets: true,
    });
    const reloadedTarget = await getModelWithFields(trx, targetModel.id, {
      includeRelationTargets: true,
    });

    if (!reloadedParent || !reloadedTarget) {
      throw new Error("Failed to reload models after one_to_many wizard");
    }

    return {
      parentModel: { ...reloadedParent, settings: reloadedParent.settings ?? {} },
      targetModel: { ...reloadedTarget, settings: reloadedTarget.settings ?? {} },
      createdInverseFieldId,
      inverseFieldId,
      createdFieldId: createdField.id,
      createdChildModel,
    };
  });
}
