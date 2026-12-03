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

export class WorkflowService {
  constructor(
    private readonly db: DbClient,
    private readonly cache: ModelRuntimeCache,
  ) {}

  async getWorkflowByModelId(modelId: string): Promise<WorkflowDto | null> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("id", "=", modelId)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!model) {
      throw new WorkflowError("MODEL_NOT_FOUND", `Model "${modelId}" not found`, 404);
    }

    const row = await this.db
      .selectFrom("_sys_workflows as w")
      .innerJoin("_sys_fields as f", "f.id", "w.field_id")
      .select([
        "w.id",
        "w.app_id",
        "w.model_id",
        "w.field_id",
        "f.api_name as field_api_name",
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
      .executeTakeFirst();

    if (!row) {
      return null;
    }

    return {
      id: row.id,
      appId: row.app_id,
      modelId: row.model_id,
      fieldId: row.field_id,
      fieldApiName: row.field_api_name,
      initialState: row.initial_state,
      lockedStates: Array.isArray(row.locked_states) ? row.locked_states : [],
      transitions: Array.isArray(row.transitions) ? row.transitions : [],
      packageManaged: row.package_managed,
      enabled: row.enabled,
      revision: row.revision,
      createdBy: row.created_by,
      updatedBy: row.updated_by,
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
    };
  }

  async upsertWorkflow(
    modelId: string,
    input: UpsertWorkflowInput,
    actorId: string | null,
  ): Promise<WorkflowDto> {
    const dto = await this.db.transaction().execute(async (trx) => {
      const model = await trx
        .selectFrom("_sys_models")
        .select(["id", "app_id"])
        .where("id", "=", modelId)
        .where("status", "=", "active")
        .executeTakeFirst();

      if (!model) {
        throw new WorkflowError("MODEL_NOT_FOUND", `Model "${modelId}" not found`, 404);
      }

      const field = await trx
        .selectFrom("_sys_fields")
        .select(["id", "api_name", "type", "config"])
        .where("id", "=", input.fieldId)
        .where("model_id", "=", modelId)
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

      const existing = await trx
        .selectFrom("_sys_workflows")
        .select(["id", "revision", "package_managed"])
        .where("model_id", "=", modelId)
        .executeTakeFirst();

      if (existing) {
        assertPackageItemUnlocked(existing.package_managed, "workflow");
      }

      if (existing) {
        if (input.baseRevision !== undefined && input.baseRevision !== existing.revision) {
          throw new WorkflowError(
            "PLAN_STALE",
            `Workflow was modified concurrently (expected revision ${input.baseRevision}, current ${existing.revision})`,
            409,
          );
        }

        const updated = await trx
          .updateTable("_sys_workflows")
          .set({
            field_id: input.fieldId,
            initial_state: input.initialState,
            locked_states: JSON.stringify(uniqueLockedStates) as unknown as string[],
            transitions: JSON.stringify(normalizedTransitions) as unknown as WorkflowTransition[],
            enabled: input.enabled,
            revision: existing.revision + 1,
            updated_by: actorId,
            updated_at: sql`now()`,
          })
          .where("id", "=", existing.id)
          .returningAll()
          .executeTakeFirstOrThrow();

        return {
          id: updated.id,
          appId: updated.app_id,
          modelId: updated.model_id,
          fieldId: updated.field_id,
          fieldApiName: field.api_name,
          initialState: updated.initial_state,
          lockedStates: Array.isArray(updated.locked_states) ? updated.locked_states : [],
          transitions: Array.isArray(updated.transitions) ? updated.transitions : [],
          enabled: updated.enabled,
          revision: updated.revision,
          createdBy: updated.created_by,
          updatedBy: updated.updated_by,
          createdAt: toIso(updated.created_at),
          updatedAt: toIso(updated.updated_at),
        };
      }

      const id = generateWorkflowId();
      const inserted = await trx
        .insertInto("_sys_workflows")
        .values({
          id,
          app_id: model.app_id,
          model_id: modelId,
          field_id: input.fieldId,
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

      return {
        id: inserted.id,
        appId: inserted.app_id,
        modelId: inserted.model_id,
        fieldId: inserted.field_id,
        fieldApiName: field.api_name,
        initialState: inserted.initial_state,
        lockedStates: Array.isArray(inserted.locked_states) ? inserted.locked_states : [],
        transitions: Array.isArray(inserted.transitions) ? inserted.transitions : [],
        enabled: inserted.enabled,
        revision: inserted.revision,
        createdBy: inserted.created_by,
        updatedBy: inserted.updated_by,
        createdAt: toIso(inserted.created_at),
        updatedAt: toIso(inserted.updated_at),
      };
    });

    this.cache.invalidate(modelId);
    return dto;
  }

  async deleteWorkflow(modelId: string): Promise<void> {
    const model = await this.db
      .selectFrom("_sys_models")
      .select(["id"])
      .where("id", "=", modelId)
      .where("status", "=", "active")
      .executeTakeFirst();

    if (!model) {
      throw new WorkflowError("MODEL_NOT_FOUND", `Model "${modelId}" not found`, 404);
    }

    const existing = await this.db
      .selectFrom("_sys_workflows")
      .select(["id", "package_managed"])
      .where("model_id", "=", modelId)
      .executeTakeFirst();

    if (!existing) {
      throw new WorkflowError(
        "WORKFLOW_NOT_FOUND",
        `No workflow configured for model "${modelId}"`,
        404,
      );
    }

    assertPackageItemUnlocked(existing.package_managed, "workflow");

    await this.db.deleteFrom("_sys_workflows").where("model_id", "=", modelId).execute();

    this.cache.invalidate(modelId);
  }
}
