/**
 * Suggests a valid Latin API name (`^[a-z][a-z0-9_]{0,39}$`) from a human label.
 * Returns an empty string when the label has no ASCII alphanumeric characters (e.g. Arabic-only),
 * signaling the UI to prompt the user for a manual Latin API name.
 */
export function slugifyApiName(label: string, prefix: "app" | "model" | "field"): string {
  const cleaned = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (cleaned.length === 0) {
    return "";
  }

  const withPrefix = /^[0-9]/.test(cleaned) ? `${prefix}_${cleaned}` : cleaned;
  return withPrefix.slice(0, 40).replace(/_+$/g, "");
}
