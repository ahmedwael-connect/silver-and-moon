import type { CatalogApp } from "@erp/shared";
import { Pin, PinOff, Search, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import { resolveAppIconConfig } from "@/features/shell/circular-launcher-helpers";
import { cn } from "@/lib/utils";

export interface AppLaunchpadOverlayProps {
  open: boolean;
  companyCode: string;
  apps: readonly CatalogApp[];
  pinnedApiNames: ReadonlySet<string>;
  onClose: () => void;
  onTogglePin: (appApiName: string, nextPinned: boolean) => void;
  onOpenApp: (appApiName: string) => void;
}

export function AppLaunchpadOverlay({
  open,
  companyCode,
  apps,
  pinnedApiNames,
  onClose,
  onTogglePin,
  onOpenApp,
}: AppLaunchpadOverlayProps): ReactElement | null {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setSearch("");
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [open, onClose]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (app) => app.label.toLowerCase().includes(q) || app.apiName.toLowerCase().includes(q),
    );
  }, [apps, search]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("launchpad.title")}
      data-testid="app-launchpad-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className={cn(
        "fixed inset-0 z-50 flex flex-col items-center justify-start overflow-y-auto px-4 py-8 sm:px-8 sm:py-12",
        "bg-slate-950/55 backdrop-blur-2xl",
        "animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none",
      )}
    >
      <div className="w-full max-w-5xl space-y-8">
        {/* Header & Search */}
        <div className="flex flex-col items-center gap-4">
          <div className="flex w-full items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/brand/silver-moon-mark.png"
                alt=""
                aria-hidden="true"
                className="h-8 w-8 object-contain"
              />
              <div>
                <h2 className="text-lg font-semibold text-white">{t("launchpad.title")}</h2>
                <p className="text-xs text-slate-300">{t("launchpad.subtitle")}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label={t("launchpad.close")}
              data-testid="launchpad-close-btn"
              className="h-9 w-9 rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="relative w-full max-w-md">
            <Search
              className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-300"
              aria-hidden="true"
            />
            <Input
              ref={inputRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("launchpad.searchPlaceholder")}
              aria-label={t("launchpad.searchPlaceholder")}
              data-testid="launchpad-search-input"
              className="h-11 rounded-full border-white/20 bg-white/10 ps-10 pe-10 text-white placeholder:text-slate-300 focus-visible:border-indigo-400 focus-visible:ring-indigo-400"
            />
            {search.length > 0 && (
              <button
                type="button"
                aria-label={t("list.clearSearch")}
                onClick={() => setSearch("")}
                className="absolute end-3 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* All Apps Grid */}
        {filteredApps.length === 0 ? (
          <p data-testid="launchpad-empty" className="py-12 text-center text-sm text-slate-200">
            {t("launchpad.noResults")}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {filteredApps.map((app) => {
              const firstModel = app.models[0];
              const isPinned = pinnedApiNames.has(app.apiName);
              const iconConfig = resolveAppIconConfig(app.apiName, app.iconConfig);
              const to = firstModel
                ? `/c/${companyCode}/apps/${app.apiName}/${firstModel.apiName}`
                : `/c/${companyCode}`;

              return (
                <div
                  key={app.apiName}
                  data-testid={`launchpad-app-card-${app.apiName}`}
                  className={cn(
                    "group relative flex flex-col items-center gap-3 rounded-2xl border p-4 text-center",
                    "transition-all duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:transition-none",
                    "hover:-translate-y-1 hover:border-indigo-400/60 hover:bg-white/15",
                    isPinned
                      ? "border-indigo-400/45 bg-indigo-500/15"
                      : "border-white/15 bg-white/10",
                  )}
                >
                  <button
                    type="button"
                    aria-label={
                      isPinned
                        ? t("desktop.unpinApp", { app: app.label })
                        : t("desktop.pinApp", { app: app.label })
                    }
                    aria-pressed={isPinned}
                    data-testid={`launchpad-pin-toggle-${app.apiName}`}
                    onClick={() => onTogglePin(app.apiName, !isPinned)}
                    className={cn(
                      "absolute end-2 top-2 flex h-7 w-7 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400",
                      isPinned
                        ? "border-indigo-300/60 bg-indigo-500 text-white hover:bg-indigo-600"
                        : "border-white/20 bg-white/10 text-slate-200 hover:bg-white/25 hover:text-white",
                    )}
                  >
                    {isPinned ? (
                      <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>

                  <Link
                    to={to}
                    onClick={() => {
                      onOpenApp(app.apiName);
                      onClose();
                    }}
                    className="flex w-full flex-col items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                  >
                    <AppIconBadge
                      iconConfig={iconConfig}
                      size="xl"
                      className="rounded-2xl ring-1 ring-white/25"
                    />
                    <span className="max-w-full truncate text-sm font-medium text-white">
                      {app.label}
                    </span>
                    <Badge
                      variant="outline"
                      className="border-white/20 bg-white/10 text-[10px] font-medium text-slate-200 tabular-nums"
                    >
                      {t("desktop.modelCount", { count: app.models.length })}
                    </Badge>
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
