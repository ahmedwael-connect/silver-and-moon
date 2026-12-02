import type { GlobalSearchHit } from "@erp/shared";

export interface SearchHitGroup {
  key: string;
  appApiName: string;
  appLabel: string;
  modelApiName: string;
  modelLabel: string;
  hits: GlobalSearchHit[];
}

export function isGlobalSearchShortcut(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "k"
  );
}

export function groupSearchHits(hits: readonly GlobalSearchHit[]): SearchHitGroup[] {
  const groups = new Map<string, SearchHitGroup>();
  for (const hit of hits) {
    const key = `${hit.appApiName}.${hit.modelApiName}`;
    const existing = groups.get(key);
    if (existing) {
      existing.hits.push(hit);
    } else {
      groups.set(key, {
        key,
        appApiName: hit.appApiName,
        appLabel: hit.appLabel,
        modelApiName: hit.modelApiName,
        modelLabel: hit.modelLabel,
        hits: [hit],
      });
    }
  }
  return Array.from(groups.values());
}

export function truncateSnippet(text: string, maxLen = 80): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLen) {
    return normalized;
  }
  return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}
