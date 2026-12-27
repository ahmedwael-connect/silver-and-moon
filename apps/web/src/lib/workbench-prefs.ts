export type ListDensity = "comfortable" | "compact";

export interface RecentRecordEntry {
  recordId: string;
  appApiName: string;
  appLabel: string;
  modelApiName: string;
  modelLabel: string;
  displayName: string;
  viewedAt: string;
}

export interface PinnedViewEntry {
  id: string;
  appApiName: string;
  modelApiName: string;
  modelLabel: string;
  name: string;
  search: string;
}

const MAX_RECENT_RECORDS = 8;
const MAX_PINNED_VIEWS = 8;
const MAX_RECENT_APPS = 12;
const DEFAULT_PINNED_APP_COUNT = 4;
const DENSITY_KEY = "erp:listDensity";
const CHATTER_OPEN_KEY = "erp:chatterOpen";

function normalizeDbName(dbName?: string): string {
  const trimmed = dbName?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "default";
}

function recentRecordsKey(companyCode: string, dbName?: string): string {
  return `erp:${normalizeDbName(dbName)}:recentRecords:${companyCode}`;
}

function pinnedViewsKey(companyCode: string, dbName?: string): string {
  return `erp:${normalizeDbName(dbName)}:pinnedViews:${companyCode}`;
}

function pinnedAppsKey(companyCode: string, dbName?: string): string {
  return `erp:${normalizeDbName(dbName)}:pinnedApps:${companyCode}`;
}

function recentAppsKey(companyCode: string, dbName?: string): string {
  return `erp:${normalizeDbName(dbName)}:recentApps:${companyCode}`;
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export function loadRecentRecords(companyCode: string, dbName = "default"): RecentRecordEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const parsed = safeReadJson<unknown>(recentRecordsKey(companyCode, dbName), []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item): item is RecentRecordEntry =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as RecentRecordEntry).recordId === "string" &&
        typeof (item as RecentRecordEntry).appApiName === "string" &&
        typeof (item as RecentRecordEntry).modelApiName === "string" &&
        typeof (item as RecentRecordEntry).displayName === "string",
    )
    .slice(0, MAX_RECENT_RECORDS);
}

export function pushRecentRecord(
  companyCode: string,
  entry: Omit<RecentRecordEntry, "viewedAt">,
  dbName = "default",
): RecentRecordEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const existing = loadRecentRecords(companyCode, dbName);
  const filtered = existing.filter(
    (item) =>
      !(
        item.appApiName === entry.appApiName &&
        item.modelApiName === entry.modelApiName &&
        item.recordId === entry.recordId
      ),
  );
  const next: RecentRecordEntry[] = [
    { ...entry, viewedAt: new Date().toISOString() },
    ...filtered,
  ].slice(0, MAX_RECENT_RECORDS);
  safeWriteJson(recentRecordsKey(companyCode, dbName), next);
  return next;
}

export function loadPinnedViews(companyCode: string, dbName = "default"): PinnedViewEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const parsed = safeReadJson<unknown>(pinnedViewsKey(companyCode, dbName), []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (item): item is PinnedViewEntry =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as PinnedViewEntry).id === "string" &&
        typeof (item as PinnedViewEntry).appApiName === "string" &&
        typeof (item as PinnedViewEntry).modelApiName === "string" &&
        typeof (item as PinnedViewEntry).name === "string",
    )
    .slice(0, MAX_PINNED_VIEWS);
}

export function togglePinnedView(
  companyCode: string,
  entry: PinnedViewEntry,
  dbName = "default",
): PinnedViewEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const existing = loadPinnedViews(companyCode, dbName);
  const exists = existing.some((item) => item.id === entry.id);
  const next = exists
    ? existing.filter((item) => item.id !== entry.id)
    : [entry, ...existing].slice(0, MAX_PINNED_VIEWS);
  safeWriteJson(pinnedViewsKey(companyCode, dbName), next);
  return next;
}

export function loadListDensity(): ListDensity {
  if (typeof window === "undefined") return "comfortable";
  try {
    const raw = window.localStorage.getItem(DENSITY_KEY);
    return raw === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

export function saveListDensity(density: ListDensity): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DENSITY_KEY, density);
  } catch {
    // Ignore storage errors
  }
}

export function loadChatterOpen(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CHATTER_OPEN_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveChatterOpen(open: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CHATTER_OPEN_KEY, open ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
}

export function getTodayUtcDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getMonthStartUtcDateString(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}-01`;
}

export interface PinnableAppRef {
  apiName: string;
  iconConfig?: { pinned?: boolean } | null;
}

export function loadPinnedAppOverrides(
  companyCode: string,
  dbName = "default",
): Record<string, boolean> {
  if (!companyCode || typeof window === "undefined") return {};
  const parsed = safeReadJson<unknown>(pinnedAppsKey(companyCode, dbName), {});
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {};
  }
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (typeof v === "boolean") {
      result[k] = v;
    }
  }
  return result;
}

export function togglePinnedApp(
  companyCode: string,
  appApiName: string,
  nextPinned: boolean,
  dbName = "default",
): Record<string, boolean> {
  if (!companyCode || !appApiName || typeof window === "undefined") return {};
  const existing = loadPinnedAppOverrides(companyCode, dbName);
  const next: Record<string, boolean> = { ...existing, [appApiName]: nextPinned };
  safeWriteJson(pinnedAppsKey(companyCode, dbName), next);
  return next;
}

/**
 * Resolves which apps should be pinned on the Lunar Desktop:
 * 1. Compute baseline pinned set independently of user overrides:
 *    if any app has explicit admin `iconConfig.pinned === true`, use those;
 *    otherwise default cleanly to the first 4 apps.
 * 2. Apply user `overrides[app.apiName]` per app on top of that baseline.
 */
export function resolvePinnedApps<T extends PinnableAppRef>(
  apps: readonly T[],
  overrides: Readonly<Record<string, boolean>>,
): T[] {
  const hasAnyAdminPin = apps.some((a) => a.iconConfig?.pinned === true);
  const baselineSet = new Set<string>(
    hasAnyAdminPin
      ? apps.filter((a) => a.iconConfig?.pinned === true).map((a) => a.apiName)
      : apps.slice(0, DEFAULT_PINNED_APP_COUNT).map((a) => a.apiName),
  );

  return apps.filter((app) => {
    const userOverride = overrides[app.apiName];
    if (typeof userOverride === "boolean") {
      return userOverride;
    }
    return baselineSet.has(app.apiName);
  });
}

export function loadRecentApps(companyCode: string, dbName = "default"): string[] {
  if (!companyCode || typeof window === "undefined") return [];
  const parsed = safeReadJson<unknown>(recentAppsKey(companyCode, dbName), []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export function pushRecentApp(
  companyCode: string,
  appApiName: string,
  dbName = "default",
): string[] {
  if (!companyCode || !appApiName || typeof window === "undefined") return [];
  const existing = loadRecentApps(companyCode, dbName);
  const next = [appApiName, ...existing.filter((name) => name !== appApiName)].slice(
    0,
    MAX_RECENT_APPS,
  );
  safeWriteJson(recentAppsKey(companyCode, dbName), next);
  return next;
}

export function getRecentUnpinnedApps<T extends { apiName: string }>(
  apps: readonly T[],
  pinnedApiNames: ReadonlySet<string>,
  recentHistory: readonly string[],
  max = 4,
): T[] {
  const byName = new Map(apps.map((app) => [app.apiName, app]));
  const result: T[] = [];
  const seen = new Set<string>();

  for (const apiName of recentHistory) {
    if (result.length >= max) break;
    if (pinnedApiNames.has(apiName) || seen.has(apiName)) continue;
    const found = byName.get(apiName);
    if (found) {
      seen.add(apiName);
      result.push(found);
    }
  }
  return result;
}
