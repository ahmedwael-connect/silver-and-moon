import {
  type CreateSequenceInput,
  type SequenceDto,
  type SequenceListResponse,
  type SequenceResetPeriod,
  type UpdateSequenceInput,
  computeSequencePeriodKey,
  formatSequenceValue,
} from "@erp/shared";
import { type Kysely, sql } from "kysely";
import type { Database, DbClient } from "../db/client.js";
import { generateId } from "../metadata/ids.js";
import { assertPackageItemUnlocked } from "../packages/locks.js";
import { SequenceError } from "./errors.js";

function mapPgCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

export interface ListSequencesQuery {
  appId?: string;
  enabled?: boolean;
  limit: number;
  offset: number;
  withTotal: boolean;
}

function toSequenceDto(row: {
  id: string;
  app_id: string;
  name: string;
  label: string;
  prefix: string;
  suffix: string;
  padding: number;
  step: number;
  start_value: number;
  reset_period: SequenceResetPeriod;
  package_managed?: boolean;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Date;
  updated_at: Date;
}): SequenceDto {
  return {
    id: row.id,
    appId: row.app_id,
    name: row.name,
    label: row.label,
    prefix: row.prefix,
    suffix: row.suffix,
    padding: row.padding,
    step: row.step,
    startValue: row.start_value,
    resetPeriod: row.reset_period,
    packageManaged: row.package_managed ?? false,
    enabled: row.enabled,
    revision: row.revision,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export class SequenceService {
  constructor(private readonly db: DbClient) {}

  async listSequences(query: ListSequencesQuery): Promise<SequenceListResponse> {
    let baseQuery = this.db.selectFrom("_sys_sequences").selectAll();
    if (query.appId !== undefined) {
      baseQuery = baseQuery.where("app_id", "=", query.appId);
    }
    if (query.enabled !== undefined) {
      baseQuery = baseQuery.where("enabled", "=", query.enabled);
    }

    const rows = await baseQuery
      .orderBy("name", "asc")
      .limit(query.limit + 1)
      .offset(query.offset)
      .execute();

    const hasMore = rows.length > query.limit;
    const items = rows.slice(0, query.limit).map(toSequenceDto);

    let total: number | undefined;
    if (query.withTotal) {
      let countQuery = this.db
        .selectFrom("_sys_sequences")
        .select((eb) => eb.fn.countAll<string>().as("count"));
      if (query.appId !== undefined) {
        countQuery = countQuery.where("app_id", "=", query.appId);
      }
      if (query.enabled !== undefined) {
        countQuery = countQuery.where("enabled", "=", query.enabled);
      }
      const countRow = await countQuery.executeTakeFirst();
      total = Number(countRow?.count ?? "0");
    }

    return {
      data: items,
      page: {
        limit: query.limit,
        offset: query.offset,
        hasMore,
        ...(total !== undefined ? { total } : {}),
      },
    };
  }

  async getSequence(sequenceId: string): Promise<SequenceDto> {
    const row = await this.db
      .selectFrom("_sys_sequences")
      .selectAll()
      .where("id", "=", sequenceId)
      .executeTakeFirst();

    if (!row) {
      throw new SequenceError("SEQUENCE_NOT_FOUND", `Sequence "${sequenceId}" was not found`, 404);
    }
    return toSequenceDto(row);
  }

  async createSequence(input: CreateSequenceInput, actorId: string | null): Promise<SequenceDto> {
    const app = await this.db
      .selectFrom("_sys_apps")
      .select("id")
      .where("id", "=", input.appId)
      .executeTakeFirst();
    if (!app) {
      throw new SequenceError("APP_NOT_FOUND", `App "${input.appId}" was not found`, 404);
    }

    const id = generateId();
    try {
      const inserted = await this.db
        .insertInto("_sys_sequences")
        .values({
          id,
          app_id: input.appId,
          name: input.name,
          label: input.label,
          prefix: input.prefix,
          suffix: input.suffix,
          padding: input.padding,
          step: input.step,
          start_value: input.startValue,
          reset_period: input.resetPeriod,
          enabled: input.enabled ?? true,
          revision: 1,
          created_by: actorId,
          updated_by: actorId,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      return toSequenceDto(inserted);
    } catch (err) {
      if (mapPgCode(err) === "23505") {
        throw new SequenceError(
          "SEQUENCE_NAME_TAKEN",
          `Sequence "${input.name}" already exists in this app`,
          409,
        );
      }
      throw err;
    }
  }

  async updateSequence(
    sequenceId: string,
    input: UpdateSequenceInput,
    actorId: string | null,
  ): Promise<SequenceDto> {
    const existing = await this.db
      .selectFrom("_sys_sequences")
      .selectAll()
      .where("id", "=", sequenceId)
      .executeTakeFirst();

    if (!existing) {
      throw new SequenceError("SEQUENCE_NOT_FOUND", `Sequence "${sequenceId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "sequence");

    const updated = await this.db
      .updateTable("_sys_sequences")
      .set({
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.prefix !== undefined ? { prefix: input.prefix } : {}),
        ...(input.suffix !== undefined ? { suffix: input.suffix } : {}),
        ...(input.padding !== undefined ? { padding: input.padding } : {}),
        ...(input.step !== undefined ? { step: input.step } : {}),
        ...(input.startValue !== undefined ? { start_value: input.startValue } : {}),
        ...(input.resetPeriod !== undefined ? { reset_period: input.resetPeriod } : {}),
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        revision: existing.revision + 1,
        updated_by: actorId,
        updated_at: new Date(),
      })
      .where("id", "=", sequenceId)
      .where("revision", "=", input.baseRevision)
      .returningAll()
      .executeTakeFirst();

    if (!updated) {
      throw new SequenceError(
        "PLAN_STALE",
        `Sequence "${sequenceId}" was modified concurrently; expected revision ${input.baseRevision}`,
        409,
      );
    }

    return toSequenceDto(updated);
  }

  async deleteSequence(sequenceId: string): Promise<void> {
    const existing = await this.db
      .selectFrom("_sys_sequences")
      .select(["id", "package_managed"])
      .where("id", "=", sequenceId)
      .executeTakeFirst();

    if (!existing) {
      throw new SequenceError("SEQUENCE_NOT_FOUND", `Sequence "${sequenceId}" was not found`, 404);
    }

    assertPackageItemUnlocked(existing.package_managed, "sequence");

    await this.db.deleteFrom("_sys_sequences").where("id", "=", sequenceId).execute();
  }

  /**
   * Allocates the next formatted sequence value atomically inside `trxOrDb`.
   */
  async nextValue(
    trxOrDb: Kysely<Database>,
    input: {
      appId: string;
      sequenceId?: string;
      name?: string;
      companyId: string | null;
      now?: Date;
    },
  ): Promise<string> {
    let seqQuery = trxOrDb
      .selectFrom("_sys_sequences")
      .selectAll()
      .where("app_id", "=", input.appId);

    if (input.sequenceId !== undefined) {
      seqQuery = seqQuery.where("id", "=", input.sequenceId);
    } else if (input.name !== undefined) {
      seqQuery = seqQuery.where("name", "=", input.name);
    } else {
      throw new SequenceError("INVALID_INPUT", "Sequence id or name is required", 400);
    }

    const seq = await seqQuery.executeTakeFirst();
    if (!seq) {
      throw new SequenceError(
        "SEQUENCE_NOT_FOUND",
        `Sequence "${input.sequenceId ?? input.name ?? ""}" was not found in app`,
        404,
      );
    }
    if (!seq.enabled) {
      throw new SequenceError("SEQUENCE_DISABLED", `Sequence "${seq.name}" is disabled`, 400);
    }

    const now = input.now ?? new Date();
    const companyKey = input.companyId ?? "__shared__";
    const periodKey = computeSequencePeriodKey(seq.reset_period, now);

    const result = await sql<{ current_value: string }>`
      INSERT INTO _sys_sequence_counters (sequence_id, company_key, period_key, current_value)
      VALUES (${seq.id}, ${companyKey}, ${periodKey}, ${seq.start_value})
      ON CONFLICT (sequence_id, company_key, period_key)
      DO UPDATE SET
        current_value = _sys_sequence_counters.current_value + ${seq.step},
        updated_at = now()
      RETURNING current_value
    `.execute(trxOrDb);

    const row = result.rows[0];
    if (!row) {
      throw new Error("Sequence counter upsert did not return a row");
    }

    return formatSequenceValue(
      { prefix: seq.prefix, suffix: seq.suffix, padding: seq.padding },
      Number(row.current_value),
      now,
    );
  }
}
