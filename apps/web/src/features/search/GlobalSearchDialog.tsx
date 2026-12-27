import type { GlobalSearchHit } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import {
  Blocks,
  Clock,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  Search,
  Shield,
  Table2,
  Zap,
} from "lucide-react";
import { type KeyboardEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useOptionalAuth } from "@/features/auth/AuthContext";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { globalSearch } from "@/lib/api/search";
import { cn } from "@/lib/utils";
import { loadRecentRecords } from "@/lib/workbench-prefs";
import { groupSearchHits, isGlobalSearchShortcut, truncateSnippet } from "./search-helpers";

interface PaletteItem {
  id: string;
  to: string;
  testId?: string;
}

export function GlobalSearchDialog(): ReactElement {
  const { t } = useTranslation();
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const { company } = useCompany();
  const navigate = useNavigate();
  const catalogQuery = useCatalog(company.code, company.id);

  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const isAdmin = user?.roles.includes("admin") ?? false;

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent): void {
      if (isGlobalSearchShortcut(event)) {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryText);
    }, 200);
    return () => clearTimeout(timer);
  }, [queryText]);

  const trimmedQuery = debouncedQuery.trim();
  const liveQuery = queryText.trim().toLowerCase();

  const searchQuery = useQuery({
    queryKey: ["globalSearch", company.id, trimmedQuery],
    queryFn: ({ signal }) => globalSearch(trimmedQuery, company.id, 20, signal),
    enabled: open && trimmedQuery.length > 0,
  });

  const hits = useMemo(() => searchQuery.data?.data ?? [], [searchQuery.data]);
  const groups = useMemo(() => groupSearchHits(hits), [hits]);

  const quickActions = useMemo(() => {
    const all = [
      {
        id: "action-home",
        label: t("shell.appLauncher"),
        to: `/c/${company.code}`,
        icon: "home" as const,
      },
      {
        id: "action-dashboards",
        label: t("dashboards.navLabel"),
        to: `/c/${company.code}/dashboards`,
        icon: "dashboards" as const,
      },
      ...(isAdmin
        ? [
            {
              id: "action-builder",
              label: t("shell.builder"),
              to: "/builder",
              icon: "builder" as const,
            },
            {
              id: "action-admin",
              label: t("shell.admin"),
              to: "/settings",
              icon: "admin" as const,
            },
          ]
        : []),
    ];
    if (!liveQuery) return all;
    return all.filter((a) => a.label.toLowerCase().includes(liveQuery));
  }, [company.code, isAdmin, liveQuery, t]);

  const modelItems = useMemo(() => {
    const list: Array<{ id: string; label: string; appLabel: string; to: string }> = [];
    for (const app of catalogQuery.data?.apps ?? []) {
      for (const model of app.models) {
        if (
          !liveQuery ||
          model.label.toLowerCase().includes(liveQuery) ||
          app.label.toLowerCase().includes(liveQuery)
        ) {
          list.push({
            id: `model-${app.apiName}-${model.apiName}`,
            label: model.label,
            appLabel: app.label,
            to: `/c/${company.code}/apps/${app.apiName}/${model.apiName}`,
          });
        }
      }
    }
    return list.slice(0, 8);
  }, [catalogQuery.data?.apps, company.code, liveQuery]);

  const dbName = auth?.user?.database ?? "default";
  const recentItems = useMemo(() => {
    if (!open) return [];
    const recs = loadRecentRecords(company.code, dbName);
    if (!liveQuery) return recs.slice(0, 5);
    return recs
      .filter(
        (r) =>
          r.displayName.toLowerCase().includes(liveQuery) ||
          r.modelLabel.toLowerCase().includes(liveQuery),
      )
      .slice(0, 5);
  }, [company.code, dbName, liveQuery, open]);

  const flatNavItems = useMemo<PaletteItem[]>(() => {
    const out: PaletteItem[] = [];
    for (const a of quickActions) {
      out.push({ id: a.id, to: a.to });
    }
    for (const m of modelItems) {
      out.push({ id: m.id, to: m.to });
    }
    for (const r of recentItems) {
      out.push({
        id: `recent-${r.appApiName}-${r.modelApiName}-${r.recordId}`,
        to: `/c/${company.code}/apps/${r.appApiName}/${r.modelApiName}/${r.recordId}`,
      });
    }
    for (const group of groups) {
      for (const hit of group.hits) {
        out.push({
          id: `hit-${hit.modelApiName}-${hit.recordId}`,
          to: `/c/${company.code}/apps/${hit.appApiName}/${hit.modelApiName}/${hit.recordId}`,
        });
      }
    }
    return out;
  }, [quickActions, modelItems, recentItems, groups, company.code]);

  useEffect(() => {
    setActiveIndex(0);
  }, [flatNavItems.length]);

  function navigateAndClose(to: string): void {
    setOpen(false);
    setQueryText("");
    setDebouncedQuery("");
    navigate(to);
  }

  function handleSelectHit(hit: GlobalSearchHit): void {
    navigateAndClose(
      `/c/${company.code}/apps/${hit.appApiName}/${hit.modelApiName}/${hit.recordId}`,
    );
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (flatNavItems.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatNavItems.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatNavItems.length) % flatNavItems.length);
    } else if (event.key === "Enter") {
      const selected = flatNavItems[activeIndex];
      if (selected) {
        event.preventDefault();
        navigateAndClose(selected.to);
      }
    }
  }

  let runningIndex = -1;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="global-search-trigger"
        className="gap-2 bg-card/80 text-muted-foreground"
      >
        <Search className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">{t("search.triggerLabel")}</span>
        <kbd
          dir="ltr"
          aria-hidden="true"
          className="hidden rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] sm:inline-block"
        >
          {t("search.shortcutHint")}
        </kbd>
      </Button>

      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            setQueryText("");
            setDebouncedQuery("");
          }
        }}
      >
        <DialogContent
          className="max-w-xl gap-0 overflow-hidden p-0"
          data-testid="global-search-dialog"
        >
          <DialogHeader className="border-b border-border px-4 py-3">
            <DialogTitle className="text-base">{t("palette.title")}</DialogTitle>
            <DialogDescription className="sr-only">
              {t("search.dialogDescription")}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-2 border-b border-border px-4 py-2">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={t("palette.placeholder")}
              aria-label={t("palette.placeholder")}
              data-testid="global-search-input"
              autoFocus
              className="border-0 shadow-none focus-visible:ring-0"
            />
            {searchQuery.isFetching && (
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            )}
          </div>

          <div
            className="max-h-96 space-y-3 overflow-y-auto p-2"
            role="region"
            aria-label={t("search.resultsRegion")}
          >
            {/* Quick Actions */}
            {quickActions.length > 0 && (
              <div className="space-y-1" data-testid="palette-section-actions">
                <div className="flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  <span>{t("palette.quickActions")}</span>
                </div>
                <ul className="space-y-0.5">
                  {quickActions.map((action) => {
                    runningIndex += 1;
                    const isActive = runningIndex === activeIndex;
                    return (
                      <li key={action.id}>
                        <button
                          type="button"
                          onClick={() => navigateAndClose(action.to)}
                          data-testid={`palette-${action.id}`}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-start text-sm transition-colors",
                            isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                          )}
                        >
                          {action.icon === "home" ? (
                            <LayoutGrid
                              className="h-4 w-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : action.icon === "dashboards" ? (
                            <LayoutDashboard
                              className="h-4 w-4 text-muted-foreground"
                              aria-hidden="true"
                            />
                          ) : action.icon === "builder" ? (
                            <Blocks className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          ) : (
                            <Shield className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className="font-medium text-foreground">{action.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Apps & Models */}
            {modelItems.length > 0 && (
              <div className="space-y-1" data-testid="palette-section-models">
                <div className="flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Table2 className="h-3 w-3" aria-hidden="true" />
                  <span>{t("palette.appsAndModels")}</span>
                </div>
                <ul className="space-y-0.5">
                  {modelItems.map((item) => {
                    runningIndex += 1;
                    const isActive = runningIndex === activeIndex;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigateAndClose(item.to)}
                          className={cn(
                            "flex w-full items-center justify-between rounded-md px-3 py-1.5 text-start text-sm transition-colors",
                            isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                          )}
                        >
                          <span className="font-medium text-foreground">{item.label}</span>
                          <span className="text-xs text-muted-foreground">{item.appLabel}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Recent Records */}
            {recentItems.length > 0 && (
              <div className="space-y-1" data-testid="palette-section-recent">
                <div className="flex items-center gap-1.5 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{t("palette.recentRecords")}</span>
                </div>
                <ul className="space-y-0.5">
                  {recentItems.map((rec) => {
                    runningIndex += 1;
                    const isActive = runningIndex === activeIndex;
                    return (
                      <li key={`${rec.appApiName}:${rec.modelApiName}:${rec.recordId}`}>
                        <button
                          type="button"
                          onClick={() =>
                            navigateAndClose(
                              `/c/${company.code}/apps/${rec.appApiName}/${rec.modelApiName}/${rec.recordId}`,
                            )
                          }
                          className={cn(
                            "flex w-full items-center justify-between rounded-md px-3 py-1.5 text-start text-sm transition-colors",
                            isActive ? "bg-accent text-accent-foreground" : "hover:bg-accent/60",
                          )}
                        >
                          <span className="truncate font-medium text-foreground">
                            {rec.displayName}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {rec.modelLabel}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Global Record Search */}
            {trimmedQuery.length > 0 && (
              <div className="space-y-1 border-t border-border pt-2">
                {searchQuery.isFetching && hits.length === 0 ? (
                  <p
                    className="px-3 py-4 text-center text-sm text-muted-foreground"
                    data-testid="global-search-loading"
                  >
                    {t("search.searching")}
                  </p>
                ) : searchQuery.isError ? (
                  <p className="px-3 py-4 text-center text-sm text-destructive">
                    {t("search.error")}
                  </p>
                ) : hits.length === 0 ? (
                  <p
                    className="px-3 py-4 text-center text-sm text-muted-foreground"
                    data-testid="global-search-empty"
                  >
                    {t("search.noResults")}
                  </p>
                ) : (
                  <div className="space-y-3" data-testid="global-search-results">
                    {groups.map((group) => (
                      <div key={group.key} className="space-y-1">
                        <div className="px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {t("search.groupHeading", {
                            app: group.appLabel,
                            model: group.modelLabel,
                          })}
                        </div>
                        <ul className="space-y-0.5">
                          {group.hits.map((hit) => {
                            runningIndex += 1;
                            const isActive = runningIndex === activeIndex;
                            return (
                              <li key={`${hit.modelApiName}:${hit.recordId}`}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectHit(hit)}
                                  data-testid={`global-search-hit-${hit.modelApiName}-${hit.recordId}`}
                                  className={cn(
                                    "flex w-full flex-col items-start gap-0.5 rounded-md px-3 py-2 text-start text-sm transition-colors",
                                    isActive
                                      ? "bg-accent text-accent-foreground"
                                      : "hover:bg-accent/60",
                                  )}
                                >
                                  <span className="font-medium text-foreground">
                                    {hit.displayLabel}
                                  </span>
                                  <span className="text-xs text-muted-foreground">
                                    {t("search.matchedSnippet", {
                                      field: hit.matchedField,
                                      value: truncateSnippet(hit.matchedValue),
                                    })}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
