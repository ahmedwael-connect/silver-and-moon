import {
  type AuthUser,
  CreateRecordRuleInputSchema,
  type FilterNode,
  type RecordRuleDto,
  UpdateRecordRuleInputSchema,
} from "@erp/shared";
import { sql } from "kysely";
import { generateId } from "../metadata/ids.js";
import { type DbExecutor, findModelById } from "../metadata/repository.js";
import { assertAppUnlocked, assertPackageItemUnlocked } from "../packages/locks.js";
import { DataError } from "./errors.js";
import { type CompiledFilter, compileFilterAst } from "./filter.js";
import type { ModelRuntime } from "./runtime.js";

export type RecordRuleAction = "read" | "update" | "delete";

interface ActiveRuleRow {
  id: string;
  role: string | null;
  domain_json: FilterNode;
  perm_read: boolean;
  perm_update: boolean;
  perm_delete: boolean;
  active: boolean;
}

function toRecordRuleDto(row: {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  description: string | null;
  role: string | null;
  domain_json: FilterNode;
  perm_read: boolean;
  perm_update: boolean;
  perm_delete: boolean;
  active: boolean;
  package_managed: boolean;
  created_at: Date;
  updated_at: Date;
}): RecordRuleDto {
  return {
    id: row.id,
    appId: row.app_id,
    modelId: row.model_id,
    name: row.name,
    description: row.description,
    role: row.role,
    domain: row.domain_json,
    permRead: row.perm_read,
    permUpdate: row.perm_update,
    permDelete: row.perm_delete,
    active: row.active,
    packageManaged: row.package_managed,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function resolvePlaceholderValue(
  value: unknown,
  user: AuthUser,
  companyId: string | null,
): unknown {
  if (value === "$user.id") {
    return user.id;
  }
  if (value === "$user.email") {
    return user.email ?? "";
  }
  if (value === "$company.id") {
    return companyId ?? "";
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolvePlaceholderValue(item, user, companyId));
  }
  return value;
}

export function resolveRuleDomainPlaceholders(
  node: FilterNode,
  user: AuthUser,
  companyId: string | null,
): FilterNode {
  if ("and" in node) {
    return { and: node.and.map((c) => resolveRuleDomainPlaceholders(c, user, companyId)) };
  }
  if ("or" in node) {
    return { or: node.or.map((c) => resolveRuleDomainPlaceholders(c, user, companyId)) };
  }
  if ("not" in node) {
    return { not: resolveRuleDomainPlaceholders(node.not, user, companyId) };
  }
  return {
    field: node.field,
    op: node.op,
    ...(node.value !== undefined
      ? { value: resolvePlaceholderValue(node.value, user, companyId) }
      : {}),
  };
}

export async function loadActiveRecordRules(
  db: DbExecutor,
  modelId: string,
): Promise<ActiveRuleRow[]> {
  const result = await sql<ActiveRuleRow>`
    SELECT id, role, domain_json, perm_read, perm_update, perm_delete, active
    FROM "public"."sm_hook_list_record_rules"(${modelId})
  `.execute(db);
  return result.rows;
}

export function ruleAppliesToAction(row: ActiveRuleRow, action: RecordRuleAction): boolean {
  if (action === "read") return row.perm_read;
  if (action === "update") return row.perm_update;
  return row.perm_delete;
}

export async function compileRecordRuleCondition(
  db: DbExecutor,
  runtime: ModelRuntime,
  user: AuthUser,
  action: RecordRuleAction,
  companyId: string | null,
  paramOffset = 0,
  tableAlias?: string,
): Promise<CompiledFilter | null> {
  if (user.roles.includes("admin")) {
    return null;
  }

  const allRules = await loadActiveRecordRules(db, runtime.modelId);
  const matching = allRules.filter((r) => r.active && ruleAppliesToAction(r, action));
  if (matching.length === 0) {
    return null;
  }

  const globalDomains: FilterNode[] = [];
  const roleDomains: FilterNode[] = [];

  for (const rule of matching) {
    const resolved = resolveRuleDomainPlaceholders(rule.domain_json, user, companyId);
    if (rule.role === null) {
      globalDomains.push(resolved);
    } else if (user.roles.includes(rule.role)) {
      roleDomains.push(resolved);
    }
  }

  if (globalDomains.length === 0 && roleDomains.length === 0) {
    return null;
  }

  const clauses: FilterNode[] = [...globalDomains];
  if (roleDomains.length === 1) {
    const single = roleDomains[0];
    if (single) clauses.push(single);
  } else if (roleDomains.length > 1) {
    clauses.push({ or: roleDomains });
  }

  if (clauses.length === 0) {
    return null;
  }

  const composed: FilterNode = clauses.length === 1 && clauses[0] ? clauses[0] : { and: clauses };

  return compileFilterAst(runtime, composed, paramOffset, tableAlias ? { tableAlias } : undefined);
}

export class RecordRuleService {
  constructor(private readonly db: DbExecutor) {}

  async listByModel(modelId: string): Promise<RecordRuleDto[]> {
    const model = await findModelById(this.db, modelId);
    if (!model) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
    }

    const rows = await this.db
      .selectFrom("_sys_record_rules")
      .selectAll()
      .where("model_id", "=", modelId)
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute();

    return rows.map(toRecordRuleDto);
  }

  async create(modelId: string, rawInput: unknown): Promise<RecordRuleDto> {
    const model = await findModelById(this.db, modelId);
    if (!model) {
      throw new DataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
    }

    await assertAppUnlocked(this.db, model.appId, "create record rule");

    const input = CreateRecordRuleInputSchema.parse(rawInput);
    const id = `rr_${generateId()}`;

    const row = await this.db
      .insertInto("_sys_record_rules")
      .values({
        id,
        app_id: model.appId,
        model_id: modelId,
        name: input.name,
        description: input.description ?? null,
        role: input.role ?? null,
        domain_json: input.domain,
        perm_read: input.permRead,
        perm_update: input.permUpdate,
        perm_delete: input.permDelete,
        active: input.active,
        package_managed: false,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    return toRecordRuleDto(row);
  }

  async update(id: string, rawInput: unknown): Promise<RecordRuleDto> {
    const existing = await this.db
      .selectFrom("_sys_record_rules")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new DataError("RECORD_RULE_NOT_FOUND", `Record rule "${id}" not found`);
    }

    await assertAppUnlocked(this.db, existing.app_id, "update record rule");
    assertPackageItemUnlocked(existing.package_managed, "record rule");

    const input = UpdateRecordRuleInputSchema.parse(rawInput);

    const row = await this.db
      .updateTable("_sys_record_rules")
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.domain !== undefined ? { domain_json: input.domain } : {}),
        ...(input.permRead !== undefined ? { perm_read: input.permRead } : {}),
        ...(input.permUpdate !== undefined ? { perm_update: input.permUpdate } : {}),
        ...(input.permDelete !== undefined ? { perm_delete: input.permDelete } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        updated_at: new Date(),
      })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();

    return toRecordRuleDto(row);
  }

  async delete(id: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_record_rules")
      .select(["id", "app_id", "package_managed"])
      .where("id", "=", id)
      .executeTakeFirst();

    if (!existing) {
      throw new DataError("RECORD_RULE_NOT_FOUND", `Record rule "${id}" not found`);
    }

    await assertAppUnlocked(this.db, existing.app_id, "delete record rule");
    assertPackageItemUnlocked(existing.package_managed, "record rule");

    await this.db.deleteFrom("_sys_record_rules").where("id", "=", id).execute();
  }
}
