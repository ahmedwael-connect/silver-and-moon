import type { ModelWithFieldsDto } from "@erp/shared";
import { sql } from "kysely";
import type { DbExecutor } from "../../src/metadata/repository.js";

export async function seedRows(
  db: DbExecutor,
  model: ModelWithFieldsDto,
  rows: Array<Record<string, unknown>>,
  companyId?: string,
): Promise<string[]> {
  const fieldByApiName = new Map(model.fields.map((f) => [f.apiName, f]));
  const ids: string[] = [];

  for (const row of rows) {
    const colIdents = [];
    const valueParams = [];
    if (companyId !== undefined) {
      colIdents.push(sql.id("company_id"));
      valueParams.push(sql`${companyId}`);
    }
    for (const [apiName, val] of Object.entries(row)) {
      const field = fieldByApiName.get(apiName);
      if (!field) {
        throw new Error(`Unknown field "${apiName}" in seedRows`);
      }
      colIdents.push(sql.id(field.physicalColumn));
      valueParams.push(sql`${val}`);
    }

    const res = await sql<{ id: string }>`
      INSERT INTO ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)}
        (${sql.join(colIdents, sql`, `)})
      VALUES (${sql.join(valueParams, sql`, `)})
      RETURNING id::text AS id
    `.execute(db);

    const insertedId = res.rows[0]?.id;
    if (insertedId) {
      ids.push(insertedId);
    }
  }

  return ids;
}

export async function countRows(db: DbExecutor, model: ModelWithFieldsDto): Promise<number> {
  const res = await sql<{ count: string }>`
    SELECT count(*)::text AS count
    FROM ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)}
  `.execute(db);
  return Number(res.rows[0]?.count ?? "0");
}

export async function fetchAllRows(
  db: DbExecutor,
  model: ModelWithFieldsDto,
): Promise<Array<Record<string, unknown>>> {
  const res = await sql<Record<string, unknown>>`
    SELECT * FROM ${sql.id(model.physicalSchema)}.${sql.id(model.physicalTable)}
    ORDER BY created_at ASC, id ASC
  `.execute(db);
  return res.rows;
}
