import { randomBytes } from "node:crypto";

/**
 * Generates a permanent 16-character lowercase hex ID for metadata objects.
 */
export function generateId(): string {
  return randomBytes(8).toString("hex");
}

export function physicalSchemaName(appId: string): string {
  return `a_${appId}`;
}

export function physicalTableName(modelId: string): string {
  return `m_${modelId}`;
}

export function physicalColumnName(fieldId: string): string {
  return `f_${fieldId}`;
}

export function fkConstraintName(fieldId: string): string {
  return `fk_${fieldId}`;
}

export function uqConstraintName(fieldId: string): string {
  return `uq_${fieldId}`;
}

export function ixIndexName(fieldId: string): string {
  return `ix_${fieldId}`;
}

export function fkCompanyConstraintName(modelId: string): string {
  return `fkc_${modelId}`;
}

export function ixCompanyIndexName(modelId: string): string {
  return `ixc_${modelId}`;
}

export function uqCidConstraintName(modelId: string): string {
  return `uq_cid_${modelId}`;
}

export function physicalJunctionTableName(fieldId: string): string {
  return `j_${fieldId}`;
}

export function fkJunctionSourceName(fieldId: string): string {
  return `fk_js_${fieldId}`;
}

export function fkJunctionTargetName(fieldId: string): string {
  return `fk_jt_${fieldId}`;
}

export function ixJunctionTargetName(fieldId: string): string {
  return `ix_jt_${fieldId}`;
}

export const SM_APP_USER_ROLE = "sm_app_user";
export const SM_COMPANY_ISOLATION_POLICY = "sm_company_isolation";
