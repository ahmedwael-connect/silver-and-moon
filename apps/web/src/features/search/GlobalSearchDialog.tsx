import type { GlobalSearchHit } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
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
import { useCompany } from "@/features/companies/CompanyContext";
import { globalSearch } from "@/lib/api/search";
import { cn } from "@/lib/utils";
import { groupSearchHits, isGlobalSearchShortcut, truncateSnippet } from "./search-helpers";

export function GlobalSearchDialog(): ReactElement {
  const { t } = useTranslation();
  const { company } = useCompany();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [queryText, setQueryText] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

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

  const searchQuery = useQuery({
    queryKey: ["globalSearch", company.id, trimmedQuery],
    queryFn: ({ signal }) => globalSearch(trimmedQuery, company.id, 20, signal),
    enabled: open && trimmedQuery.length > 0,
  });

  const hits = useMemo(() => searchQuery.data?.data ?? [], [searchQuery.data]);
  const groups = useMemo(() => groupSearchHits(hits), [hits]);

  useEffect(() => {
    setActiveIndex(0);
  }, [hits]);

  function handleSelectHit(hit: GlobalSearchHit): void {
    setOpen(false);
    setQueryText("");
    setDebouncedQuery("");
    navigate(`/c/${company.code}/apps/${hit.appApiName}/${hit.modelApiName}/${hit.recordId}`);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (hits.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % hits.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + hits.length) % hits.length);
    } else if (event.key === "Enter") {
      const selected = hits[activeIndex];
      if (selected) {
        event.preventDefault();
        handleSelectHit(selected);
      }
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        data-testid="global-search-trigger"
        className="gap-2 text-muted-foreground"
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
            <DialogTitle className="text-base">{t("search.dialogTitle")}</DialogTitle>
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
              placeholder={t("search.placeholder")}
              aria-label={t("search.placeholder")}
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
            className="max-h-80 overflow-y-auto p-2"
            role="region"
            aria-label={t("search.resultsRegion")}
          >
            {trimmedQuery.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                {t("search.typeToSearch")}
              </p>
            ) : searchQuery.isFetching && hits.length === 0 ? (
              <p
                className="px-3 py-6 text-center text-sm text-muted-foreground"
                data-testid="global-search-loading"
              >
                {t("search.searching")}
              </p>
            ) : searchQuery.isError ? (
              <p className="px-3 py-6 text-center text-sm text-destructive">{t("search.error")}</p>
            ) : hits.length === 0 ? (
              <p
                className="px-3 py-6 text-center text-sm text-muted-foreground"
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
                        const flatIdx = hits.indexOf(hit);
                        const isActive = flatIdx === activeIndex;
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
        </DialogContent>
      </Dialog>
    </>
  );
}
