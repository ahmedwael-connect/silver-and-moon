import type { CatalogApp } from "@erp/shared";
import { Blocks, Grid3x3, LayoutDashboard, Settings } from "lucide-react";
import { type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import {
  getAppLandingPath,
  resolveAppIconConfig,
} from "@/features/shell/circular-launcher-helpers";
import { cn } from "@/lib/utils";

export interface LunarBottomDockProps {
  companyCode: string;
  pinnedApps: readonly CatalogApp[];
  isAdmin: boolean;
  launchpadOpen: boolean;
  onOpenLaunchpad: () => void;
  onOpenApp: (appApiName: string) => void;
}

const DOCK_ITEM_CLASS = cn(
  "group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl",
  "transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
  "hover:-translate-y-2.5 hover:scale-125 focus-visible:-translate-y-2 focus-visible:scale-110",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
);

const TOOLTIP_CLASS = cn(
  "pointer-events-none absolute -top-9 start-1/2 -translate-x-1/2 whitespace-nowrap rounded-full",
  "border border-border/80 bg-popover/95 px-2.5 py-0.5 text-[11px] font-medium text-popover-foreground shadow-md backdrop-blur-md",
  "opacity-0 scale-95 transition-all duration-150 motion-reduce:transition-none",
  "group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100",
  "rtl:translate-x-1/2",
);

export function LunarBottomDock({
  companyCode,
  pinnedApps,
  isAdmin,
  launchpadOpen,
  onOpenLaunchpad,
  onOpenApp,
}: LunarBottomDockProps): ReactElement {
  const { t } = useTranslation();
  const quickApps = pinnedApps.slice(0, 4);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-3">
      <nav
        aria-label={t("dock.label")}
        data-testid="lunar-bottom-dock"
        className={cn(
          "pointer-events-auto flex items-center gap-2 rounded-3xl px-3 py-2",
          "border border-slate-300/70 bg-white/75 backdrop-blur-xl",
          "shadow-[0_14px_40px_-10px_rgba(15,23,42,0.22),0_0_24px_-6px_rgba(99,102,241,0.28)]",
          "dark:border-slate-500/40 dark:bg-slate-900/72",
          "dark:shadow-[0_16px_44px_-10px_rgba(0,0,0,0.6),0_0_28px_-6px_rgba(129,140,248,0.34)]",
        )}
      >
        {/* App Drawer (Launchpad) */}
        <button
          type="button"
          onClick={onOpenLaunchpad}
          aria-label={t("dock.appDrawer")}
          aria-expanded={launchpadOpen}
          data-testid="dock-app-drawer-btn"
          className={cn(
            DOCK_ITEM_CLASS,
            "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md ring-1 ring-white/30",
          )}
        >
          <span className={TOOLTIP_CLASS}>{t("dock.appDrawer")}</span>
          <Grid3x3 className="h-5 w-5" aria-hidden="true" />
          <span
            aria-hidden="true"
            className={cn(
              "absolute -bottom-1 h-1 w-1 rounded-full bg-indigo-500 transition-opacity dark:bg-indigo-300",
              launchpadOpen ? "opacity-100" : "opacity-0",
            )}
          />
        </button>

        {/* Quick-access Pinned Apps */}
        {quickApps.length > 0 && (
          <>
            <span
              aria-hidden="true"
              className="mx-0.5 h-8 w-px shrink-0 bg-border/80 dark:bg-slate-700"
            />
            {quickApps.map((app) => {
              const firstModel = app.models[0];
              if (!firstModel && !app.defaultDashboardId) return null;
              const iconConfig = resolveAppIconConfig(app.apiName, app.iconConfig);
              return (
                <Link
                  key={app.apiName}
                  to={getAppLandingPath(companyCode, app)}
                  aria-label={app.label}
                  data-testid={`dock-app-${app.apiName}`}
                  onClick={() => onOpenApp(app.apiName)}
                  className={DOCK_ITEM_CLASS}
                >
                  <span className={TOOLTIP_CLASS}>{app.label}</span>
                  <AppIconBadge
                    iconConfig={iconConfig}
                    size="lg"
                    className="rounded-xl shadow-sm ring-1 ring-white/30"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-1 h-1 w-1 rounded-full bg-indigo-400/80 opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </Link>
              );
            })}
          </>
        )}

        <span
          aria-hidden="true"
          className="mx-0.5 h-8 w-px shrink-0 bg-border/80 dark:bg-slate-700"
        />

        {/* Dashboards */}
        <Link
          to={`/c/${companyCode}/dashboards`}
          aria-label={t("dashboards.navLabel")}
          data-testid="dock-dashboards-btn"
          className={cn(
            DOCK_ITEM_CLASS,
            "bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm ring-1 ring-white/25",
          )}
        >
          <span className={TOOLTIP_CLASS}>{t("dashboards.navLabel")}</span>
          <LayoutDashboard className="h-5 w-5" aria-hidden="true" />
        </Link>

        {/* Admin-only Builder & Settings */}
        {isAdmin && (
          <>
            <Link
              to="/builder"
              aria-label={t("shell.builder")}
              data-testid="dock-builder-btn"
              className={cn(
                DOCK_ITEM_CLASS,
                "bg-gradient-to-br from-slate-700 to-slate-900 text-white shadow-sm ring-1 ring-white/20 dark:from-slate-600 dark:to-slate-800",
              )}
            >
              <span className={TOOLTIP_CLASS}>{t("shell.builder")}</span>
              <Blocks className="h-5 w-5" aria-hidden="true" />
            </Link>
            <Link
              to="/settings"
              aria-label={t("shell.admin")}
              data-testid="dock-settings-btn"
              className={cn(
                DOCK_ITEM_CLASS,
                "bg-gradient-to-br from-zinc-600 to-zinc-800 text-white shadow-sm ring-1 ring-white/20 dark:from-zinc-500 dark:to-zinc-700",
              )}
            >
              <span className={TOOLTIP_CLASS}>{t("shell.admin")}</span>
              <Settings className="h-5 w-5" aria-hidden="true" />
            </Link>
          </>
        )}
      </nav>
    </div>
  );
}
