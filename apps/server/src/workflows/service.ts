import { randomUUID } from "node:crypto";
import {
  ExpressionSyntaxError,
  type UpsertWorkflowInput,
  type WorkflowDto,
  type WorkflowTransition,
  extractSelectOptions,
  parseExpression,
} from "@erp/shared";
import { sql } from "kysely";
import type { ModelRuntimeCache } from "../data/runtime.js";
import type { DbClient } from "../db/client.js";
import type { DbExecutor } from "../metadata/repository.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { WorkflowError } from "./errors.js";

function toIso(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return new Date(String(value)).toISOString();
}

function generateWorkflowId(): string {
  return `wf_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

interface WorkflowJoinedRow {
  id: string;
  app_id: string;
  model_id: string;
  field_id: string;
  field_api_name: string;
  label: string | null;
  is_primary: boolean;
  show_in_form: boolean;
  position: number;
  initial_state: string;
  locked_states: unknown;
  transitions: unknown;
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: unknown;
  updated_at: unknown;
}

function mapRowToDto(row: WorkflowJoinedRow): WorkflowDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    fieldId: row.field_id,
    fieldApiName: row.field_api_name,
    label: row.label ?? null,
    isPrimary: Boolean(row.is_primary),
    showInForm: Boolean(row.show_in_form),
    position: row.position ?? 0,
    initialState: row.initial_state,
    lockedStates: Array.isArray(row.locked_states) ? (row.locked_states as string[]) : [],
    transitions: Array.isArray(row.transitions) ? (row.transitions as WorkflowTransition[]) : [],
    ...(row.package_managed !== undefined ? { packageManaged: row.package_managed } : {}),
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function isUniqueConstraintError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  return code === "23505";
}

export class WorkflowService {
  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
  ) {}

  private async ensureActiveModel(
    trx: DbExecutor,
    modelId: string,
  ): Promise<{ id: string; app_id: string }> {
    const model = await trx
      .selectFrom("_sys_models")
      .select(["id", "app_id"])
      .where("id", "=", modelId)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!model) {
      throw new WorkflowError("MODEL_NOT_FOUND", `Model "${modelId}" not found`, 404);
    }
    return model;
  }

  private async validateAndNormalizeInput(
    trx: DbExecutor,
    model: { id: string; app_id: string },
    input: UpsertWorkflowInput,
  ): Promise<{
    fieldApiName: string;
    uniqueLockedStates: string[];
    normalizedTransitions: WorkflowTransition[];
  }> {
    const field = await trx
      .selectFrom("_sys_fields")
      .select(["id", "api_name", "type", "config"])
      .where("id", "=", input.fieldId)
      .where("model_id", "=", model.id)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!field || field.type !== "select") {
      throw new WorkflowError(
        "INVALID_INPUT",
        "Workflow field must be an active select field on this model",
        400,
      );
    }

    const optionValues = new Set(extractSelectOptions(field.config).map((o) => o.value));
    if (!optionValues.has(input.initialState)) {
      throw new WorkflowError(
        "INVALID_INPUT",
        `Initial state "${input.initialState}" is not a valid option on field "${field.api_name}"`,
        400,
      );
    }

    const uniqueLockedStates: string[] = [];
    const seenLocked = new Set<string>();
    for (const st of input.lockedStates) {
      if (!optionValues.has(st)) {
        throw new WorkflowError(
          "INVALID_INPUT",
          `Locked state "${st}" is not a valid option on field "${field.api_name}"`,
          400,
        );
      }
      if (!seenLocked.has(st)) {
        seenLocked.add(st);
        uniqueLockedStates.push(st);
      }
    }

    const normalizedTransitions: WorkflowTransition[] = [];
    for (const tr of input.transitions) {
      for (const fromState of tr.fromStates) {
        if (!optionValues.has(fromState)) {
          throw new WorkflowError(
            "INVALID_INPUT",
            `Transition "${tr.name}" fromState "${fromState}" is not a valid option on field "${field.api_name}"`,
            400,
          );
        }
      }
      if (!optionValues.has(tr.toState)) {
        throw new WorkflowError(
          "INVALID_INPUT",
          `Transition "${tr.name}" toState "${tr.toState}" is not a valid option on field "${field.api_name}"`,
          400,
        );
      }

      if (tr.guardExpr) {
        try {
          parseExpression(tr.guardExpr);
        } catch (err) {
          const msg =
            err instanceof ExpressionSyntaxError ? err.message : "Invalid guard expression";
          throw new WorkflowError(
            "RULE_EXPRESSION_INVALID",
            `Transition "${tr.name}" guard expression invalid: ${msg}`,
            400,
          );
        }
      }

      if (tr.scriptId) {
        const script = await trx
          .selectFrom("_sys_scripts")
          .select(["id", "app_id", "trigger"])
          .where("id", "=", tr.scriptId)
          .executeTakeFirst();

        if (!script || script.app_id !== model.app_id || script.trigger !== "action") {
          throw new WorkflowError(
            "SCRIPT_NOT_FOUND",
            `Transition "${tr.name}" script "${tr.scriptId}" must be an action-trigger script in this app`,
            404,
          );
        }
      }

      normalizedTransitions.push({
        name: tr.name,
        label: tr.label,
        fromStates: tr.fromStates,
        toState: tr.toState,
        variant: tr.variant,
        allowedRoles: tr.allowedRoles,
        guardExpr: tr.guardExpr ?? null,
        confirmTitle: tr.confirmTitle ?? null,
        confirmMessage: tr.confirmMessage ?? null,
        scriptId: tr.scriptId ?? null,
      });
    }

    return {
      fieldApiName: field.api_name,
      uniqueLockedStates,
      normalizedTransitions,
    };
  }

  async listWorkflowsByModelId(modelId: string): Promise<WorkflowDto[]> {
    await this.ensureActiveModel(this.db, modelId);

    const rows = await this.db
      .selectFrom("_sys_workflows as w")
      .innerJoin("_sys_fields as f", "f.id", "w.field_id")
      .select([
        "w.id",
        "w.app_id",
        "w.model_id",
        "w.field_id",
        "f.api_name as field_api_name",
        "w.label",
        "w.is_primary",
        "w.show_in_form",
        "w.position",
        "w.initial_state",
        "w.locked_states",
        "w.transitions",
        "w.package_managed",
        "w.enabled",
        "w.revision",
        "w.created_by",
        "w.updated_by",
        "w.created_at",
        "w.updated_at",
      ])
      .where("w.model_id", "=", modelId)
      .where("f.status", "=", "active")
      .orderBy("w.is_primary", "desc")
      .orderBy("w.position", "asc")
      .orderBy("w.created_at", "asc")
      .execute();

    return rows.map((row) => mapRowToDto(row));
  }

  async getWorkflowByModelId(modelId: string): Promise<WorkflowDto | null> {
    const workflows = await this.listWorkflowsByModelId(modelId);
    return workflows.find((w) => w.isPrimary) ?? workflows[0] ?? null;
  }

  async createWorkflow(
    modelId: string,
    input: UpsertWorkflowInput,
    actorId: string | null,
  ): Promise<WorkflowDto> {
    const dto = await this.db.transaction().execute(async (trx) => {
      const model = await this.ensureActiveModel(trx, modelId);
      const { fieldApiName, uniqueLockedStates, normalizedTransitions } =
        await this.validateAndNormalizeInput(trx, model, input);

      const existingCountRows = await trx
        .selectFrom("_sys_workflows")
        .select(["id"])
        .where("model_id", "=", modelId)
        .execute();

      const shouldBePrimary =
        input.isPrimary === true ||
        (input.isPrimary === undefined && existingCountRows.length === 0);

      if (shouldBePrimary) {
        await trx
          .updateTable("_sys_workflows")
          .set({ is_primary: false })
          .where("model_id", "=", modelId)
          .where("is_primary", "=", true)
          .execute();
      }

      const duplicate = await trx
        .selectFrom("_sys_workflows")
        .select(["id"])
        .where("model_id", "=", modelId)
        .where("field_id", "=", input.fieldId)
        .executeTakeFirst();

      if (duplicate) {
        throw new WorkflowError(
          "INVALID_INPUT",
          `A workflow track already exists for field "${fieldApiName}" on this model`,
          409,
        );
      }

      const id = generateWorkflowId();
      try {
        const inserted = await trx
          .insertInto("_sys_workflows")
          .values({
            id,
            app_id: model.app_id,
            model_id: modelId,
            field_id: input.fieldId,
            label: input.label ?? null,
            is_primary: shouldBePrimary,
            show_in_form: input.showInForm ?? false,
            position: input.position ?? existingCountRows.length,
            initial_state: input.initialState,
            locked_states: JSON.stringify(uniqueLockedStates) as unknown as string[],
            transitions: JSON.stringify(normalizedTransitions) as unknown as WorkflowTransition[],
            enabled: input.enabled,
            revision: 1,
            created_by: actorId,
            updated_by: actorId,
          })
          .returningAll()
          .executeTakeFirstOrThrow();

        return mapRowToDto({
          ...inserted,
          field_api_name: fieldApiName,
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw new WorkflowError(
            "INVALID_INPUT",
            `A workflow track already exists for field "${fieldApiName}" on this model`,
            409,
          );
        }
        throw err;
      }
    });

    this.cache.invalidate(modelId);
    return dto;
  }

  async updateWorkflowById(
    workflowId: string,
    input: UpsertWorkflowInput,
    actorId: string | null,
  ): Promise<WorkflowDto> {
    const dto = await this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("_sys_workflows")
        .select([
          "id",
          "app_id",
          "model_id",
          "revision",
          "package_managed",
          "is_primary",
          "position",
        ])
        .where("id", "=", workflowId)
        .executeTakeFirst();

      if (!existing) {
        throw new WorkflowError("WORKFLOW_NOT_FOUND", `Workflow "${workflowId}" not found`, 404);
      }

      assertPackageItemUnlocked(existing.package_managed, "workflow");

      if (input.baseRevision !== undefined && input.baseRevision !== existing.revision) {
        throw new WorkflowError(
          "PLAN_STALE",
          `Workflow was modified concurrently (expected revision ${input.baseRevision}, current ${existing.revision})`,
          409,
        );
      }

      const model = await this.ensureActiveModel(trx, existing.model_id);
      const { fieldApiName, uniqueLockedStates, normalizedTransitions } =
        await this.validateAndNormalizeInput(trx, model, input);

      const nextIsPrimary = input.isPrimary !== undefined ? input.isPrimary : existing.is_primary;
      if (nextIsPrimary && !existing.is_primary) {
        await trx
          .updateTable("_sys_workflows")
          .set({ is_primary: false })
          .where("model_id", "=", existing.model_id)
          .where("id", "!=", workflowId)
          .where("is_primary", "=", true)
          .execute();
      }

      try {
        const updated = await trx
          .updateTable("_sys_workflows")
          .set({
            field_id: input.fieldId,
            label: input.label ?? null,
            is_primary: nextIsPrimary,
            show_in_form: input.showInForm ?? false,
            position: input.position ?? existing.position,
            initial_state: input.initialState,
            locked_states: JSON.stringify(uniqueLockedStates) as unknown as string[],
            transitions: JSON.stringify(normalizedTransitions) as unknown as WorkflowTransition[],
            enabled: input.enabled,
            revision: existing.revision + 1,
            updated_by: actorId,
            updated_at: sql`now()`,
          })
          .where("id", "=", workflowId)
          .returningAll()
          .executeTakeFirstOrThrow();

        return mapRowToDto({
          ...updated,
          field_api_name: fieldApiName,
        });
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          throw new WorkflowError(
            "INVALID_INPUT",
            `A workflow track already exists for field "${fieldApiName}" on this model`,
            409,
          );
        }
        throw err;
      }
    });

    this.cache.invalidate(dto.modelId);
    return dto;
  }

  async deleteWorkflowById(workflowId: string): Promise<void> {
    const modelId = await this.db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom("_sys_workflows")
        .select(["id", "model_id", "is_primary", "package_managed"])
        .where("id", "=", workflowId)
        .executeTakeFirst();

      if (!existing) {
        throw new WorkflowError("WORKFLOW_NOT_FOUND", `Workflow "${workflowId}" not found`, 404);
      }

      assertPackageItemUnlocked(existing.package_managed, "workflow");

      await trx.deleteFrom("_sys_workflows").where("id", "=", workflowId).execute();

      if (existing.is_primary) {
        const nextPrimary = await trx
          .selectFrom("_sys_workflows")
          .select(["id"])
          .where("model_id", "=", existing.model_id)
          .orderBy("position", "asc")
          .orderBy("created_at", "asc")
          .executeTakeFirst();

        if (nextPrimary) {
          await trx
            .updateTable("_sys_workflows")
            .set({ is_primary: true })
            .where("id", "=", nextPrimary.id)
            .execute();
        }
      }

      return existing.model_id;
    });

    this.cache.invalidate(modelId);
  }

  async upsertWorkflow(
    modelId: string,
    input: UpsertWorkflowInput,
    actorId: string | null,
  ): Promise<WorkflowDto> {
    const existing = await this.db
      .selectFrom("_sys_workflows")
      .select(["id"])
      .where("model_id", "=", modelId)
      .orderBy("is_primary", "desc")
      .orderBy("position", "asc")
      .orderBy("created_at", "asc")
      .executeTakeFirst();

    if (existing) {
      return this.updateWorkflowById(
        existing.id,
        {
          ...input,
          isPrimary: input.isPrimary ?? true,
        },
        actorId,
      );
    }

    return this.createWorkflow(
      modelId,
      {
        ...input,
        isPrimary: input.isPrimary ?? true,
      },
      actorId,
    );
  }

  async deleteWorkflow(modelId: string): Promise<void> {
    await this.ensureActiveModel(this.db, modelId);

    const existing = await this.db
      .selectFrom("_sys_workflows")
      .select(["id"])
      .where("model_id", "=", modelId)
      .orderBy("is_primary", "desc")
      .orderBy("position", "asc")
      .orderBy("created_at", "asc")
      .executeTakeFirst();

    if (!existing) {
      throw new WorkflowError(
        "WORKFLOW_NOT_FOUND",
        `No workflow configured for model "${modelId}"`,
        404,
      );
    }

    await this.deleteWorkflowById(existing.id);
  }
}
