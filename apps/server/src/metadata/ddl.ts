import type { ModelScope, OnDeleteAction } from "@erp/shared";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type RawBuilder,
  sql,
} from "kysely";
import { MetadataError } from "./errors.js";
import {
  fkCompanyConstraintName,
  fkConstraintName,
  ixCompanyIndexName,
  ixIndexName,
  physicalColumnName,
  physicalSchemaName,
  physicalTableName,
  uqConstraintName,
} from "./ids.js";

const HEX_ID_PATTERN = /^[0-9a-f]{16}$/;

// In-memory Kysely compiler used exclusively to render Postgres-quoted DDL without a DB connection.
const ddlCompilerDb = new Kysely<Record<string, never>>({
  dialect: {
    createAdapter: () => new PostgresAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new PostgresIntrospector(db),
    createQueryCompiler: () => new PostgresQueryCompiler(),
  },
});

function assertHexId(id: string, label: string): void {
  if (!HEX_ID_PATTERN.test(id)) {
    throw new MetadataError("INVALID_INPUT", `Invalid internal ${label} ID "${id}"`);
  }
}

export interface DdlStatement {
  kind: "create_schema" | "create_table" | "create_index";
  sql: string;
  description: string;
}

export interface DdlFieldPlanInput {
  id: string;
  sqlType: string;
  required: boolean;
  unique: boolean;
  relation?: {
    targetAppId: string;
    targetModelId: string;
    onDelete: OnDeleteAction;
  };
}

export interface DdlModelPlanInput {
  appId: string;
  modelId: string;
  scope: ModelScope;
  fields: DdlFieldPlanInput[];
}

export function planCreateAppSchema(appId: string): DdlStatement[] {
  assertHexId(appId, "app");
  const schemaIdent = sql.id(physicalSchemaName(appId));
  const compiled = sql`CREATE SCHEMA ${schemaIdent}`.compile(ddlCompilerDb);

  return [
    {
      kind: "create_schema",
      sql: compiled.sql,
      description: `Create schema ${physicalSchemaName(appId)}`,
    },
  ];
}

export function planCreateModel(spec: DdlModelPlanInput): DdlStatement[] {
  assertHexId(spec.appId, "app");
  assertHexId(spec.modelId, "model");

  const schemaName = physicalSchemaName(spec.appId);
  const tableName = physicalTableName(spec.modelId);
  const qualifiedTable = sql`${sql.id(schemaName)}.${sql.id(tableName)}`;

  const columnDefs: RawBuilder<unknown>[] = [
    sql`${sql.id("id")} uuid PRIMARY KEY DEFAULT gen_random_uuid()`,
    sql`${sql.id("created_at")} timestamptz NOT NULL DEFAULT now()`,
    sql`${sql.id("updated_at")} timestamptz NOT NULL DEFAULT now()`,
    sql`${sql.id("created_by")} text`,
    sql`${sql.id("updated_by")} text`,
  ];

  const tableConstraints: RawBuilder<unknown>[] = [];
  const indexStatements: DdlStatement[] = [];

  if (spec.scope === "company") {
    columnDefs.push(sql`${sql.id("company_id")} uuid NOT NULL`);
    tableConstraints.push(
      sql`CONSTRAINT ${sql.id(fkCompanyConstraintName(spec.modelId))} FOREIGN KEY (${sql.id("company_id")}) REFERENCES ${sql.id("public")}.${sql.id("_sys_companies")} (${sql.id("id")}) ON DELETE RESTRICT`,
    );
    const companyIdxName = ixCompanyIndexName(spec.modelId);
    const compiledCompanyIdx =
      sql`CREATE INDEX ${sql.id(companyIdxName)} ON ${qualifiedTable} (${sql.id("company_id")})`.compile(
        ddlCompilerDb,
      );
    indexStatements.push({
      kind: "create_index",
      sql: compiledCompanyIdx.sql,
      description: `Create index ${companyIdxName} on ${schemaName}.${tableName}`,
    });
  }

  for (const field of spec.fields) {
    assertHexId(field.id, "field");
    const colName = physicalColumnName(field.id);
    const colIdent = sql.id(colName);
    const notNullClause = field.required ? sql` NOT NULL` : sql``;

    columnDefs.push(sql`${colIdent} ${sql.raw(field.sqlType)}${notNullClause}`);

    if (field.unique) {
      if (spec.scope === "company") {
        tableConstraints.push(
          sql`CONSTRAINT ${sql.id(uqConstraintName(field.id))} UNIQUE (${sql.id("company_id")}, ${colIdent})`,
        );
      } else {
        tableConstraints.push(
          sql`CONSTRAINT ${sql.id(uqConstraintName(field.id))} UNIQUE (${colIdent})`,
        );
      }
    }

    if (field.relation) {
      assertHexId(field.relation.targetAppId, "targetApp");
      assertHexId(field.relation.targetModelId, "targetModel");

      const targetTable = sql`${sql.id(physicalSchemaName(field.relation.targetAppId))}.${sql.id(physicalTableName(field.relation.targetModelId))}`;
      const onDeleteSql = field.relation.onDelete === "set_null" ? "SET NULL" : "RESTRICT";

      tableConstraints.push(
        sql`CONSTRAINT ${sql.id(fkConstraintName(field.id))} FOREIGN KEY (${colIdent}) REFERENCES ${targetTable} (${sql.id("id")}) ON DELETE ${sql.raw(onDeleteSql)}`,
      );

      const idxName = ixIndexName(field.id);
      const compiledIdx =
        sql`CREATE INDEX ${sql.id(idxName)} ON ${qualifiedTable} (${colIdent})`.compile(
          ddlCompilerDb,
        );

      indexStatements.push({
        kind: "create_index",
        sql: compiledIdx.sql,
        description: `Create index ${idxName} on ${schemaName}.${tableName}`,
      });
    }
  }

  const allTableItems = [...columnDefs, ...tableConstraints];
  const compiledTable =
    sql`CREATE TABLE ${qualifiedTable} (${sql.join(allTableItems, sql`, `)})`.compile(
      ddlCompilerDb,
    );

  return [
    {
      kind: "create_table",
      sql: compiledTable.sql,
      description: `Create table ${schemaName}.${tableName}`,
    },
    ...indexStatements,
  ];
}
