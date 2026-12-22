import { DataError } from "./errors.js";
import type { ModelRuntime } from "./runtime.js";

export interface ScopedWhere {
  sql: string;
  params: unknown[];
}

/**
 * Single enforcement choke point for company isolation on model table queries.
 * When `runtime.scope === "company"`, binds `company_id = $N` AND-ed outside
 * any existing WHERE condition so user filters can never widen scope.
 */
export function applyCompanyScope(
  runtime: ModelRuntime,
  companyId: string | null,
  existingWhere?: ScopedWhere,
  tableAlias?: string,
): ScopedWhere {
  if (runtime.scope === "shared") {
    return existingWhere ?? { sql: "", params: [] };
  }

  if (!companyId) {
    throw new DataError(
      "NO_COMPANY_ACCESS",
      "An active company membership is required to access company-scoped models",
    );
  }

  const baseParams = existingWhere ? [...existingWhere.params] : [];
  baseParams.push(companyId);
  const colRef = tableAlias ? `"${tableAlias}"."company_id"` : `"company_id"`;
  const companyCondition = `${colRef} = $${baseParams.length}`;

  if (existingWhere && existingWhere.sql.length > 0) {
    return {
      sql: `${companyCondition} AND (${existingWhere.sql})`,
      params: baseParams,
    };
  }

  return {
    sql: companyCondition,
    params: baseParams,
  };
}
