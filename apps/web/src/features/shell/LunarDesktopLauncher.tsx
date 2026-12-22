import type { CatalogApp } from "@erp/shared";
import { Grid3x3, Pin, PinOff } from "lucide-react";
import { type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import { cn } from "@/lib/utils";

export interface LunarDesktopLauncherProps {
  companyCode: string;
  pinnedApps: readonly CatalogApp[];
  recentUnpinnedApps: readonly CatalogApp[];
  onTogglePin: (appApiName: string, nextPinned: boolean) => void;
  onOpenApp: (appApiName: string) => void;
  onOpenLaunchpad: () => void;
}

const SPRING_CLASS =
  "transition-all duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none";

function getAppEntryRoute(companyCode: string, app: CatalogApp): string {
  const firstModel = app.models[0];
  if (!firstModel) {
    return `/c/${companyCode}`;
  }
  return `/c/${companyCode}/apps/${app.apiName}/${firstModel.apiName}`;
}

export function LunarDesktopLauncher({
  companyCode,
  pinnedApps,
  recentUnpinnedApps,
  onTogglePin,
  onOpenApp,
  onOpenLaunchpad,
}: LunarDesktopLauncherProps): ReactElement {
  const { t } = useTranslation();

  return (
    <div className="space-y-8" data-testid="lunar-desktop-launcher">
      {/* Pinned Apps Section */}
      <section aria-label={t("desktop.pinnedApps")} data-testid="pinned-apps-section">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("desktop.pinnedApps")}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onOpenLaunchpad}
            data-testid="desktop-open-launchpad-btn"
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <Grid3x3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("desktop.browseAllApps")}</span>
          </Button>
        </div>

        {pinnedApps.length === 0 ? (
          <div
            data-testid="pinned-apps-empty"
            className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/40 px-6 py-10 text-center"
          >
            <p className="text-sm text-muted-foreground">{t("desktop.noPinnedApps")}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onOpenLaunchpad}
              className="gap-1.5 rounded-full"
            >
              <Grid3x3 className="h-4 w-4" aria-hidden="true" />
              <span>{t("desktop.browseAllApps")}</span>
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {pinnedApps.map((app) => {
              const iconConfig = resolveAppIconConfig(app.apiName, app.iconConfig);
              const to = getAppEntryRoute(companyCode, app);
              return (
                <div
                  key={app.apiName}
                  className={cn(
                    "group relative flex flex-col items-center rounded-2xl border border-border/80 bg-card/85 p-5 shadow-xs backdrop-blur-md",
                    "hover:-translate-y-1.5 hover:border-indigo-400/50 hover:shadow-[0_12px_30px_-10px_rgba(99,102,241,0.32)]",
                    "focus-within:-translate-y-1 focus-within:border-indigo-400/60 focus-within:shadow-[0_10px_24px_-10px_rgba(99,102,241,0.28)]",
                    "dark:border-slate-700/70 dark:bg-slate-900/70 dark:hover:border-indigo-400/50 dark:hover:shadow-[0_14px_34px_-12px_rgba(129,140,248,0.38)]",
                    SPRING_CLASS,
                  )}
                >
                  <button
                    type="button"
                    aria-label={t("desktop.unpinApp", { app: app.label })}
                    title={t("desktop.unpinApp", { app: app.label })}
                    data-testid={`unpin-app-${app.apiName}`}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onTogglePin(app.apiName, false);
                    }}
                    className={cn(
                      "absolute end-2.5 top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-border/70 bg-background/85 text-muted-foreground opacity-0 backdrop-blur-sm",
                      "hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive",
                      "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      "group-hover:opacity-100 group-focus-within:opacity-100",
                      SPRING_CLASS,
                    )}
                  >
                    <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <Link
                    to={to}
                    data-testid={`launcher-app-${app.apiName}`}
                    onClick={() => onOpenApp(app.apiName)}
                    className="flex w-full flex-col items-center gap-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-xl"
                  >
                    <div
                      className={cn(
                        "rounded-2xl p-0.5 ring-1 ring-white/40 dark:ring-white/15 group-hover:scale-105",
                        SPRING_CLASS,
                      )}
                    >
                      <AppIconBadge iconConfig={iconConfig} size="xl" />
                    </div>
                    <div className="min-w-0 max-w-full space-y-0.5">
                      <p className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
                        {app.label}
                      </p>
                      <p className="text-[11px] text-muted-foreground tabular-nums">
                        {t("desktop.modelCount", { count: app.models.length })}
                      </p>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Used Unpinned Apps (max 4) */}
      {recentUnpinnedApps.length > 0 && (
        <section
          aria-label={t("desktop.recentApps")}
          data-testid="recent-apps-section"
          className="space-y-3"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t("desktop.recentApps")}
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recentUnpinnedApps.map((app) => {
              const iconConfig = resolveAppIconConfig(app.apiName, app.iconConfig);
              const to = getAppEntryRoute(companyCode, app);
              return (
                <div
                  key={app.apiName}
                  className={cn(
                    "group flex items-center justify-between gap-2.5 rounded-xl border border-border/70 bg-card/65 p-3 shadow-xs backdrop-blur-md",
                    "hover:-translate-y-0.5 hover:border-indigo-400/40 hover:bg-card/90 hover:shadow-[0_8px_20px_-10px_rgba(99,102,241,0.25)]",
                    SPRING_CLASS,
                  )}
                >
                  <Link
                    to={to}
                    data-testid={`launcher-app-${app.apiName}`}
                    onClick={() => onOpenApp(app.apiName)}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <AppIconBadge iconConfig={iconConfig} size="md" className="shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground group-hover:text-primary">
                        {app.label}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground tabular-nums">
                        {t("desktop.modelCount", { count: app.models.length })}
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    aria-label={t("desktop.pinApp", { app: app.label })}
                    title={t("desktop.pinApp", { app: app.label })}
                    data-testid={`pin-recent-app-${app.apiName}`}
                    onClick={() => onTogglePin(app.apiName, true)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-transparent text-muted-foreground hover:border-indigo-400/40 hover:bg-indigo-500/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
