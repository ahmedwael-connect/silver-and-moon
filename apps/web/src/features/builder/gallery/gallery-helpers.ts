import type { GalleryAppCardDto, GalleryAppStatus } from "@erp/shared";

export type GalleryStatusFilter = "all" | GalleryAppStatus;

export function filterGalleryApps(
  apps: readonly GalleryAppCardDto[],
  query: string,
  statusFilter: GalleryStatusFilter,
): GalleryAppCardDto[] {
  const normalizedQuery = query.trim().toLowerCase();
  return apps.filter((app) => {
    if (statusFilter !== "all" && app.status !== statusFilter) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    const haystack = [
      app.apiName,
      app.label,
      app.description ?? "",
      app.category ?? "",
      app.author ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });
}

export function isPurgeConfirmValid(appApiName: string, typedValue: string): boolean {
  return typedValue.trim() === appApiName;
}

export function canUninstallApp(app: GalleryAppCardDto): boolean {
  return app.dependents.length === 0;
}
