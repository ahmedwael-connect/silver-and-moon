import { CreateModelIndexInputSchema, type ModelIndexDto } from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { MetadataError } from "./errors.js";
import { generateId, physicalColumnName } from "./ids.js";
import { getModelWithFields, insertChangeLog } from "./repository.js";

const DDL_LOCK_KEY = 7357001;

function userIndexPhysicalName(indexId: string): string {
  return `ixu_${indexId}`;
}

export class ModelIndexService {
  constructor(private readonly db: DbClient) {}

  async listIndexes(modelId: string): Promise<ModelIndexDto[]> {
    const model = await getModelWithFields(this.db, modelId);
    if (!model) {
      throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found.`);
    }

    const fieldApiNameById = new Map(model.fields.map((f) => [f.id, f.apiName]));
    const rows = await this.db
      .selectFrom("_sys_indexes")
      .selectAll()
      .where("model_id", "=", modelId)
      .orderBy("created_at", "asc")
      .execute();

    return rows.map((row) => ({
      id: row.id,
      appId: row.app_id,
      modelId: row.model_id,
      name: row.name,
      fieldIds: row.field_ids,
      fieldApiNames: row.field_ids
        .map((fid) => fieldApiNameById.get(fid))
        .filter((name): name is string => name !== undefined),
      isUnique: row.is_unique,
      createdBy: row.created_by,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async createIndex(
    modelId: string,
    rawInput: unknown,
    actorId: string | null,
  ): Promise<ModelIndexDto> {
    const parsed = CreateModelIndexInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new MetadataError(
        "INVALID_INPUT",
        parsed.error.issues[0]?.message ?? "Invalid index definition.",
      );
    }
    const input = parsed.data;

    if (new Set(input.fieldIds).size !== input.fieldIds.length) {
      throw new MetadataError("INVALID_INPUT", "Index fields must be distinct.");
    }

    return this.db.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(${DDL_LOCK_KEY})`.execute(trx);

      const model = await getModelWithFields(trx, modelId);
      if (!model) {
        throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found.`);
      }
      if (model.status !== "active") {
        throw new MetadataError("MODEL_ARCHIVED", `Model "${model.apiName}" is archived.`);
      }

      const existing = await trx
        .selectFrom("_sys_indexes")
        .select("id")
        .where("model_id", "=", modelId)
        .where("name", "=", input.name)
        .executeTakeFirst();
      if (existing) {
        throw new MetadataError(
          "INDEX_NAME_TAKEN",
          `Index "${input.name}" already exists on model "${model.apiName}".`,
        );
      }

      const fieldById = new Map(model.fields.map((f) => [f.id, f]));
      const fieldApiNames: string[] = [];
      const physicalColumns: string[] = [];
      if (model.scope === "company") {
        physicalColumns.push("company_id");
      }

      for (const fieldId of input.fieldIds) {
        const field = fieldById.get(fieldId);
        if (!field) {
          throw new MetadataError(
            "INVALID_INPUT",
            `Field "${fieldId}" does not exist on model "${model.apiName}".`,
          );
        }
        fieldApiNames.push(field.apiName);
        physicalColumns.push(physicalColumnName(field.id));
      }

      const id = generateId();
      const physicalName = userIndexPhysicalName(id);
      const uniqueKeyword = input.isUnique ? sql`UNIQUE ` : sql``;
      const columnIds = sql.join(
        physicalColumns.map((col) => sql.id(col)),
        sql`, `,
      );

      try {
        await sql`CREATE ${uniqueKeyword}INDEX ${sql.id(physicalName)} ON ${sql.id(model.physicalSchema, model.physicalTable)} (${columnIds})`.execute(
          trx,
        );
      } catch (err: unknown) {
        const pgCode =
          typeof err === "object" && err !== null && "code" in err
            ? String((err as { code: unknown }).code)
            : "";
        if (pgCode === "23505") {
          throw new MetadataError(
            "INVALID_INPUT",
            "Cannot create unique index: duplicate values exist in existing records.",
          );
        }
        throw err;
      }

      const inserted = await trx
        .insertInto("_sys_indexes")
        .values({
          id,
          app_id: model.appId,
          model_id: model.id,
          name: input.name,
          physical_name: physicalName,
          field_ids: JSON.stringify(input.fieldIds) as unknown as string[],
          is_unique: input.isUnique,
          created_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await insertChangeLog(trx, {
        id: generateId(),
        appId: model.appId,
        modelId: model.id,
        revisionFrom: model.revision,
        revisionTo: model.revision,
        planHash: `index:${id}`,
        highestClass: "safe",
        steps: [
          {
            op: "create_index",
            description: `Create ${input.isUnique ? "unique " : ""}index "${input.name}" on (${fieldApiNames.join(", ")})`,
          },
        ],
        appliedBy: actorId,
      });

      return {
        id: inserted.id,
        appId: inserted.app_id,
        modelId: inserted.model_id,
        name: inserted.name,
        fieldIds: inserted.field_ids,
        fieldApiNames,
        isUnique: inserted.is_unique,
        createdBy: inserted.created_by,
        createdAt: inserted.created_at.toISOString(),
      };
    });
  }

  async deleteIndex(modelId: string, indexId: string, actorId: string | null): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(${DDL_LOCK_KEY})`.execute(trx);

      const model = await getModelWithFields(trx, modelId);
      if (!model) {
        throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found.`);
      }

      const row = await trx
        .selectFrom("_sys_indexes")
        .selectAll()
        .where("id", "=", indexId)
        .where("model_id", "=", modelId)
        .executeTakeFirst();
      if (!row) {
        throw new MetadataError("INDEX_NOT_FOUND", `Index "${indexId}" not found.`);
      }

      await sql`DROP INDEX IF EXISTS ${sql.id(model.physicalSchema, row.physical_name)}`.execute(
        trx,
      );

      await trx.deleteFrom("_sys_indexes").where("id", "=", indexId).execute();

      await insertChangeLog(trx, {
        id: generateId(),
        appId: model.appId,
        modelId: model.id,
        revisionFrom: model.revision,
        revisionTo: model.revision,
        planHash: `index_drop:${indexId}`,
        highestClass: "safe",
        steps: [
          {
            op: "drop_index",
            description: `Drop index "${row.name}"`,
          },
        ],
        appliedBy: actorId,
      });
    });
  }
}
