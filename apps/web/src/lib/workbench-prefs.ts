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
const DENSITY_KEY = "erp:listDensity";
const CHATTER_OPEN_KEY = "erp:chatterOpen";

function recentRecordsKey(companyCode: string): string {
  return `erp:recentRecords:${companyCode}`;
}

function pinnedViewsKey(companyCode: string): string {
  return `erp:pinnedViews:${companyCode}`;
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

export function loadRecentRecords(companyCode: string): RecentRecordEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const parsed = safeReadJson<unknown>(recentRecordsKey(companyCode), []);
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
): RecentRecordEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const existing = loadRecentRecords(companyCode);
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
  safeWriteJson(recentRecordsKey(companyCode), next);
  return next;
}

export function loadPinnedViews(companyCode: string): PinnedViewEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const parsed = safeReadJson<unknown>(pinnedViewsKey(companyCode), []);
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

export function togglePinnedView(companyCode: string, entry: PinnedViewEntry): PinnedViewEntry[] {
  if (!companyCode || typeof window === "undefined") return [];
  const existing = loadPinnedViews(companyCode);
  const exists = existing.some((item) => item.id === entry.id);
  const next = exists
    ? existing.filter((item) => item.id !== entry.id)
    : [entry, ...existing].slice(0, MAX_PINNED_VIEWS);
  safeWriteJson(pinnedViewsKey(companyCode), next);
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
