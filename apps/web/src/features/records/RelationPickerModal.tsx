import type { FilterNode, RelationOptionItem } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { fetchRelationOptions } from "@/lib/api/data";
import { queryKeys } from "@/lib/query-keys";

const PAGE_SIZE = 20;

export interface RelationPickerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyCode: string;
  companyId: string | null;
  parentApp: string;
  parentModel: string;
  fieldApiName: string;
  fieldLabel: string;
  parentId?: string | null;
  dynamicDomain?: FilterNode | null;
  alreadySelectedIds: ReadonlySet<string>;
  onConfirm: (selectedItems: RelationOptionItem[]) => void;
}

export function RelationPickerModal({
  open,
  onOpenChange,
  companyCode,
  companyId,
  parentApp,
  parentModel,
  fieldApiName,
  fieldLabel,
  parentId,
  dynamicDomain,
  alreadySelectedIds,
  onConfirm,
}: RelationPickerModalProps): ReactElement {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selectedMap, setSelectedMap] = useState<Map<string, RelationOptionItem>>(new Map());

  useEffect(() => {
    if (!open) {
      setSearchInput("");
      setDebouncedSearch("");
      setPage(0);
      setSelectedMap(new Map());
    }
  }, [open]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(0);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const optionsQuery = useQuery({
    queryKey: queryKeys.data.list(companyCode, parentApp, parentModel, {
      relationOptions: fieldApiName,
      q: debouncedSearch,
      page,
      parentId: parentId ?? null,
      dynamicDomain: dynamicDomain ?? null,
    }),
    queryFn: ({ signal }) =>
      fetchRelationOptions(
        {
          companyId,
          app: parentApp,
          model: parentModel,
          fieldApiName,
          body: {
            ...(debouncedSearch ? { q: debouncedSearch } : {}),
            limit: PAGE_SIZE,
            offset: page * PAGE_SIZE,
            ...(parentId ? { parentId } : {}),
            ...(dynamicDomain !== undefined ? { dynamicDomain } : {}),
          },
        },
        signal,
      ),
    enabled: open && Boolean(parentApp && parentModel && fieldApiName),
    staleTime: 10_000,
  });

  const allItems = optionsQuery.data?.items ?? [];
  const normalizedFilter = searchInput.trim().toLowerCase();
  const items =
    normalizedFilter.length > 0 && searchInput.trim() !== debouncedSearch
      ? allItems.filter((item) => {
          const labelMatch = item.label.toLowerCase().includes(normalizedFilter);
          const subtitleMatch =
            typeof item.subtitle === "string" &&
            item.subtitle.toLowerCase().includes(normalizedFilter);
          return labelMatch || subtitleMatch;
        })
      : allItems;
  const total = optionsQuery.data?.total ?? 0;
  const hasMore = optionsQuery.data?.hasMore ?? false;

  const toggleItem = (item: RelationOptionItem): void => {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.set(item.id, item);
      }
      return next;
    });
  };

  const handleConfirm = (): void => {
    onConfirm(Array.from(selectedMap.values()));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="relation-picker-modal">
        <DialogHeader>
          <DialogTitle>{t("records.relations.pickerTitle", { field: fieldLabel })}</DialogTitle>
          <DialogDescription>{t("records.relations.pickerDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t("records.relations.pickerSearchPlaceholder")}
              aria-label={t("records.relations.pickerSearchPlaceholder")}
              data-testid="relation-picker-search"
              className="ps-8"
            />
          </div>

          <div
            className="max-h-72 overflow-y-auto rounded-md border border-border divide-y divide-border"
            data-testid="relation-picker-list"
          >
            {optionsQuery.isLoading ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                {t("common.loading")}
              </div>
            ) : optionsQuery.isError ? (
              <div className="px-3 py-6 text-center text-sm text-destructive">
                {t("records.relations.pickerLoadError")}
              </div>
            ) : items.length === 0 ? (
              <div
                className="px-3 py-6 text-center text-sm text-muted-foreground"
                data-testid="relation-picker-empty"
              >
                {t("records.relations.pickerEmpty")}
              </div>
            ) : (
              items.map((item) => {
                const alreadyLinked = alreadySelectedIds.has(item.id);
                const checked = alreadyLinked || selectedMap.has(item.id);
                return (
                  <label
                    key={item.id}
                    data-testid={`relation-picker-row-${item.id}`}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={alreadyLinked}
                      onChange={() => toggleItem(item)}
                      data-testid={`relation-picker-checkbox-${item.id}`}
                      className="h-4 w-4 rounded border-input"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground">{item.label}</div>
                      {item.subtitle && (
                        <div
                          data-testid={`relation-picker-subtitle-${item.id}`}
                          className="truncate text-xs text-muted-foreground"
                        >
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                    {alreadyLinked && (
                      <span className="text-xs text-muted-foreground">
                        {t("records.relations.alreadyLinked")}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{t("records.relations.pickerTotalCount", { count: total })}</span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page === 0 || optionsQuery.isFetching}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                data-testid="relation-picker-prev"
                aria-label={t("records.relations.pickerPrev")}
              >
                <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              </Button>
              <span>{t("records.relations.pickerPage", { page: page + 1 })}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasMore || optionsQuery.isFetching}
                onClick={() => setPage((p) => p + 1)}
                data-testid="relation-picker-next"
                aria-label={t("records.relations.pickerNext")}
              >
                <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            data-testid="relation-picker-cancel"
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={selectedMap.size === 0}
            onClick={handleConfirm}
            data-testid="relation-picker-confirm"
          >
            {t("records.relations.pickerConfirm", { count: selectedMap.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
