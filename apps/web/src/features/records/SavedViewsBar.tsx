import type { SavedViewDto } from "@erp/shared";
import { BookmarkPlus, Star, Trash2 } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface SavedViewsBarProps {
  views: readonly SavedViewDto[];
  activeViewId: string | null;
  userId: string;
  isAdmin: boolean;
  onSelectView: (view: SavedViewDto | null) => void;
  onOpenSaveDialog: () => void;
  onSetDefault: (view: SavedViewDto) => void;
  onDeleteView: (view: SavedViewDto) => void;
}

export function SavedViewsBar({
  views,
  activeViewId,
  userId,
  isAdmin,
  onSelectView,
  onOpenSaveDialog,
  onSetDefault,
  onDeleteView,
}: SavedViewsBarProps): ReactElement {
  const { t } = useTranslation();

  const canManage = (view: SavedViewDto): boolean => {
    if (view.scope === "personal") {
      return view.ownerUserId === userId || isAdmin;
    }
    return isAdmin;
  };

  const getScopeLabel = (scope: SavedViewDto["scope"]): string => {
    switch (scope) {
      case "personal":
        return t("savedViews.scopePersonal");
      case "role":
        return t("savedViews.scopeRole");
      case "company":
        return t("savedViews.scopeCompany");
    }
  };

  return (
    <div
      role="region"
      aria-label={t("savedViews.barLabel")}
      data-testid="saved-views-bar"
      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card px-3 py-2"
    >
      <button
        type="button"
        aria-pressed={activeViewId === null}
        data-testid="saved-view-all-btn"
        onClick={() => onSelectView(null)}
        className={cn(
          "inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring",
          activeViewId === null
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border bg-background text-foreground hover:bg-accent",
        )}
      >
        {t("savedViews.allRecords")}
      </button>

      {views.map((view) => {
        const isActive = activeViewId === view.id;
        const manageable = canManage(view);

        return (
          <div
            key={view.id}
            data-testid={`saved-view-item-${view.id}`}
            className={cn(
              "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5",
              isActive ? "border-primary bg-primary/10" : "border-border bg-background",
            )}
          >
            <button
              type="button"
              aria-pressed={isActive}
              data-testid={`saved-view-pill-${view.id}`}
              onClick={() => onSelectView(view)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring",
                isActive ? "text-primary" : "text-foreground hover:text-primary",
              )}
            >
              {view.isDefault && (
                <Star className="h-3 w-3 fill-current text-amber-500" aria-hidden="true" />
              )}
              <span>{view.name}</span>
              <Badge variant="secondary" className="px-1 py-0 text-[10px]">
                {getScopeLabel(view.scope)}
              </Badge>
            </button>

            {manageable && !view.isDefault && (
              <button
                type="button"
                aria-label={t("savedViews.setDefault")}
                title={t("savedViews.setDefault")}
                data-testid={`saved-view-default-${view.id}`}
                onClick={() => onSetDefault(view)}
                className="rounded p-1 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <Star className="h-3 w-3" aria-hidden="true" />
              </button>
            )}

            {manageable && (
              <button
                type="button"
                aria-label={t("savedViews.deleteView", { name: view.name })}
                title={t("savedViews.deleteView", { name: view.name })}
                data-testid={`saved-view-delete-${view.id}`}
                onClick={() => onDeleteView(view)}
                className="rounded p-1 text-muted-foreground hover:text-destructive focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onOpenSaveDialog}
        data-testid="save-view-btn"
        className="ms-auto h-7 gap-1.5 px-2.5 text-xs"
      >
        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t("savedViews.saveView")}</span>
      </Button>
    </div>
  );
}
