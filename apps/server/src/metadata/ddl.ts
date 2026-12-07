import type { ModelScope, OnDeleteAction, RelationKind } from "@erp/shared";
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
  fkJunctionSourceName,
  fkJunctionTargetName,
  ixCompanyIndexName,
  ixIndexName,
  ixJunctionTargetName,
  physicalColumnName,
  physicalJunctionTableName,
  physicalSchemaName,
  physicalTableName,
  SM_APP_USER_ROLE,
  SM_COMPANY_ISOLATION_POLICY,
  uqCidConstraintName,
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
  kind: "create_schema" | "create_table" | "create_index" | "grant" | "rls";
  sql: string;
  description: string;
}

export interface DdlFieldPlanInput {
  id: string;
  sqlType: string;
  required: boolean;
  unique: boolean;
  relation?: {
    kind?: RelationKind;
    targetAppId: string;
    targetModelId: string;
    targetScope?: ModelScope;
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
  const compiledGrant =
    sql`GRANT USAGE ON SCHEMA ${schemaIdent} TO ${sql.id(SM_APP_USER_ROLE)}`.compile(ddlCompilerDb);

  return [
    {
      kind: "create_schema",
      sql: compiled.sql,
      description: `Create schema ${physicalSchemaName(appId)}`,
    },
    {
      kind: "grant",
      sql: compiledGrant.sql,
      description: `Grant schema usage on ${physicalSchemaName(appId)} to ${SM_APP_USER_ROLE}`,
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
    tableConstraints.push(
      sql`CONSTRAINT ${sql.id(uqCidConstraintName(spec.modelId))} UNIQUE (${sql.id("company_id")}, ${sql.id("id")})`,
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
    if (field.sqlType === "") {
      // Virtual / junction-backed relations (one_to_many, many_to_many) have no column on the parent table.
      if (field.relation?.kind === "many_to_many") {
        indexStatements.push(
          ...planCreateJunctionTable({
            appId: spec.appId,
            modelId: spec.modelId,
            fieldId: field.id,
            sourceScope: spec.scope,
            targetAppId: field.relation.targetAppId,
            targetModelId: field.relation.targetModelId,
            targetScope: field.relation.targetScope,
          }),
        );
      }
      continue;
    }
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
      const isCompositeCompanyFk =
        spec.scope === "company" && field.relation.targetScope === "company";

      if (isCompositeCompanyFk) {
        const onDeleteClause =
          field.relation.onDelete === "set_null"
            ? sql`SET NULL (${colIdent})`
            : field.relation.onDelete === "cascade"
              ? sql`CASCADE`
              : sql`RESTRICT`;
        tableConstraints.push(
          sql`CONSTRAINT ${sql.id(fkConstraintName(field.id))} FOREIGN KEY (${sql.id("company_id")}, ${colIdent}) REFERENCES ${targetTable} (${sql.id("company_id")}, ${sql.id("id")}) ON DELETE ${onDeleteClause}`,
        );
      } else {
        const onDeleteSql =
          field.relation.onDelete === "set_null"
            ? "SET NULL"
            : field.relation.onDelete === "cascade"
              ? "CASCADE"
              : "RESTRICT";
        tableConstraints.push(
          sql`CONSTRAINT ${sql.id(fkConstraintName(field.id))} FOREIGN KEY (${colIdent}) REFERENCES ${targetTable} (${sql.id("id")}) ON DELETE ${sql.raw(onDeleteSql)}`,
        );
      }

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

  const postStatements: DdlStatement[] = [...indexStatements];

  const compiledGrant =
    sql`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${qualifiedTable} TO ${sql.id(SM_APP_USER_ROLE)}`.compile(
      ddlCompilerDb,
    );
  postStatements.push({
    kind: "grant",
    sql: compiledGrant.sql,
    description: `Grant DML on ${schemaName}.${tableName} to ${SM_APP_USER_ROLE}`,
  });

  if (spec.scope === "company") {
    const compiledEnableRls = sql`ALTER TABLE ${qualifiedTable} ENABLE ROW LEVEL SECURITY`.compile(
      ddlCompilerDb,
    );
    const compiledForceRls = sql`ALTER TABLE ${qualifiedTable} FORCE ROW LEVEL SECURITY`.compile(
      ddlCompilerDb,
    );
    const compiledPolicy = sql`CREATE POLICY ${sql.id(
      SM_COMPANY_ISOLATION_POLICY,
    )} ON ${qualifiedTable} USING (${sql.id("company_id")} = NULLIF(current_setting('app.current_company_id', true), '')::uuid) WITH CHECK (${sql.id("company_id")} = NULLIF(current_setting('app.current_company_id', true), '')::uuid)`.compile(
      ddlCompilerDb,
    );

    postStatements.push(
      {
        kind: "rls",
        sql: compiledEnableRls.sql,
        description: `Enable RLS on ${schemaName}.${tableName}`,
      },
      {
        kind: "rls",
        sql: compiledForceRls.sql,
        description: `Force RLS on ${schemaName}.${tableName}`,
      },
      {
        kind: "rls",
        sql: compiledPolicy.sql,
        description: `Create policy ${SM_COMPANY_ISOLATION_POLICY} on ${schemaName}.${tableName}`,
      },
    );
  }

  return [
    {
      kind: "create_table",
      sql: compiledTable.sql,
      description: `Create table ${schemaName}.${tableName}`,
    },
    ...postStatements,
  ];
}

export interface DdlJunctionPlanInput {
  appId: string;
  modelId: string;
  fieldId: string;
  sourceScope: ModelScope;
  targetAppId: string;
  targetModelId: string;
  targetScope?: ModelScope;
}

export function planCreateJunctionTable(spec: DdlJunctionPlanInput): DdlStatement[] {
  assertHexId(spec.appId, "app");
  assertHexId(spec.modelId, "model");
  assertHexId(spec.fieldId, "field");
  assertHexId(spec.targetAppId, "targetApp");
  assertHexId(spec.targetModelId, "targetModel");

  const schemaName = physicalSchemaName(spec.appId);
  const junctionName = physicalJunctionTableName(spec.fieldId);
  const qualifiedJunction = sql`${sql.id(schemaName)}.${sql.id(junctionName)}`;
  const sourceTable = sql`${sql.id(schemaName)}.${sql.id(physicalTableName(spec.modelId))}`;
  const targetTable = sql`${sql.id(physicalSchemaName(spec.targetAppId))}.${sql.id(physicalTableName(spec.targetModelId))}`;

  const columns: RawBuilder<unknown>[] = [];
  if (spec.sourceScope === "company") {
    columns.push(sql`${sql.id("company_id")} uuid NOT NULL`);
  }
  columns.push(sql`${sql.id("source_id")} uuid NOT NULL`);
  columns.push(sql`${sql.id("target_id")} uuid NOT NULL`);

  const constraints: RawBuilder<unknown>[] = [
    sql`PRIMARY KEY (${sql.id("source_id")}, ${sql.id("target_id")})`,
  ];

  if (spec.sourceScope === "company") {
    constraints.push(
      sql`CONSTRAINT ${sql.id(fkJunctionSourceName(spec.fieldId))} FOREIGN KEY (${sql.id("company_id")}, ${sql.id("source_id")}) REFERENCES ${sourceTable} (${sql.id("company_id")}, ${sql.id("id")}) ON DELETE CASCADE`,
    );
  } else {
    constraints.push(
      sql`CONSTRAINT ${sql.id(fkJunctionSourceName(spec.fieldId))} FOREIGN KEY (${sql.id("source_id")}) REFERENCES ${sourceTable} (${sql.id("id")}) ON DELETE CASCADE`,
    );
  }

  if (spec.sourceScope === "company" && spec.targetScope === "company") {
    constraints.push(
      sql`CONSTRAINT ${sql.id(fkJunctionTargetName(spec.fieldId))} FOREIGN KEY (${sql.id("company_id")}, ${sql.id("target_id")}) REFERENCES ${targetTable} (${sql.id("company_id")}, ${sql.id("id")}) ON DELETE CASCADE`,
    );
  } else {
    constraints.push(
      sql`CONSTRAINT ${sql.id(fkJunctionTargetName(spec.fieldId))} FOREIGN KEY (${sql.id("target_id")}) REFERENCES ${targetTable} (${sql.id("id")}) ON DELETE CASCADE`,
    );
  }

  const compiledTable =
    sql`CREATE TABLE ${qualifiedJunction} (${sql.join([...columns, ...constraints], sql`, `)})`.compile(
      ddlCompilerDb,
    );

  const idxName = ixJunctionTargetName(spec.fieldId);
  const compiledIdx =
    sql`CREATE INDEX ${sql.id(idxName)} ON ${qualifiedJunction} (${sql.id("target_id")})`.compile(
      ddlCompilerDb,
    );

  const compiledGrant =
    sql`GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE ${qualifiedJunction} TO ${sql.id(SM_APP_USER_ROLE)}`.compile(
      ddlCompilerDb,
    );

  const statements: DdlStatement[] = [
    {
      kind: "create_table",
      sql: compiledTable.sql,
      description: `Create junction table ${schemaName}.${junctionName}`,
    },
    {
      kind: "create_index",
      sql: compiledIdx.sql,
      description: `Create index ${idxName} on ${schemaName}.${junctionName}`,
    },
    {
      kind: "grant",
      sql: compiledGrant.sql,
      description: `Grant DML on ${schemaName}.${junctionName} to ${SM_APP_USER_ROLE}`,
    },
  ];

  if (spec.sourceScope === "company") {
    const compiledEnableRls =
      sql`ALTER TABLE ${qualifiedJunction} ENABLE ROW LEVEL SECURITY`.compile(ddlCompilerDb);
    const compiledForceRls = sql`ALTER TABLE ${qualifiedJunction} FORCE ROW LEVEL SECURITY`.compile(
      ddlCompilerDb,
    );
    const compiledPolicy = sql`CREATE POLICY ${sql.id(
      SM_COMPANY_ISOLATION_POLICY,
    )} ON ${qualifiedJunction} USING (${sql.id("company_id")} = NULLIF(current_setting('app.current_company_id', true), '')::uuid) WITH CHECK (${sql.id("company_id")} = NULLIF(current_setting('app.current_company_id', true), '')::uuid)`.compile(
      ddlCompilerDb,
    );

    statements.push(
      {
        kind: "rls",
        sql: compiledEnableRls.sql,
        description: `Enable RLS on ${schemaName}.${junctionName}`,
      },
      {
        kind: "rls",
        sql: compiledForceRls.sql,
        description: `Force RLS on ${schemaName}.${junctionName}`,
      },
      {
        kind: "rls",
        sql: compiledPolicy.sql,
        description: `Create policy ${SM_COMPANY_ISOLATION_POLICY} on ${schemaName}.${junctionName}`,
      },
    );
  }

  return statements;
}
