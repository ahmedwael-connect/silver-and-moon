import {
  type CatalogField,
  type DynamicFieldOverride,
  type FilterNode,
  FilterNodeSchema,
} from "@erp/shared";

/**
 * Purely merges incoming dynamic field overrides (e.g. from `on_load` or `field_change`)
 * onto the current field override map without mutating inputs.
 */
export function mergeDynamicFieldOverrides(
  base: Readonly<Record<string, DynamicFieldOverride>>,
  incoming: Readonly<Record<string, DynamicFieldOverride>> | undefined,
): Record<string, DynamicFieldOverride> {
  if (!incoming || Object.keys(incoming).length === 0) {
    return { ...base };
  }
  const next: Record<string, DynamicFieldOverride> = { ...base };
  for (const [fieldKey, patch] of Object.entries(incoming)) {
    const prev = next[fieldKey];
    next[fieldKey] = prev ? { ...prev, ...patch } : { ...patch };
  }
  return next;
}

/**
 * Applies a dynamic field override onto a catalog field definition for rendering.
 */
export function applyDynamicOverrideToField(
  field: CatalogField,
  override: DynamicFieldOverride | undefined,
): CatalogField {
  if (!override) {
    return field;
  }
  const nextConfig: Record<string, unknown> = { ...field.config };
  if (override.options !== undefined) {
    nextConfig.options = override.options;
  }
  if (override.domain !== undefined) {
    nextConfig.dynamicDomain = override.domain;
  }
  return {
    ...field,
    label: override.label ?? field.label,
    required: override.required ?? field.required,
    config: nextConfig,
  };
}

/**
 * Reads a dynamic `FilterNode` domain attached to a field config via `applyDynamicOverrideToField`.
 */
export function getDynamicDomainFromField(field: CatalogField): FilterNode | null {
  const raw = field.config.dynamicDomain;
  if (raw === undefined || raw === null) {
    return null;
  }
  const parsed = FilterNodeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Reads a static `FilterNode` domain configured on a relation field.
 */
export function getStaticDomainFromField(field: CatalogField): FilterNode | null {
  const raw = field.config.domain;
  if (raw === undefined || raw === null) {
    return null;
  }
  const parsed = FilterNodeSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
