import type { AppIconConfig, CatalogApp } from "@erp/shared";
import { Search, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/features/auth/AuthContext";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { AppIconBadge } from "@/features/shell/AppIconBadge";
import {
  computeCircularRingPositions,
  computeProximityScale,
  getAppLandingPath,
  resolveAppIconConfig,
} from "@/features/shell/circular-launcher-helpers";
import { cn } from "@/lib/utils";

interface LauncherTile {
  id: string;
  label: string;
  to: string;
  iconConfig: AppIconConfig;
  testId: string;
}

const ITEM_SIZE = 88;
const RING_GAP = 32;
const PADDING = 32;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent): void => {
      setReduced(event.matches);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

export function CircularAppLauncher(): ReactElement {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);
  const reducedMotion = usePrefersReducedMotion();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");

  const isAdmin = user?.roles.includes("admin") ?? false;

  const tiles = useMemo<LauncherTile[]>(() => {
    const items: LauncherTile[] = [];
    const apps: CatalogApp[] = catalogQuery.data?.apps ?? [];

    for (const app of apps) {
      const firstModel = app.models[0];
      if (!firstModel && !app.defaultDashboardId) continue;
      items.push({
        id: `app-${app.apiName}`,
        label: app.label,
        to: getAppLandingPath(company.code, app),
        iconConfig: resolveAppIconConfig(app.apiName, app.iconConfig),
        testId: `launcher-tile-app-${app.apiName}`,
      });
    }

    items.push({
      id: "dashboards",
      label: t("dashboards.navLabel"),
      to: `/c/${company.code}/dashboards`,
      iconConfig: {
        kind: "preset",
        icon: "BarChart3",
        color: "#ffffff",
        bgColor: "#0284c7",
      },
      testId: "launcher-tile-dashboards",
    });

    if (isAdmin) {
      items.push({
        id: "builder",
        label: t("shell.builder"),
        to: "/builder",
        iconConfig: {
          kind: "preset",
          icon: "Wrench",
          color: "#ffffff",
          bgColor: "#4f46e5",
        },
        testId: "launcher-tile-builder",
      });
      items.push({
        id: "settings",
        label: t("shell.admin"),
        to: "/settings",
        iconConfig: {
          kind: "preset",
          icon: "Settings",
          color: "#ffffff",
          bgColor: "#334155",
        },
        testId: "launcher-tile-settings",
      });
    }

    return items;
  }, [catalogQuery.data?.apps, company.code, isAdmin, t]);

  const filteredTiles = useMemo<LauncherTile[]>(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return tiles;
    return tiles.filter((tile) => tile.label.toLowerCase().includes(q));
  }, [tiles, filterQuery]);

  const layout = useMemo(
    () =>
      computeCircularRingPositions(filteredTiles.length, {
        itemSize: ITEM_SIZE,
        ringGap: RING_GAP,
        padding: PADDING,
      }),
    [filteredTiles.length],
  );

  if (catalogQuery.isPending) {
    return <PageLoading />;
  }

  if (catalogQuery.isError) {
    return <ErrorState error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />;
  }

  const diameter = Math.max(240, Math.round(layout.containerRadius * 2));

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative w-full max-w-sm">
        <Search
          className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={filterQuery}
          onChange={(e) => setFilterQuery(e.target.value)}
          placeholder={t("launcher.filterPlaceholder")}
          aria-label={t("launcher.filterPlaceholder")}
          data-testid="launcher-filter-input"
          className="h-9 rounded-full bg-card ps-9 pe-8 shadow-xs"
        />
        {filterQuery.length > 0 && (
          <button
            type="button"
            aria-label={t("list.clearSearch")}
            onClick={() => setFilterQuery("")}
            className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        role="region"
        tabIndex={0}
        aria-label={t("launcher.regionLabel")}
        className="flex w-full items-center justify-center overflow-x-auto py-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {filteredTiles.length === 0 ? (
          <p className="py-10 text-sm text-muted-foreground" data-testid="launcher-filter-empty">
            {t("launcher.noMatchingApps")}
          </p>
        ) : (
          <div
            ref={containerRef}
            data-testid="circular-app-launcher"
            className="relative mx-auto shrink-0 select-none"
            style={{ width: `${diameter}px`, height: `${diameter}px` }}
            onPointerMove={(e) => {
              if (reducedMotion || !containerRef.current) return;
              const rect = containerRef.current.getBoundingClientRect();
              setPointer({
                x: e.clientX - (rect.left + rect.width / 2),
                y: e.clientY - (rect.top + rect.height / 2),
              });
            }}
            onPointerLeave={() => {
              setPointer(null);
            }}
          >
            {filteredTiles.map((tile, index) => {
              const pos = layout.positions[index] ?? { x: 0, y: 0, ring: 0 };
              const isActive = activeId === tile.id;
              const distance = pointer
                ? Math.hypot(pointer.x - pos.x, pointer.y - pos.y)
                : Number.POSITIVE_INFINITY;
              const scale = computeProximityScale(distance, {
                isActive,
                reducedMotion,
              });

              return (
                <Link
                  key={tile.id}
                  to={tile.to}
                  aria-label={tile.label}
                  data-testid={tile.testId}
                  onMouseEnter={() => setActiveId(tile.id)}
                  onMouseLeave={() => setActiveId((prev) => (prev === tile.id ? null : prev))}
                  onFocus={() => setActiveId(tile.id)}
                  onBlur={() => setActiveId((prev) => (prev === tile.id ? null : prev))}
                  className={cn(
                    "group absolute inset-0 m-auto flex flex-col items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                    isActive ? "z-20" : "z-10",
                  )}
                  style={{
                    width: `${ITEM_SIZE}px`,
                    height: `${ITEM_SIZE}px`,
                    transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
                    transition: reducedMotion ? "none" : "transform 140ms ease-out",
                  }}
                >
                  <AppIconBadge
                    iconConfig={tile.iconConfig}
                    size="xl"
                    className="ring-2 ring-background transition-shadow group-hover:shadow-lg group-focus-visible:shadow-lg"
                  />
                  <span
                    data-testid={`launcher-label-${tile.id}`}
                    data-revealed="true"
                    className={cn(
                      "pointer-events-none absolute top-full mt-1.5 whitespace-nowrap rounded-full border border-border bg-card/95 px-2.5 py-0.5 text-xs font-medium text-foreground shadow-xs backdrop-blur-sm transition-colors",
                      isActive && "border-primary/40 bg-accent text-accent-foreground shadow-sm",
                    )}
                  >
                    {tile.label}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {catalogQuery.data && catalogQuery.data.apps.length === 0 && (
        <p className="text-sm text-muted-foreground" data-testid="launcher-no-apps">
          {t("shell.noApps")}
        </p>
      )}
    </div>
  );
}
