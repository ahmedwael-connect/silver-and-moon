import {
  type CatalogModel,
  type DataRecord,
  UI_SYSTEM_COLUMN_NAMES,
  type UiSystemColumnName,
} from "@erp/shared";
import { Info, Plus, X } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { DataTable, type DataTableColumnSpec } from "@/components/table/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { ColumnChooser } from "@/features/records/ColumnChooser";
import {
  clearSavedColumnIds,
  getAllAvailableColumnIds,
  getDefaultVisibleColumnIds,
  getOrderedUserFields,
  loadVisibleColumnIds,
  NARROW_SCREEN_BREAKPOINT_PX,
  saveVisibleColumnIds,
} from "@/features/records/column-preferences";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import { FilterBar } from "@/features/records/FilterBar";
import { shortenId } from "@/features/records/format";
import {
  decodeListUrlState,
  encodeListUrlState,
  isSortableColumn,
  type ListUrlState,
  type PageSize,
  toggleSortColumn,
  type UiFilterState,
} from "@/features/records/list-state";
import { useRecordList } from "@/features/records/useRecordList";

function getSystemColumnLabel(sys: UiSystemColumnName, t: (key: string) => string): string {
  switch (sys) {
    case "createdAt":
      return t("list.sysCreatedAt");
    case "updatedAt":
      return t("list.sysUpdatedAt");
    case "createdBy":
      return t("list.sysCreatedBy");
    case "updatedBy":
      return t("list.sysUpdatedBy");
  }
}

function isNarrowViewport(): boolean {
  return typeof window !== "undefined" && window.innerWidth < NARROW_SCREEN_BREAKPOINT_PX;
}

export function RecordListPage(): ReactElement {
  const { app: appApiName = "", model: modelApiName = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const { company } = useCompany();
  const catalogQuery = useCatalog(company.code, company.id);

  const foundApp = catalogQuery.data?.apps.find((a) => a.apiName === appApiName);
  const foundModel = foundApp?.models.find((m) => m.apiName === modelApiName);

  if (catalogQuery.isPending) {
    return <PageLoading />;
  }

  if (catalogQuery.isError) {
    return <ErrorState error={catalogQuery.error} onRetry={() => void catalogQuery.refetch()} />;
  }

  if (!foundModel) {
    return <NotFoundPage />;
  }

  return (
    <RecordListView
      key={`${user?.id ?? "anon"}:${appApiName}.${modelApiName}`}
      userId={user?.id ?? "anon"}
      companyCode={company.code}
      companyId={company.id}
      appApiName={appApiName}
      model={foundModel}
      catalogApps={catalogQuery.data?.apps ?? []}
      searchParams={searchParams}
      setSearchParams={setSearchParams}
      refetchCatalog={async () => {
        const res = await catalogQuery.refetch();
        return res.data?.apps
          .find((a) => a.apiName === appApiName)
          ?.models.find((m) => m.apiName === modelApiName);
      }}
    />
  );
}

interface RecordListViewProps {
  userId: string;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  model: CatalogModel;
  catalogApps: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  searchParams: URLSearchParams;
  setSearchParams: ReturnType<typeof useSearchParams>[1];
  refetchCatalog: () => Promise<CatalogModel | undefined>;
}

function RecordListView({
  userId,
  companyCode,
  companyId,
  appApiName,
  model,
  catalogApps,
  searchParams,
  setSearchParams,
  refetchCatalog,
}: RecordListViewProps): ReactElement {
  const { t } = useTranslation();

  const [visibleColumnIds, setVisibleColumnIds] = useState<string[]>(() => {
    return loadVisibleColumnIds(userId, appApiName, model.apiName, model, isNarrowViewport())
      .visibleColumnIds;
  });

  const [dismissedUrlNoticeFor, setDismissedUrlNoticeFor] = useState<string | null>(null);
  const [staleCatalogNotice, setStaleCatalogNotice] = useState(false);
  const [maxSortNotice, setMaxSortNotice] = useState(false);
  const [selectedRowNotice, setSelectedRowNotice] = useState<{
    id: string;
    label: string;
  } | null>(null);

  // Sync visible columns if model revision changes (dropping any removed fields)
  const prevRevisionRef = useRef(model.revision);
  useEffect(() => {
    const loaded = loadVisibleColumnIds(
      userId,
      appApiName,
      model.apiName,
      model,
      isNarrowViewport(),
    );
    setVisibleColumnIds(loaded.visibleColumnIds);
    if (prevRevisionRef.current !== model.revision) {
      prevRevisionRef.current = model.revision;
      setStaleCatalogNotice(true);
    }
  }, [userId, appApiName, model]);

  const decoded = useMemo(() => decodeListUrlState(searchParams, model), [searchParams, model]);
  const latestStateRef = useRef<ListUrlState>(decoded);
  latestStateRef.current = decoded;

  const rawSearchStr = searchParams.toString();
  const showUrlStateNotice =
    decoded.hadInvalidUrlState && !staleCatalogNotice && dismissedUrlNoticeFor !== rawSearchStr;

  function applyUrlState(next: ListUrlState): void {
    latestStateRef.current = next;
    const encoded = encodeListUrlState(next);
    setSearchParams(encoded, { replace: false });
  }

  const handleStaleCatalogDetected = useCallback(() => {
    setStaleCatalogNotice(true);
    void (async () => {
      const refreshedModel = await refetchCatalog();
      if (!refreshedModel) {
        return;
      }
      // Prune visible columns
      const available = getAllAvailableColumnIds(refreshedModel);
      setVisibleColumnIds((prev) => {
        const filtered = prev.filter((id) => available.has(id));
        const nextCols =
          filtered.length > 0
            ? filtered
            : getDefaultVisibleColumnIds(refreshedModel, isNarrowViewport());
        saveVisibleColumnIds(userId, appApiName, refreshedModel.apiName, nextCols);
        return nextCols;
      });

      // Prune URL sort and filter conditions that reference removed fields
      const nextSort = decoded.sort.filter((s) => isSortableColumn(refreshedModel, s.field));
      const nextConditions = decoded.filter.conditions.filter((c) => available.has(c.field));
      const encoded = encodeListUrlState({
        q: decoded.q,
        sort: nextSort,
        filter: {
          match: decoded.filter.match,
          conditions: nextConditions,
        },
        page: 1,
        size: decoded.size,
      });
      setSearchParams(encoded, { replace: true });
    })();
  }, [
    refetchCatalog,
    userId,
    appApiName,
    decoded.sort,
    decoded.filter,
    decoded.q,
    decoded.size,
    setSearchParams,
  ]);

  const availableSet = useMemo(() => getAllAvailableColumnIds(model), [model]);
  const activeColumnIds = useMemo(() => {
    const valid = visibleColumnIds.filter((id) => availableSet.has(id));
    return valid.length > 0 ? valid : getDefaultVisibleColumnIds(model, isNarrowViewport());
  }, [visibleColumnIds, availableSet, model]);

  const listQuery = useRecordList({
    companyCode,
    companyId,
    appApiName,
    model,
    visibleColumnIds: activeColumnIds,
    sort: decoded.sort,
    page: decoded.page,
    size: decoded.size,
    q: decoded.q,
    filter: decoded.filter,
    onStaleCatalogDetected: handleStaleCatalogDetected,
  });

  const resolveTargetModel = useCallback(
    (targetApp: string, targetModelName: string): CatalogModel | undefined => {
      const appObj = catalogApps.find((a) => a.apiName === targetApp);
      return appObj?.models.find((m) => m.apiName === targetModelName);
    },
    [catalogApps],
  );

  const tableColumns = useMemo<DataTableColumnSpec[]>(() => {
    const orderedUser = getOrderedUserFields(model);
    const result: DataTableColumnSpec[] = [];

    // Always display selected user fields in their catalog position order, followed by selected system columns
    const activeSet = new Set(activeColumnIds);
    for (const f of orderedUser) {
      if (activeSet.has(f.apiName)) {
        result.push({
          id: f.apiName,
          label: f.label,
          field: f,
        });
      }
    }
    for (const sys of UI_SYSTEM_COLUMN_NAMES) {
      if (activeSet.has(sys)) {
        result.push({
          id: sys,
          label: getSystemColumnLabel(sys, t),
          systemColumn: sys,
        });
      }
    }
    return result;
  }, [model, activeColumnIds, t]);

  function handleToggleColumn(columnId: string): void {
    setVisibleColumnIds((prev) => {
      const exists = prev.includes(columnId);
      if (exists && prev.length <= 1) {
        return prev;
      }
      const next = exists ? prev.filter((id) => id !== columnId) : [...prev, columnId];
      saveVisibleColumnIds(userId, appApiName, model.apiName, next);
      return next;
    });
  }

  function handleResetColumns(): void {
    clearSavedColumnIds(userId, appApiName, model.apiName);
    setVisibleColumnIds(getDefaultVisibleColumnIds(model, isNarrowViewport()));
  }

  function handleToggleSort(columnId: string, shiftKey: boolean): void {
    if (!isSortableColumn(model, columnId)) {
      return;
    }
    const current = latestStateRef.current;
    const { nextSort, exceededMaxKeys } = toggleSortColumn(current.sort, columnId, shiftKey);
    if (exceededMaxKeys) {
      setMaxSortNotice(true);
      return;
    }
    setMaxSortNotice(false);
    applyUrlState({
      ...current,
      sort: nextSort,
      page: 1,
    });
  }

  function handlePageChange(nextPage: number): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      page: Math.max(1, nextPage),
    });
  }

  function handlePageSizeChange(nextSize: PageSize): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      size: nextSize,
      page: 1,
    });
  }

  function handleQuickSearchChange(nextQ: string): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      q: nextQ,
      page: 1,
    });
  }

  function handleFilterChange(nextFilter: UiFilterState): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      filter: nextFilter,
      page: 1,
    });
  }

  function handleClearAllFilters(): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      q: "",
      filter: { match: "all", conditions: [] },
      page: 1,
    });
  }

  function handleRowActivate(record: DataRecord): void {
    const label = getRecordDisplayLabel(record, model);
    setSelectedRowNotice({
      id: shortenId(record.id),
      label,
    });
  }

  const rows = listQuery.data?.data ?? [];
  const hasActiveFilterOrSearch =
    decoded.q.trim().length > 0 || decoded.filter.conditions.length > 0;
  const isEmptyResult = !listQuery.isInitialLoading && !listQuery.pageError && rows.length === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">{model.label}</h1>
          <Badge variant="outline">{t("shell.scopeLabel", { scope: model.scope })}</Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ColumnChooser
            model={model}
            visibleColumnIds={activeColumnIds}
            onToggleColumn={handleToggleColumn}
            onResetColumns={handleResetColumns}
          />
          {model.permissions.create && (
            <Button asChild size="sm" data-testid="new-record-btn" className="gap-1.5">
              <Link to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/new`}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{t("list.newRecord")}</span>
              </Link>
            </Button>
          )}
        </div>
      </div>

      {showUrlStateNotice && (
        <div
          role="status"
          data-testid="url-state-notice"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("list.invalidUrlStateNotice")}</span>
          </div>
          <button
            type="button"
            aria-label={t("list.dismissNotice")}
            onClick={() => setDismissedUrlNoticeFor(rawSearchStr)}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {staleCatalogNotice && (
        <div
          role="status"
          data-testid="stale-catalog-notice"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("list.staleCatalogNotice")}</span>
          </div>
          <button
            type="button"
            aria-label={t("list.dismissNotice")}
            onClick={() => setStaleCatalogNotice(false)}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {maxSortNotice && (
        <div
          role="status"
          data-testid="max-sort-notice"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("list.maxSortNotice")}</span>
          </div>
          <button
            type="button"
            aria-label={t("list.dismissNotice")}
            onClick={() => setMaxSortNotice(false)}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {selectedRowNotice && (
        <div
          role="status"
          data-testid="row-selected-notice"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {t("list.rowSelectedNotice", {
                label: selectedRowNotice.label,
                id: selectedRowNotice.id,
              })}
            </span>
          </div>
          <button
            type="button"
            aria-label={t("list.dismissNotice")}
            onClick={() => setSelectedRowNotice(null)}
            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <FilterBar
        model={model}
        companyCode={companyCode}
        companyId={companyId}
        q={decoded.q}
        filter={decoded.filter}
        inlineFilterError={listQuery.inlineFilterError}
        onQuickSearchChange={handleQuickSearchChange}
        onFilterChange={handleFilterChange}
        onClearAllFilters={handleClearAllFilters}
        resolveTargetModel={resolveTargetModel}
      />

      {listQuery.pageError ? (
        <ErrorState error={listQuery.pageError} onRetry={listQuery.refetch} />
      ) : isEmptyResult ? (
        hasActiveFilterOrSearch ? (
          <div data-testid="empty-no-matches">
            <EmptyState
              title={t("list.emptyNoMatchesTitle")}
              description={t("list.emptyNoMatchesDescription")}
              action={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="empty-clear-filters-btn"
                  onClick={handleClearAllFilters}
                >
                  {t("list.clearFilters")}
                </Button>
              }
            />
          </div>
        ) : (
          <div data-testid="empty-no-records">
            <EmptyState
              title={t("list.emptyNoRecordsTitle", { model: model.label })}
              description={t("list.emptyNoRecordsDescription")}
            />
          </div>
        )
      ) : (
        <DataTable
          model={model}
          columns={tableColumns}
          rows={rows}
          pageMeta={listQuery.data?.page}
          page={decoded.page}
          size={decoded.size}
          sort={decoded.sort}
          isInitialLoading={listQuery.isInitialLoading}
          onToggleSort={handleToggleSort}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          onRowActivate={handleRowActivate}
          resolveTargetModel={resolveTargetModel}
        />
      )}
    </div>
  );
}
