import {
  type DriftDiscrepancy,
  type FieldDto,
  MAX_DEFAULT_COLUMNS,
  type ModelVerificationReport,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { MetadataError } from "./errors.js";
import { validateFieldDefinition } from "./field-types.js";
import {
  fkCompanyConstraintName,
  fkConstraintName,
  ixCompanyIndexName,
  ixIndexName,
  physicalColumnName,
  physicalJunctionTableName,
  SM_COMPANY_ISOLATION_POLICY,
  uqCidConstraintName,
  uqConstraintName,
} from "./ids.js";
import { type DbExecutor, findModelById, getModelWithFields, listAllModels } from "./repository.js";

interface LiveColumnRow {
  column_name: string;
  data_type: string;
  numeric_precision: number | null;
  numeric_scale: number | null;
  is_nullable: "YES" | "NO";
}

interface LiveConstraintRow {
  conname: string;
  contype: string;
  confdeltype: string;
  col_names: string[];
}

function expectedColumnSpec(field: FieldDto): {
  dataType: string;
  precision?: number;
  scale?: number;
} {
  const validated = validateFieldDefinition({
    apiName: field.apiName,
    label: field.label,
    type: field.type,
    required: field.required,
    unique: field.unique,
    config: field.config,
  });

  switch (field.type) {
    case "text":
    case "select":
      return { dataType: "text" };
    case "number":
      return { dataType: "bigint" };
    case "decimal": {
      const match = /^numeric\((\d+),\s*(\d+)\)$/.exec(validated.sqlType);
      return {
        dataType: "numeric",
        ...(match?.[1] !== undefined ? { precision: Number(match[1]) } : {}),
        ...(match?.[2] !== undefined ? { scale: Number(match[2]) } : {}),
      };
    }
    case "boolean":
      return { dataType: "boolean" };
    case "date":
      return { dataType: "date" };
    case "datetime":
      return { dataType: "timestamp with time zone" };
    case "image":
    case "file":
    case "many_to_one":
      return { dataType: "uuid" };
    case "one_to_many":
    case "many_to_many":
      return { dataType: "" };
  }
}

function formatExpectedType(spec: ReturnType<typeof expectedColumnSpec>): string {
  if (spec.dataType === "numeric" && spec.precision !== undefined && spec.scale !== undefined) {
    return `numeric(${spec.precision},${spec.scale})`;
  }
  return spec.dataType;
}

function formatLiveType(col: LiveColumnRow): string {
  if (col.data_type === "numeric" && col.numeric_precision !== null && col.numeric_scale !== null) {
    return `numeric(${col.numeric_precision},${col.numeric_scale})`;
  }
  return col.data_type;
}

export async function verifyModel(
  db: DbExecutor,
  modelId: string,
): Promise<ModelVerificationReport> {
  const model = await getModelWithFields(db, modelId);
  if (!model) {
    throw new MetadataError("MODEL_NOT_FOUND", `Model "${modelId}" not found`);
  }

  // Archived models are preserved as zm_* tables and intentionally excluded from live drift checks.
  if (model.status === "archived") {
    return {
      modelId: model.id,
      apiName: model.apiName,
      physicalSchema: model.physicalSchema,
      physicalTable: model.physicalTable,
      clean: true,
      discrepancies: [],
    };
  }

  const discrepancies: DriftDiscrepancy[] = [];

  const schemaRes = await sql<{ schema_name: string }>`
    SELECT schema_name
    FROM information_schema.schemata
    WHERE schema_name = ${model.physicalSchema}
  `.execute(db);

  if (schemaRes.rows.length === 0) {
    discrepancies.push({
      kind: "missing_schema",
      target: model.physicalSchema,
      expected: "exists",
      actual: "missing",
    });
    return {
      modelId: model.id,
      apiName: model.apiName,
      physicalSchema: model.physicalSchema,
      physicalTable: model.physicalTable,
      clean: false,
      discrepancies,
    };
  }

  const tableRes = await sql<{ table_name: string }>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = ${model.physicalSchema}
      AND table_name = ${model.physicalTable}
  `.execute(db);

  if (tableRes.rows.length === 0) {
    discrepancies.push({
      kind: "missing_table",
      target: `${model.physicalSchema}.${model.physicalTable}`,
      expected: "exists",
      actual: "missing",
    });
    return {
      modelId: model.id,
      apiName: model.apiName,
      physicalSchema: model.physicalSchema,
      physicalTable: model.physicalTable,
      clean: false,
      discrepancies,
    };
  }

  const columnsRes = await sql<LiveColumnRow>`
    SELECT column_name, data_type, numeric_precision, numeric_scale, is_nullable
    FROM information_schema.columns
    WHERE table_schema = ${model.physicalSchema}
      AND table_name = ${model.physicalTable}
  `.execute(db);

  const liveColumns = new Map(columnsRes.rows.map((c) => [c.column_name, c]));

  const systemColumns: Array<{ name: string; dataType: string; nullable: boolean }> = [
    { name: "id", dataType: "uuid", nullable: false },
    { name: "created_at", dataType: "timestamp with time zone", nullable: false },
    { name: "updated_at", dataType: "timestamp with time zone", nullable: false },
    { name: "created_by", dataType: "text", nullable: true },
    { name: "updated_by", dataType: "text", nullable: true },
    ...(model.scope === "company"
      ? [{ name: "company_id", dataType: "uuid", nullable: false }]
      : []),
  ];

  for (const sysCol of systemColumns) {
    const live = liveColumns.get(sysCol.name);
    if (!live) {
      discrepancies.push({
        kind: "missing_column",
        target: sysCol.name,
        expected: sysCol.dataType,
        actual: "missing",
      });
      continue;
    }
    if (live.data_type !== sysCol.dataType) {
      discrepancies.push({
        kind: "type_mismatch",
        target: sysCol.name,
        expected: sysCol.dataType,
        actual: live.data_type,
      });
    }
    const liveNullable = live.is_nullable === "YES";
    if (liveNullable !== sysCol.nullable) {
      discrepancies.push({
        kind: "nullability_mismatch",
        target: sysCol.name,
        expected: sysCol.nullable ? "NULL" : "NOT NULL",
        actual: liveNullable ? "NULL" : "NOT NULL",
      });
    }
  }

  const constraintsRes = await sql<LiveConstraintRow>`
    SELECT
      c.conname,
      c.contype::text,
      c.confdeltype::text,
      COALESCE(
        array_agg(a.attname::text ORDER BY u.ord) FILTER (WHERE a.attname IS NOT NULL),
        ARRAY[]::text[]
      ) AS col_names
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    LEFT JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS u(attnum, ord) ON true
    LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
    WHERE n.nspname = ${model.physicalSchema}
      AND t.relname = ${model.physicalTable}
    GROUP BY c.conname, c.contype, c.confdeltype
  `.execute(db);

  const liveConstraints = new Map(constraintsRes.rows.map((c) => [c.conname, c]));

  const indexesRes = await sql<{
    indexname: string;
    indisunique: boolean;
    col_names: string[];
  }>`
    SELECT
      i.relname::text AS indexname,
      ix.indisunique,
      COALESCE(
        array_agg(a.attname::text ORDER BY u.ord) FILTER (WHERE a.attname IS NOT NULL),
        ARRAY[]::text[]
      ) AS col_names
    FROM pg_index ix
    JOIN pg_class t ON t.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_class i ON i.oid = ix.indexrelid
    LEFT JOIN LATERAL unnest(ix.indkey::int2[]) WITH ORDINALITY AS u(attnum, ord) ON true
    LEFT JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = u.attnum
    WHERE n.nspname = ${model.physicalSchema}
      AND t.relname = ${model.physicalTable}
    GROUP BY i.relname, ix.indisunique
  `.execute(db);

  const liveIndexDetails = new Map(indexesRes.rows.map((i) => [i.indexname, i]));
  const liveIndexes = new Set(indexesRes.rows.map((i) => i.indexname));

  if (model.scope === "company") {
    const fkcName = fkCompanyConstraintName(model.id);
    const fkc = liveConstraints.get(fkcName);
    if (!fkc || fkc.contype !== "f" || fkc.confdeltype !== "r") {
      discrepancies.push({
        kind: "missing_fk_constraint",
        target: `company_id (${fkcName})`,
        expected:
          "FOREIGN KEY (company_id) REFERENCES public._sys_companies(id) ON DELETE RESTRICT",
        actual: fkc ? `${fkc.contype}:${fkc.confdeltype}` : "missing",
      });
    }

    const ixcName = ixCompanyIndexName(model.id);
    if (!liveIndexes.has(ixcName)) {
      discrepancies.push({
        kind: "missing_fk_index",
        target: `company_id (${ixcName})`,
        expected: "INDEX (company_id)",
        actual: "missing",
      });
    }

    const uqCidName = uqCidConstraintName(model.id);
    const uqCid = liveConstraints.get(uqCidName);
    if (
      !uqCid ||
      uqCid.contype !== "u" ||
      uqCid.col_names.length !== 2 ||
      uqCid.col_names[0] !== "company_id" ||
      uqCid.col_names[1] !== "id"
    ) {
      discrepancies.push({
        kind: "missing_unique_constraint",
        target: `company_id, id (${uqCidName})`,
        expected: "UNIQUE (company_id, id)",
        actual: uqCid ? `UNIQUE (${uqCid.col_names.join(", ")})` : "missing",
      });
    }

    const rlsRes = await sql<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>`
      SELECT c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      INNER JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${model.physicalSchema}
        AND c.relname = ${model.physicalTable}
    `.execute(db);

    const rlsRow = rlsRes.rows[0];
    if (!rlsRow || !rlsRow.relrowsecurity) {
      discrepancies.push({
        kind: "missing_rls",
        target: `${model.physicalSchema}.${model.physicalTable}`,
        expected: "ROW LEVEL SECURITY enabled",
        actual: "disabled",
      });
    }
    if (!rlsRow || !rlsRow.relforcerowsecurity) {
      discrepancies.push({
        kind: "missing_force_rls",
        target: `${model.physicalSchema}.${model.physicalTable}`,
        expected: "FORCE ROW LEVEL SECURITY enabled",
        actual: "disabled",
      });
    }

    const policyRes = await sql<{ policyname: string }>`
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = ${model.physicalSchema}
        AND tablename = ${model.physicalTable}
        AND policyname = ${SM_COMPANY_ISOLATION_POLICY}
    `.execute(db);

    if (policyRes.rows.length === 0) {
      discrepancies.push({
        kind: "missing_rls",
        target: `${model.physicalSchema}.${model.physicalTable} (${SM_COMPANY_ISOLATION_POLICY})`,
        expected: `policy ${SM_COMPANY_ISOLATION_POLICY}`,
        actual: "missing",
      });
    }
  }

  for (const field of model.fields) {
    if (field.type === "one_to_many") {
      continue;
    }
    if (field.type === "many_to_many") {
      const junctionName = physicalJunctionTableName(field.id);
      const juncTableRes = await sql<{ table_name: string }>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = ${model.physicalSchema}
          AND table_name = ${junctionName}
      `.execute(db);
      if (juncTableRes.rows.length === 0) {
        discrepancies.push({
          kind: "missing_junction_table",
          target: `${model.physicalSchema}.${junctionName}`,
          expected: "exists",
          actual: "missing",
        });
        continue;
      }
      if (model.scope === "company") {
        const juncRlsRes = await sql<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>`
          SELECT c.relrowsecurity, c.relforcerowsecurity
          FROM pg_class c
          INNER JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = ${model.physicalSchema}
            AND c.relname = ${junctionName}
        `.execute(db);
        const juncRls = juncRlsRes.rows[0];
        if (!juncRls || !juncRls.relrowsecurity) {
          discrepancies.push({
            kind: "missing_rls",
            target: `${model.physicalSchema}.${junctionName}`,
            expected: "ROW LEVEL SECURITY enabled",
            actual: "disabled",
          });
        }
        if (!juncRls || !juncRls.relforcerowsecurity) {
          discrepancies.push({
            kind: "missing_force_rls",
            target: `${model.physicalSchema}.${junctionName}`,
            expected: "FORCE ROW LEVEL SECURITY enabled",
            actual: "disabled",
          });
        }
        const juncPolicyRes = await sql<{ policyname: string }>`
          SELECT policyname
          FROM pg_policies
          WHERE schemaname = ${model.physicalSchema}
            AND tablename = ${junctionName}
            AND policyname = ${SM_COMPANY_ISOLATION_POLICY}
        `.execute(db);
        if (juncPolicyRes.rows.length === 0) {
          discrepancies.push({
            kind: "missing_rls",
            target: `${model.physicalSchema}.${junctionName} (${SM_COMPANY_ISOLATION_POLICY})`,
            expected: `policy ${SM_COMPANY_ISOLATION_POLICY}`,
            actual: "missing",
          });
        }
      }
      continue;
    }

    const colName = physicalColumnName(field.id);
    const live = liveColumns.get(colName);
    const expectedSpec = expectedColumnSpec(field);
    const expectedTypeStr = formatExpectedType(expectedSpec);

    if (!live) {
      discrepancies.push({
        kind: "missing_column",
        target: `${field.apiName} (${colName})`,
        expected: expectedTypeStr,
        actual: "missing",
      });
    } else {
      const liveTypeStr = formatLiveType(live);
      if (liveTypeStr !== expectedTypeStr) {
        discrepancies.push({
          kind: "type_mismatch",
          target: `${field.apiName} (${colName})`,
          expected: expectedTypeStr,
          actual: liveTypeStr,
        });
      }

      const expectedNullable = !field.required;
      const liveNullable = live.is_nullable === "YES";
      if (liveNullable !== expectedNullable) {
        discrepancies.push({
          kind: "nullability_mismatch",
          target: `${field.apiName} (${colName})`,
          expected: expectedNullable ? "NULL" : "NOT NULL",
          actual: liveNullable ? "NULL" : "NOT NULL",
        });
      }
    }

    if (field.unique) {
      const uqName = uqConstraintName(field.id);
      const uq = liveConstraints.get(uqName);
      const expectedUniqueCols = model.scope === "company" ? ["company_id", colName] : [colName];
      if (!uq || uq.contype !== "u") {
        discrepancies.push({
          kind: "missing_unique_constraint",
          target: `${field.apiName} (${uqName})`,
          expected: `UNIQUE (${expectedUniqueCols.join(", ")})`,
          actual: "missing",
        });
      } else {
        const actualCols = uq.col_names;
        const matches =
          actualCols.length === expectedUniqueCols.length &&
          expectedUniqueCols.every((c) => actualCols.includes(c));
        if (!matches) {
          discrepancies.push({
            kind: "unique_scope_mismatch",
            target: `${field.apiName} (${uqName})`,
            expected: `UNIQUE (${expectedUniqueCols.join(", ")})`,
            actual: `UNIQUE (${actualCols.join(", ")})`,
          });
        }
      }
    }

    if (field.relation) {
      const fkName = fkConstraintName(field.id);
      const fk = liveConstraints.get(fkName);
      const expectedDelType =
        field.relation.onDelete === "set_null"
          ? "n"
          : field.relation.onDelete === "cascade"
            ? "c"
            : "r";

      if (!fk || fk.contype !== "f") {
        discrepancies.push({
          kind: "missing_fk_constraint",
          target: `${field.apiName} (${fkName})`,
          expected: `FOREIGN KEY ON DELETE ${field.relation.onDelete.toUpperCase()}`,
          actual: "missing",
        });
      } else {
        if (fk.confdeltype !== expectedDelType) {
          discrepancies.push({
            kind: "fk_on_delete_mismatch",
            target: `${field.apiName} (${fkName})`,
            expected: expectedDelType,
            actual: fk.confdeltype,
          });
        }

        if (model.scope === "company") {
          const targetModel = await findModelById(db, field.relation.targetModelId);
          if (targetModel && targetModel.scope === "company") {
            const isCompositeFk =
              fk.col_names.length === 2 &&
              fk.col_names[0] === "company_id" &&
              fk.col_names[1] === colName;
            if (!isCompositeFk) {
              discrepancies.push({
                kind: "fk_company_scope_mismatch",
                target: `${field.apiName} (${fkName})`,
                expected: `FOREIGN KEY (company_id, ${colName})`,
                actual: `FOREIGN KEY (${fk.col_names.join(", ")})`,
              });
            }
          }
        }
      }

      const ixName = ixIndexName(field.id);
      if (!liveIndexes.has(ixName)) {
        discrepancies.push({
          kind: "missing_fk_index",
          target: `${field.apiName} (${ixName})`,
          expected: "INDEX",
          actual: "missing",
        });
      }
    }
  }

  // Check model settings for dangling or type-invalid field references
  const activeFieldById = new Map(model.fields.map((f) => [f.id, f]));
  if (model.settings?.displayFieldId !== undefined) {
    const df = activeFieldById.get(model.settings.displayFieldId);
    if (!df) {
      discrepancies.push({
        kind: "invalid_setting_reference",
        target: "settings.displayFieldId",
        expected: "active text field",
        actual: "missing or archived field",
      });
    } else if (df.type !== "text") {
      discrepancies.push({
        kind: "invalid_setting_reference",
        target: "settings.displayFieldId",
        expected: "active text field",
        actual: `field type ${df.type}`,
      });
    }
  }

  if (model.settings?.defaultColumnIds !== undefined) {
    const cols = model.settings.defaultColumnIds;
    const uniqueSet = new Set(cols);
    const missing = cols.filter((id) => !activeFieldById.has(id));
    if (cols.length < 1 || cols.length > MAX_DEFAULT_COLUMNS || uniqueSet.size !== cols.length) {
      discrepancies.push({
        kind: "invalid_setting_reference",
        target: "settings.defaultColumnIds",
        expected: `1-${MAX_DEFAULT_COLUMNS} unique active fields`,
        actual: `length ${cols.length} (${uniqueSet.size} unique)`,
      });
    } else if (missing.length > 0) {
      discrepancies.push({
        kind: "invalid_setting_reference",
        target: "settings.defaultColumnIds",
        expected: "active fields on model",
        actual: `${missing.length} missing or archived field(s)`,
      });
    }
  }

  // Check user-defined indexes in _sys_indexes (existence, uniqueness, and exact column bindings)
  const userIndexes = await db
    .selectFrom("_sys_indexes")
    .select(["name", "physical_name", "field_ids", "is_unique"])
    .where("model_id", "=", model.id)
    .execute();
  for (const idx of userIndexes) {
    const liveIdx = liveIndexDetails.get(idx.physical_name);
    const expectedCols = [
      ...(model.scope === "company" ? ["company_id"] : []),
      ...(idx.field_ids ?? []).map((fid) => physicalColumnName(fid)),
    ];
    if (!liveIdx) {
      discrepancies.push({
        kind: "missing_user_index",
        target: `${idx.name} (${idx.physical_name})`,
        expected: `${idx.is_unique ? "UNIQUE INDEX" : "INDEX"} (${expectedCols.join(", ")})`,
        actual: "missing",
      });
    } else {
      const colsMatch =
        liveIdx.col_names.length === expectedCols.length &&
        expectedCols.every((c, i) => liveIdx.col_names[i] === c);
      if (liveIdx.indisunique !== idx.is_unique || !colsMatch) {
        discrepancies.push({
          kind: "missing_user_index",
          target: `${idx.name} (${idx.physical_name})`,
          expected: `${idx.is_unique ? "UNIQUE INDEX" : "INDEX"} (${expectedCols.join(", ")})`,
          actual: `${liveIdx.indisunique ? "UNIQUE INDEX" : "INDEX"} (${liveIdx.col_names.join(", ")})`,
        });
      }
    }
  }

  return {
    modelId: model.id,
    apiName: model.apiName,
    physicalSchema: model.physicalSchema,
    physicalTable: model.physicalTable,
    clean: discrepancies.length === 0,
    discrepancies,
  };
}

export async function verifyAll(db: DbClient): Promise<ModelVerificationReport[]> {
  const models = await listAllModels(db);
  const reports: ModelVerificationReport[] = [];
  for (const model of models) {
    reports.push(await verifyModel(db, model.id));
  }
  return reports;
}
