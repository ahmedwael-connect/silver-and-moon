import type { CatalogField, DynamicFieldOverride } from "@erp/shared";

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
  const nextConfig =
    override.options !== undefined ? { ...field.config, options: override.options } : field.config;
  return {
    ...field,
    label: override.label ?? field.label,
    required: override.required ?? field.required,
    config: nextConfig,
  };
}
