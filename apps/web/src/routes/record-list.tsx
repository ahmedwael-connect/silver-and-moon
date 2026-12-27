import {
  type ArchivedFilter,
  ARCHIVED_FILTER_VALUES,
  type BulkOperation,
  type CatalogCustomView,
  type CatalogField,
  type CatalogModel,
  type CreateSavedViewInput,
  type DataRecord,
  extractFilterNodeFields,
  type FilterNode,
  type SavedViewDto,
  UI_SYSTEM_COLUMN_NAMES,
  type UiSystemColumnName,
} from "@erp/shared";
import {
  Calendar,
  Code2,
  Download,
  Grid3X3,
  Info,
  Kanban,
  Keyboard,
  LayoutGrid,
  PanelRightOpen,
  Plus,
  Table2,
  Upload,
  X,
} from "lucide-react";
import {
  type ReactElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { DataTable, type DataTableColumnSpec } from "@/components/table/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ActionBar } from "@/features/actions/ActionBar";
import { useAuth } from "@/features/auth/AuthContext";
import { useCatalog } from "@/features/catalog/useCatalog";
import { useCompany } from "@/features/companies/CompanyContext";
import { EmbeddedCustomView } from "@/features/custom-views/EmbeddedCustomView";
import { BulkActionBar, type BulkErrorState } from "@/features/records/BulkActionBar";
import { BulkEditDialog } from "@/features/records/BulkEditDialog";
import {
  hasExplicitListUrlParams,
  listStateToSavedViewConfig,
  resolveDefaultSavedView,
  savedViewConfigToUrlParams,
} from "@/features/records/bulk-views-helpers";
import { ColumnChooser } from "@/features/records/ColumnChooser";
import { CalendarMonthView } from "@/features/records/CalendarMonthView";
import { GroupedListView } from "@/features/records/GroupedListView";
import { InlineEditableTable } from "@/features/records/InlineEditableTable";
import { KanbanBoardView } from "@/features/records/KanbanBoardView";
import { ListOmnibar } from "@/features/records/ListOmnibar";
import { PivotMatrixView } from "@/features/records/PivotMatrixView";
import { RecordPreviewDrawer } from "@/features/records/RecordPreviewDrawer";
import { KeyboardShortcutsDialog } from "@/features/records/KeyboardShortcutsDialog";
import {
  loadListDensity,
  loadPinnedViews,
  saveListDensity,
  togglePinnedView,
  type ListDensity,
} from "@/lib/workbench-prefs";
import { downloadBatchPrintPdf } from "@/lib/api/print-templates";
import { ApiError } from "@/lib/errors";
import { SaveViewDialog } from "@/features/records/SaveViewDialog";
import {
  clearSavedColumnIds,
  getAllAvailableColumnIds,
  getDefaultVisibleColumnIds,
  loadVisibleColumnIds,
  NARROW_SCREEN_BREAKPOINT_PX,
  saveVisibleColumnIds,
} from "@/features/records/column-preferences";
import { CsvImportDialog } from "@/features/records/CsvImportDialog";
import { getDisplayField } from "@/features/records/display-field";
import {
  buildCombinedFilterAst,
  decodeListUrlState,
  encodeListUrlState,
  isSortableColumn,
  type ListUrlState,
  type PageSize,
  serializeSortEntries,
  toggleSortColumn,
  type UiFilterState,
} from "@/features/records/list-state";
import { useRecordList } from "@/features/records/useRecordList";
import {
  buildCalendarRangeFilter,
  formatCalendarMonthParam,
  getCurrentUtcYearMonth,
  getEligibleCalendarFields,
  getEligibleKanbanFields,
  parseCalendarMonth,
  type RecordViewMode,
} from "@/features/records/views-helpers";
import { exportRecordsCsv, exportRecordsXlsx } from "@/lib/api/csv";
import {
  BulkApiError,
  createSavedView,
  deleteSavedView,
  executeBulkOperation,
  listSavedViews,
  updateSavedView,
} from "@/lib/api/views";
import { getErrorMessage } from "@/lib/errors";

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
      key={`${user?.id ?? "anon"}:${company.code}:${appApiName}.${modelApiName}`}
      userId={user?.id ?? "anon"}
      userRoles={user?.roles ?? []}
      companyCode={company.code}
      dbName={user?.database ?? "default"}
      companyId={company.id}
      appApiName={appApiName}
      appLabel={foundApp?.label ?? appApiName}
      model={foundModel}
      appCustomViews={foundApp?.customViews ?? []}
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
  userRoles: readonly string[];
  companyCode: string;
  dbName: string;
  companyId: string | null;
  appApiName: string;
  appLabel: string;
  model: CatalogModel;
  appCustomViews: readonly CatalogCustomView[];
  catalogApps: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  searchParams: URLSearchParams;
  setSearchParams: ReturnType<typeof useSearchParams>[1];
  refetchCatalog: () => Promise<CatalogModel | undefined>;
}

function RecordListView({
  userId,
  userRoles,
  companyCode,
  dbName,
  companyId,
  appApiName,
  appLabel,
  model,
  appCustomViews,
  catalogApps,
  searchParams,
  setSearchParams,
  refetchCatalog,
}: RecordListViewProps): ReactElement {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const modelViewTabs = useMemo(
    () =>
      appCustomViews.filter(
        (v) => v.mountMode === "model_view" && v.targetModelApiName === model.apiName,
      ),
    [appCustomViews, model.apiName],
  );
  const listOverrideView = useMemo(
    () =>
      appCustomViews.find(
        (v) =>
          v.mountMode === "view_override" &&
          v.targetModelApiName === model.apiName &&
          v.targetViewType === "list",
      ) ?? null,
    [appCustomViews, model.apiName],
  );
  const [activeCustomViewName, setActiveCustomViewName] = useState<string | null>(null);
  const [forceStandardView, setForceStandardView] = useState(
    () => searchParams.get("standard") === "1",
  );

  const [visibleColumnIds, setVisibleColumnIds] = useState<string[]>(() => {
    return loadVisibleColumnIds(userId, appApiName, model.apiName, model, isNarrowViewport())
      .visibleColumnIds;
  });

  const [dismissedUrlNoticeFor, setDismissedUrlNoticeFor] = useState<string | null>(null);
  const [staleCatalogNotice, setStaleCatalogNotice] = useState(false);
  const [maxSortNotice, setMaxSortNotice] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingXlsx, setIsExportingXlsx] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [groupByFields, setGroupByFields] = useState<string[]>(() => {
    if (
      !hasExplicitListUrlParams(searchParams) &&
      (!model.viewConfig?.defaultView || model.viewConfig.defaultView === "table") &&
      model.viewConfig?.defaultGroupBy &&
      model.fields.some((f) => f.apiName === model.viewConfig?.defaultGroupBy)
    ) {
      return [model.viewConfig.defaultGroupBy];
    }
    return [];
  });
  const [editGridEnabled, setEditGridEnabled] = useState(false);
  const [splitPreviewEnabled, setSplitPreviewEnabled] = useState(false);
  const [previewRecord, setPreviewRecord] = useState<DataRecord | null>(null);
  const [groupedRefreshKey, setGroupedRefreshKey] = useState(0);
  const [bulkError, setBulkError] = useState<BulkErrorState | null>(null);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [density, setDensity] = useState<ListDensity>(() => loadListDensity());
  const [pinnedViews, setPinnedViews] = useState(() => loadPinnedViews(companyCode, dbName));
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusedRowIndex, setFocusedRowIndex] = useState<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const appliedDefaultRef = useRef(false);
  const isAdmin = userRoles.includes("admin");
  const pinnedViewIds = useMemo(() => new Set(pinnedViews.map((v) => v.id)), [pinnedViews]);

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

  const rawSearchStr = searchParams.toString();
  const decoded = useMemo(() => decodeListUrlState(searchParams, model), [searchParams, model]);
  const latestStateRef = useRef<ListUrlState>(decoded);
  const pendingSearchRef = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (pendingSearchRef.current !== null) {
      if (rawSearchStr === pendingSearchRef.current) {
        pendingSearchRef.current = null;
        latestStateRef.current = decoded;
      }
    } else {
      latestStateRef.current = decoded;
    }
  }, [rawSearchStr, decoded]);

  const availableSet = useMemo(() => getAllAvailableColumnIds(model), [model]);
  const activeColumnIds = useMemo(() => {
    const valid = visibleColumnIds.filter((id) => availableSet.has(id));
    return valid.length > 0 ? valid : getDefaultVisibleColumnIds(model, isNarrowViewport());
  }, [visibleColumnIds, availableSet, model]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [rawSearchStr]);

  const savedViewsQueryKey = useMemo(
    () => ["saved-views", companyId, appApiName, model.apiName] as const,
    [companyId, appApiName, model.apiName],
  );

  const savedViewsQuery = useQuery({
    queryKey: savedViewsQueryKey,
    queryFn: () => listSavedViews({ companyId, app: appApiName, model: model.apiName }),
  });

  useEffect(() => {
    if (appliedDefaultRef.current || !savedViewsQuery.data) {
      return;
    }
    appliedDefaultRef.current = true;
    if (hasExplicitListUrlParams(searchParams)) {
      return;
    }
    const defaultView = resolveDefaultSavedView(savedViewsQuery.data, userRoles);
    if (!defaultView) {
      return;
    }
    const nextParams = savedViewConfigToUrlParams(defaultView.config, model);
    const nextSearch = nextParams.toString();
    pendingSearchRef.current = nextSearch === rawSearchStr ? null : nextSearch;
    setSearchParams(nextParams, { replace: true });
    if (defaultView.config.columns && defaultView.config.columns.length > 0) {
      const validCols = defaultView.config.columns.filter((c) => availableSet.has(c));
      if (validCols.length > 0) {
        setVisibleColumnIds(validCols);
        saveVisibleColumnIds(userId, appApiName, model.apiName, validCols);
      }
    }
    setActiveViewId(defaultView.id);
  }, [
    savedViewsQuery.data,
    searchParams,
    userRoles,
    model,
    rawSearchStr,
    setSearchParams,
    userId,
    appApiName,
  ]);

  const createViewMutation = useMutation({
    mutationFn: (payload: Omit<CreateSavedViewInput, "config">) =>
      createSavedView({
        companyId,
        app: appApiName,
        model: model.apiName,
        input: {
          ...payload,
          config: listStateToSavedViewConfig(latestStateRef.current, visibleColumnIds),
        },
      }),
    onSuccess: (created) => {
      setSaveViewOpen(false);
      setActiveViewId(created.id);
      void queryClient.invalidateQueries({ queryKey: savedViewsQueryKey });
      toast.success(t("savedViews.createdToast", { name: created.name }));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const setDefaultViewMutation = useMutation({
    mutationFn: (view: SavedViewDto) =>
      updateSavedView({
        companyId,
        app: appApiName,
        model: model.apiName,
        viewId: view.id,
        input: { isDefault: true },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: savedViewsQueryKey });
      toast.success(t("savedViews.defaultUpdatedToast"));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const deleteViewMutation = useMutation({
    mutationFn: (view: SavedViewDto) =>
      deleteSavedView({
        companyId,
        app: appApiName,
        model: model.apiName,
        viewId: view.id,
      }),
    onSuccess: (_res, deleted) => {
      if (activeViewId === deleted.id) {
        setActiveViewId(null);
      }
      void queryClient.invalidateQueries({ queryKey: savedViewsQueryKey });
      toast.success(t("savedViews.deletedToast"));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const bulkMutation = useMutation({
    mutationFn: (operation: BulkOperation) =>
      executeBulkOperation({
        companyId,
        app: appApiName,
        model: model.apiName,
        operation,
      }),
    onSuccess: (res) => {
      setBulkEditOpen(false);
      setBulkError(null);
      setSelectedIds(new Set());
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      const msgKey =
        res.operation === "update"
          ? "bulk.successUpdated"
          : res.operation === "archive"
            ? "bulk.successArchived"
            : res.operation === "restore"
              ? "bulk.successRestored"
              : res.operation === "delete"
                ? "bulk.successDeleted"
                : "bulk.successAction";
      toast.success(t(msgKey, { count: res.processedCount }));
    },
    onError: (err) => {
      setBulkEditOpen(false);
      if (err instanceof BulkApiError) {
        setBulkError({
          reason: err.reason ?? err.message,
          failedRecordId: err.failedRecordId,
        });
      } else {
        setBulkError({ reason: getErrorMessage(t, err) });
      }
    },
  });

  const handleSelectSavedView = useCallback(
    (view: SavedViewDto | null) => {
      if (!view) {
        setActiveViewId(null);
        const emptyParams = new URLSearchParams();
        pendingSearchRef.current = "";
        setSearchParams(emptyParams, { replace: false });
        return;
      }
      setActiveViewId(view.id);
      const nextParams = savedViewConfigToUrlParams(view.config, model);
      pendingSearchRef.current = nextParams.toString();
      setSearchParams(nextParams, { replace: false });
      if (view.config.columns && view.config.columns.length > 0) {
        const validCols = view.config.columns.filter((c) => availableSet.has(c));
        if (validCols.length > 0) {
          setVisibleColumnIds(validCols);
          saveVisibleColumnIds(userId, appApiName, model.apiName, validCols);
        }
      }
    },
    [model, setSearchParams, availableSet, userId, appApiName],
  );

  const handleToggleRowSelection = useCallback((recordId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) {
        next.delete(recordId);
      } else {
        next.add(recordId);
      }
      return next;
    });
  }, []);

  const handleToggleAllSelection = useCallback((rowIds: readonly string[], checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of rowIds) {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return next;
    });
  }, []);

  const showUrlStateNotice =
    decoded.hadInvalidUrlState && !staleCatalogNotice && dismissedUrlNoticeFor !== rawSearchStr;

  function applyUrlState(next: ListUrlState): void {
    latestStateRef.current = next;
    const encoded = encodeListUrlState(next);
    const nextSearch = encoded.toString();
    if (pendingSearchRef.current === null && nextSearch === rawSearchStr) {
      return;
    }
    pendingSearchRef.current = nextSearch;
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
      const nextState: ListUrlState = {
        q: decoded.q,
        sort: nextSort,
        filter: {
          match: decoded.filter.match,
          conditions: nextConditions,
        },
        page: 1,
        size: decoded.size,
        archived: decoded.archived,
      };
      latestStateRef.current = nextState;
      const encoded = encodeListUrlState(nextState);
      const nextSearch = encoded.toString();
      pendingSearchRef.current = nextSearch === rawSearchStr ? null : nextSearch;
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
    decoded.archived,
    rawSearchStr,
    setSearchParams,
  ]);

  const kanbanFields = useMemo(() => getEligibleKanbanFields(model), [model]);
  const calendarFields = useMemo(() => getEligibleCalendarFields(model), [model]);
  const configDefaultView = model.viewConfig?.defaultView;
  const validConfigDefaultView: RecordViewMode | undefined =
    configDefaultView === "kanban" && kanbanFields.length > 0
      ? "kanban"
      : configDefaultView === "calendar" && calendarFields.length > 0
        ? "calendar"
        : configDefaultView === "pivot"
          ? "pivot"
          : configDefaultView === "table"
            ? "table"
            : undefined;
  const activeView: RecordViewMode =
    decoded.view ?? (searchParams.has("view") ? "table" : (validConfigDefaultView ?? "table"));

  const effectiveSort = useMemo(() => {
    if (decoded.sort.length > 0 || searchParams.has("sort")) {
      return decoded.sort;
    }
    const cfgField = model.viewConfig?.defaultSortField;
    if (cfgField && isSortableColumn(model, cfgField)) {
      return [{ field: cfgField, direction: model.viewConfig?.defaultSortDir ?? "asc" }];
    }
    return decoded.sort;
  }, [decoded.sort, searchParams, model]);

  const activeGroupByField = useMemo(() => {
    const preferred =
      decoded.groupBy ?? model.viewConfig?.kanban?.groupByField ?? model.viewConfig?.defaultGroupBy;
    return kanbanFields.find((f) => f.apiName === preferred) ?? kanbanFields[0] ?? null;
  }, [kanbanFields, decoded.groupBy, model.viewConfig]);

  const activeDateField = useMemo(() => {
    const preferred = decoded.dateField ?? model.viewConfig?.calendar?.dateField;
    return calendarFields.find((f) => f.apiName === preferred) ?? calendarFields[0] ?? null;
  }, [calendarFields, decoded.dateField, model.viewConfig]);

  const activeCalendarMonth = useMemo(
    () => parseCalendarMonth(decoded.month) ?? getCurrentUtcYearMonth(),
    [decoded.month],
  );

  const queryColumnIds = useMemo(() => {
    const decorationFields = new Set<string>();
    for (const rule of model.viewConfig?.rowDecorations ?? []) {
      for (const fieldName of extractFilterNodeFields(rule.condition)) {
        if (model.fields.some((f) => f.apiName === fieldName)) {
          decorationFields.add(fieldName);
        }
      }
    }
    if (activeView === "table") {
      if (decorationFields.size === 0) {
        return activeColumnIds;
      }
      return [...new Set([...activeColumnIds, ...decorationFields])];
    }
    const set = new Set<string>([...activeColumnIds, ...decorationFields]);
    const displayField = getDisplayField(model);
    if (displayField) {
      set.add(displayField.apiName);
    }
    if (activeView === "kanban" && activeGroupByField) {
      set.add("updatedAt");
      set.add(activeGroupByField.apiName);
      const kanbanCfg = model.viewConfig?.kanban;
      if (kanbanCfg?.cardTitleField) set.add(kanbanCfg.cardTitleField);
      if (kanbanCfg?.cardSubtitleField) set.add(kanbanCfg.cardSubtitleField);
      if (kanbanCfg?.subtotalField) set.add(kanbanCfg.subtotalField);
      for (const cf of kanbanCfg?.cardFields ?? []) {
        set.add(cf);
      }
      for (const f of model.fields) {
        if (f.type === "decimal" || f.type === "number" || f.type === "image") {
          set.add(f.apiName);
        }
      }
      const summaryFields = model.fields
        .filter(
          (f) => f.apiName !== displayField?.apiName && f.apiName !== activeGroupByField.apiName,
        )
        .slice()
        .sort((a, b) =>
          a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
        )
        .slice(0, 3);
      for (const sf of summaryFields) {
        set.add(sf.apiName);
      }
    }
    if (activeView === "calendar" && activeDateField) {
      set.add(activeDateField.apiName);
      const calCfg = model.viewConfig?.calendar;
      if (calCfg?.endDateField) set.add(calCfg.endDateField);
      if (calCfg?.titleField) set.add(calCfg.titleField);
      if (calCfg?.colorField) set.add(calCfg.colorField);
      if (model.workflow?.fieldApiName) {
        set.add(model.workflow.fieldApiName);
      } else {
        const firstSelect = model.fields.find((f) => f.type === "select");
        if (firstSelect) {
          set.add(firstSelect.apiName);
        }
      }
    }
    return [...set];
  }, [activeView, activeColumnIds, model, activeGroupByField, activeDateField]);

  const calendarRangeFilter = useMemo(() => {
    if (activeView !== "calendar" || !activeDateField) {
      return null;
    }
    return buildCalendarRangeFilter(
      activeDateField,
      activeCalendarMonth.year,
      activeCalendarMonth.month,
    );
  }, [activeView, activeDateField, activeCalendarMonth]);

  const combinedExtraFilterAst = useMemo<FilterNode | undefined>(() => {
    const parts: FilterNode[] = [];
    if (calendarRangeFilter) parts.push(calendarRangeFilter);
    if (decoded.domain) parts.push(decoded.domain);
    if (parts.length === 0) return undefined;
    if (parts.length === 1) return parts[0];
    return { and: parts };
  }, [calendarRangeFilter, decoded.domain]);

  const newRecordHref = useMemo(() => {
    const base = `/c/${companyCode}/apps/${appApiName}/${model.apiName}/new`;
    if (decoded.prefill) {
      const sp = new URLSearchParams();
      sp.set("prefill", `${decoded.prefill.field}:${decoded.prefill.value}`);
      return `${base}?${sp.toString()}`;
    }
    return base;
  }, [companyCode, appApiName, model.apiName, decoded.prefill]);

  const hasDrilldownFilter = useMemo(() => {
    if (decoded.domain || decoded.prefill) return true;
    return decoded.filter.conditions.some((cond) => {
      const f = model.fields.find((item) => item.apiName === cond.field);
      return f?.type === "many_to_one" && cond.op === "eq";
    });
  }, [decoded.domain, decoded.prefill, decoded.filter.conditions, model.fields]);

  const listQuery = useRecordList({
    companyCode,
    companyId,
    appApiName,
    model,
    visibleColumnIds: queryColumnIds,
    sort: effectiveSort,
    page: activeView === "table" ? decoded.page : 1,
    size: decoded.size,
    q: decoded.q,
    filter: decoded.filter,
    archived: decoded.archived,
    ...(activeView !== "table" ? { limitOverride: 200 } : {}),
    ...(combinedExtraFilterAst ? { extraFilterAst: combinedExtraFilterAst } : {}),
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
    const fieldByApiName = new Map(model.fields.map((f) => [f.apiName, f]));
    const sysSet = new Set<string>(UI_SYSTEM_COLUMN_NAMES);
    const result: DataTableColumnSpec[] = [];

    // Preserve activeColumnIds order so model defaultColumns order is honored in lists
    for (const colId of activeColumnIds) {
      const f = fieldByApiName.get(colId);
      if (f) {
        result.push({
          id: f.apiName,
          label: f.label,
          field: f,
        });
      } else if (sysSet.has(colId)) {
        const sys = colId as UiSystemColumnName;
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

  function handleFilterChange(
    updater: UiFilterState | ((prev: UiFilterState) => UiFilterState),
  ): void {
    const current = latestStateRef.current;
    const nextFilter = typeof updater === "function" ? updater(current.filter) : updater;
    if (nextFilter === current.filter) {
      return;
    }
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
      domain: null,
      prefill: null,
      archived: "active",
      page: 1,
    });
  }

  function handleArchivedChange(nextArchived: ArchivedFilter): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      archived: nextArchived,
      page: 1,
    });
  }

  function handleViewChange(nextView: RecordViewMode): void {
    const current = latestStateRef.current;
    if (nextView === "table") {
      applyUrlState({
        ...current,
        view: "table",
        groupBy: null,
        dateField: null,
        month: null,
        page: 1,
      });
      return;
    }
    if (nextView === "pivot") {
      applyUrlState({
        ...current,
        view: "pivot",
        groupBy: null,
        dateField: null,
        month: null,
        page: 1,
      });
      return;
    }
    if (nextView === "kanban") {
      applyUrlState({
        ...current,
        view: "kanban",
        groupBy: current.groupBy ?? activeGroupByField?.apiName ?? null,
        dateField: null,
        month: null,
        page: 1,
      });
      return;
    }
    applyUrlState({
      ...current,
      view: "calendar",
      groupBy: null,
      dateField: current.dateField ?? activeDateField?.apiName ?? null,
      month:
        current.month ??
        formatCalendarMonthParam(activeCalendarMonth.year, activeCalendarMonth.month),
      page: 1,
    });
  }

  function handleGroupByChange(nextGroupBy: string): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      view: "kanban",
      groupBy: nextGroupBy,
      page: 1,
    });
  }

  function handleCalendarMonthChange(year: number, month: number): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      view: "calendar",
      month: formatCalendarMonthParam(year, month),
      page: 1,
    });
  }

  function handleCalendarDateFieldChange(nextDateField: string): void {
    const current = latestStateRef.current;
    applyUrlState({
      ...current,
      view: "calendar",
      dateField: nextDateField,
      page: 1,
    });
  }

  function handleRowActivate(record: DataRecord): void {
    if (splitPreviewEnabled) {
      setPreviewRecord(record);
      return;
    }
    const pagerIds = rows.map((r) => r.id);
    const pagerIndex = pagerIds.indexOf(record.id);
    navigate(`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${record.id}`, {
      state: {
        pagerIds,
        pagerIndex,
        pagerBasePath: `/c/${companyCode}/apps/${appApiName}/${model.apiName}`,
      },
    });
  }

  function handleDensityChange(next: ListDensity): void {
    setDensity(next);
    saveListDensity(next);
  }

  function handleTogglePinView(view: SavedViewDto): void {
    const params = savedViewConfigToUrlParams(view.config, model);
    const qs = params.toString();
    const next = togglePinnedView(
      companyCode,
      {
        id: view.id,
        appApiName,
        modelApiName: model.apiName,
        modelLabel: model.label,
        name: view.name,
        search: qs ? `?${qs}` : "",
      },
      dbName,
    );
    setPinnedViews(next);
  }

  const rowsRef = useRef<DataRecord[]>([]);
  const rows = listQuery.data?.data ?? [];
  rowsRef.current = rows;
  const handleRowActivateRef = useRef(handleRowActivate);
  handleRowActivateRef.current = handleRowActivate;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "n" && model.permissions.create) {
        e.preventDefault();
        navigate(`/c/${companyCode}/apps/${appApiName}/${model.apiName}/new`);
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.key === "j" && rowsRef.current.length > 0) {
        e.preventDefault();
        setFocusedRowIndex((prev) =>
          prev === null ? 0 : Math.min(rowsRef.current.length - 1, prev + 1),
        );
      } else if (e.key === "k" && rowsRef.current.length > 0) {
        e.preventDefault();
        setFocusedRowIndex((prev) => (prev === null ? 0 : Math.max(0, prev - 1)));
      } else if (e.key === "x" && focusedRowIndex !== null) {
        const focused = rowsRef.current[focusedRowIndex];
        if (focused) {
          e.preventDefault();
          handleToggleRowSelection(focused.id);
        }
      } else if (e.key === "Enter" && focusedRowIndex !== null && tag === "body") {
        const focused = rowsRef.current[focusedRowIndex];
        if (focused) {
          e.preventDefault();
          handleRowActivateRef.current(focused);
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [companyCode, appApiName, model.apiName, model.permissions.create, focusedRowIndex, navigate]);

  async function handleExportCsv(): Promise<void> {
    setIsExporting(true);
    try {
      const filterAst = buildCombinedFilterAst(decoded.filter, decoded.q, model, decoded.domain);
      const sortStr = serializeSortEntries(decoded.sort);
      await exportRecordsCsv({
        companyId,
        app: appApiName,
        model: model.apiName,
        filter: filterAst,
        sort: sortStr,
        fields: activeColumnIds,
        archived: decoded.archived,
      });
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setIsExporting(false);
    }
  }

  async function handleExportXlsx(): Promise<void> {
    setIsExportingXlsx(true);
    try {
      const filterAst = buildCombinedFilterAst(decoded.filter, decoded.q, model, decoded.domain);
      const sortStr = serializeSortEntries(decoded.sort);
      const lang: "en" | "ar" = i18n.language?.startsWith("ar") ? "ar" : "en";
      await exportRecordsXlsx({
        companyId,
        app: appApiName,
        model: model.apiName,
        filter: filterAst,
        sort: sortStr,
        fields: activeColumnIds,
        archived: decoded.archived,
        lang,
      });
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setIsExportingXlsx(false);
    }
  }

  const hasActiveFilterOrSearch =
    decoded.q.trim().length > 0 ||
    decoded.filter.conditions.length > 0 ||
    (decoded.archived ?? "active") !== "active";
  const isEmptyResult = !listQuery.isInitialLoading && !listQuery.pageError && rows.length === 0;

  const bulkPrintMutation = useMutation({
    mutationFn: (templateName: string) =>
      downloadBatchPrintPdf({
        companyId,
        app: appApiName,
        model: model.apiName,
        templateName,
        recordIds: Array.from(selectedIds),
        lang: i18n.language === "ar" ? "ar" : "en",
      }),
    onSuccess: () => {
      toast.success(t("bulk.printSuccess", { count: selectedIds.size }));
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("common.unexpectedError");
      toast.error(msg);
    },
  });

  const activeStandardBypass = forceStandardView || searchParams.get("standard") === "1";

  if (listOverrideView && !activeStandardBypass) {
    return (
      <div className="flex flex-col gap-3" data-testid="list-view-override">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold tracking-tight">{model.label}</h1>
          {isAdmin && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="standard-view-fallback-btn"
              onClick={() => setForceStandardView(true)}
            >
              <Table2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("customViews.mount.standardViewFallback")}</span>
            </Button>
          )}
        </div>
        <EmbeddedCustomView
          appApiName={appApiName}
          viewName={listOverrideView.apiName}
          companyCode={companyCode}
          companyId={companyId}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <nav
            aria-label={t("breadcrumbs.label")}
            data-testid="list-breadcrumbs"
            className="flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            <Link to={`/c/${companyCode}`} className="hover:text-foreground">
              {appLabel}
            </Link>
            <span aria-hidden="true">{t("breadcrumbs.separator")}</span>
            <span className="font-medium text-foreground">{model.label}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">{model.label}</h1>
            <Badge variant="outline">{t("shell.scopeLabel", { scope: model.scope })}</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ActionBar
            actions={model.actions}
            placement="list"
            companyCode={companyCode}
            companyId={companyId}
            appApiName={appApiName}
            modelApiName={model.apiName}
            catalogApps={catalogApps}
            onRefresh={async () => {
              await queryClient.invalidateQueries({
                queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
              });
            }}
          />
          <div
            role="group"
            aria-label={t("views.switcherLabel")}
            data-testid="view-switcher"
            className="inline-flex items-center rounded-md border border-input bg-background p-0.5"
          >
            <Button
              type="button"
              variant={
                activeCustomViewName === null && activeView === "table" ? "secondary" : "ghost"
              }
              size="sm"
              data-testid="view-tab-table"
              aria-pressed={activeCustomViewName === null && activeView === "table"}
              onClick={() => {
                setActiveCustomViewName(null);
                handleViewChange("table");
              }}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("views.table")}</span>
            </Button>
            {kanbanFields.length > 0 && (
              <Button
                type="button"
                variant={
                  activeCustomViewName === null && activeView === "kanban" ? "secondary" : "ghost"
                }
                size="sm"
                data-testid="view-tab-kanban"
                aria-pressed={activeCustomViewName === null && activeView === "kanban"}
                onClick={() => {
                  setActiveCustomViewName(null);
                  handleViewChange("kanban");
                }}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("views.kanban")}</span>
              </Button>
            )}
            {calendarFields.length > 0 && (
              <Button
                type="button"
                variant={
                  activeCustomViewName === null && activeView === "calendar" ? "secondary" : "ghost"
                }
                size="sm"
                data-testid="view-tab-calendar"
                aria-pressed={activeCustomViewName === null && activeView === "calendar"}
                onClick={() => {
                  setActiveCustomViewName(null);
                  handleViewChange("calendar");
                }}
                className="h-7 gap-1.5 px-2.5 text-xs"
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("views.calendar")}</span>
              </Button>
            )}
            <Button
              type="button"
              variant={
                activeCustomViewName === null && activeView === "pivot" ? "secondary" : "ghost"
              }
              size="sm"
              data-testid="view-tab-pivot"
              aria-pressed={activeCustomViewName === null && activeView === "pivot"}
              onClick={() => {
                setActiveCustomViewName(null);
                handleViewChange("pivot");
              }}
              className="h-7 gap-1.5 px-2.5 text-xs"
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("views.pivot")}</span>
            </Button>
            {modelViewTabs.map((cv) => {
              const selected = activeCustomViewName === cv.apiName;
              return (
                <Button
                  key={cv.apiName}
                  type="button"
                  variant={selected ? "secondary" : "ghost"}
                  size="sm"
                  data-testid={`view-tab-custom-${cv.apiName}`}
                  aria-pressed={selected}
                  onClick={() => setActiveCustomViewName(cv.apiName)}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{cv.label}</span>
                </Button>
              );
            })}
          </div>
          {activeView === "table" && model.permissions.update && groupByFields.length === 0 && (
            <Button
              type="button"
              variant={editGridEnabled ? "secondary" : "outline"}
              size="sm"
              data-testid="edit-grid-toggle"
              aria-pressed={editGridEnabled}
              onClick={() => {
                setEditGridEnabled((prev) => {
                  const next = !prev;
                  if (next) {
                    setSplitPreviewEnabled(false);
                    setPreviewRecord(null);
                  }
                  return next;
                });
              }}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{editGridEnabled ? t("grid.exitLabel") : t("grid.toggleLabel")}</span>
            </Button>
          )}
          {activeView === "table" && (
            <Button
              type="button"
              variant={splitPreviewEnabled ? "secondary" : "outline"}
              size="sm"
              data-testid="split-preview-toggle"
              aria-pressed={splitPreviewEnabled}
              onClick={() => {
                setSplitPreviewEnabled((prev) => {
                  const next = !prev;
                  if (next) {
                    setEditGridEnabled(false);
                  }
                  if (next && !previewRecord && rows[0]) {
                    setPreviewRecord(rows[0]);
                  }
                  if (!next) {
                    setPreviewRecord(null);
                  }
                  return next;
                });
              }}
              className="h-8 gap-1.5 px-2.5 text-xs"
            >
              <PanelRightOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("preview.splitToggle")}</span>
            </Button>
          )}
          {activeView === "kanban" && kanbanFields.length > 1 && activeGroupByField && (
            <select
              aria-label={t("views.groupByLabel")}
              data-testid="kanban-groupby-select"
              value={activeGroupByField.apiName}
              onChange={(e) => handleGroupByChange(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {kanbanFields.map((kf) => (
                <option key={kf.apiName} value={kf.apiName}>
                  {kf.label}
                </option>
              ))}
            </select>
          )}
          {activeView === "table" && (
            <ColumnChooser
              model={model}
              visibleColumnIds={activeColumnIds}
              onToggleColumn={handleToggleColumn}
              onResetColumns={handleResetColumns}
            />
          )}
          {model.softDelete && (
            <select
              aria-label={t("records.archivedFilterLabel")}
              data-testid="archived-filter-select"
              value={decoded.archived ?? "active"}
              onChange={(e) => handleArchivedChange(e.target.value as ArchivedFilter)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {ARCHIVED_FILTER_VALUES.map((val) => (
                <option key={val} value={val}>
                  {t(`records.archivedFilter.${val}`)}
                </option>
              ))}
            </select>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportCsv()}
            disabled={isExporting}
            data-testid="export-csv-btn"
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isExporting ? t("csv.exporting") : t("csv.exportCsv")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleExportXlsx()}
            disabled={isExportingXlsx}
            data-testid="export-xlsx-btn"
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isExportingXlsx ? t("csv.exporting") : t("csv.exportXlsx")}</span>
          </Button>
          {model.permissions.create && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setImportOpen(true)}
              data-testid="import-csv-btn"
              className="gap-1.5"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("csv.importCsv")}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("shortcuts.title")}
            title={t("shortcuts.title")}
            data-testid="keyboard-shortcuts-btn"
            onClick={() => setShortcutsOpen(true)}
            className="h-8 w-8 text-muted-foreground"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </Button>
          {model.permissions.create && (
            <Button asChild size="sm" data-testid="new-record-btn" className="gap-1.5">
              <Link to={newRecordHref}>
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

      {hasDrilldownFilter && (
        <div
          role="status"
          data-testid="drilldown-filter-banner"
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("records.drillDown.banner")}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="drilldown-filter-clear-btn"
            onClick={handleClearAllFilters}
            className="h-7 px-2 text-xs"
          >
            {t("records.drillDown.clearFilter")}
          </Button>
        </div>
      )}

      <ListOmnibar
        model={model}
        companyCode={companyCode}
        companyId={companyId}
        userId={userId}
        isAdmin={isAdmin}
        q={decoded.q}
        filter={decoded.filter}
        inlineFilterError={listQuery.inlineFilterError}
        views={savedViewsQuery.data ?? []}
        activeViewId={activeViewId}
        pinnedViewIds={pinnedViewIds}
        visibleColumnIds={activeColumnIds}
        density={density}
        groupByFields={groupByFields}
        onGroupByFieldsChange={setGroupByFields}
        searchInputRef={searchInputRef}
        onQuickSearchChange={handleQuickSearchChange}
        onFilterChange={handleFilterChange}
        onClearAllFilters={handleClearAllFilters}
        onSelectView={handleSelectSavedView}
        onOpenSaveDialog={() => setSaveViewOpen(true)}
        onSetDefaultView={(view) => setDefaultViewMutation.mutate(view)}
        onDeleteView={(view) => deleteViewMutation.mutate(view)}
        onTogglePinView={handleTogglePinView}
        onToggleColumn={handleToggleColumn}
        onResetColumns={handleResetColumns}
        onDensityChange={handleDensityChange}
        resolveTargetModel={resolveTargetModel}
      />

      <BulkActionBar
        model={model}
        selectedIds={Array.from(selectedIds)}
        isBusy={bulkMutation.isPending}
        bulkError={bulkError}
        onDismissError={() => setBulkError(null)}
        onClearSelection={() => setSelectedIds(new Set())}
        onOpenBulkEdit={() => setBulkEditOpen(true)}
        onBulkArchive={() =>
          bulkMutation.mutate({ operation: "archive", ids: Array.from(selectedIds) })
        }
        onBulkRestore={() =>
          bulkMutation.mutate({ operation: "restore", ids: Array.from(selectedIds) })
        }
        onBulkDelete={() =>
          bulkMutation.mutate({ operation: "delete", ids: Array.from(selectedIds) })
        }
        onBulkAction={(actionName) =>
          bulkMutation.mutate({
            operation: "action",
            ids: Array.from(selectedIds),
            actionName,
          })
        }
        onBulkPrint={(templateName) => bulkPrintMutation.mutate(templateName)}
        isPrinting={bulkPrintMutation.isPending}
      />

      {activeCustomViewName ? (
        <div data-testid={`custom-model-view-${activeCustomViewName}`}>
          <EmbeddedCustomView
            appApiName={appApiName}
            viewName={activeCustomViewName}
            companyCode={companyCode}
            companyId={companyId}
          />
        </div>
      ) : listQuery.pageError ? (
        <ErrorState error={listQuery.pageError} onRetry={listQuery.refetch} />
      ) : activeView === "pivot" ? (
        <PivotMatrixView
          model={model}
          appApiName={appApiName}
          companyId={companyId}
          filter={buildCombinedFilterAst(decoded.filter, decoded.q, model, decoded.domain)}
          archived={decoded.archived}
          onDrillDown={(drillFilter: FilterNode) => {
            const extractLeaves = (node: FilterNode): UiFilterState["conditions"] => {
              if ("and" in node) return node.and.flatMap(extractLeaves);
              if ("or" in node || "not" in node) return [];
              if (node.op === "isnull") {
                return [{ field: node.field, op: node.value ? "is_empty" : "is_not_empty" }];
              }
              if (
                node.op === "eq" ||
                node.op === "ne" ||
                node.op === "gt" ||
                node.op === "gte" ||
                node.op === "lt" ||
                node.op === "lte" ||
                node.op === "contains" ||
                node.op === "startswith" ||
                node.op === "endswith"
              ) {
                return [{ field: node.field, op: node.op, value: node.value }];
              }
              return [];
            };
            const current = latestStateRef.current;
            applyUrlState({
              ...current,
              view: "table",
              filter: { match: "all", conditions: extractLeaves(drillFilter) },
              page: 1,
            });
          }}
        />
      ) : activeView === "calendar" && activeDateField ? (
        listQuery.isInitialLoading ? (
          <PageLoading />
        ) : (
          <CalendarMonthView
            model={model}
            records={rows}
            dateFields={calendarFields}
            activeDateField={activeDateField}
            year={activeCalendarMonth.year}
            month={activeCalendarMonth.month}
            companyCode={companyCode}
            companyId={companyId}
            appApiName={appApiName}
            onMonthChange={handleCalendarMonthChange}
            onDateFieldChange={handleCalendarDateFieldChange}
          />
        )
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
              action={
                model.permissions.create ? (
                  <Button
                    asChild
                    size="sm"
                    data-testid="empty-create-first-btn"
                    className="gap-1.5"
                  >
                    <Link to={newRecordHref}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>{t("list.createFirstRecord")}</span>
                    </Link>
                  </Button>
                ) : undefined
              }
            />
          </div>
        )
      ) : activeView === "kanban" && activeGroupByField ? (
        listQuery.isInitialLoading ? (
          <PageLoading />
        ) : (
          <KanbanBoardView
            model={model}
            records={rows}
            groupByField={activeGroupByField}
            companyCode={companyCode}
            companyId={companyId}
            appApiName={appApiName}
            resolveTargetModel={resolveTargetModel}
          />
        )
      ) : activeView === "table" && groupByFields.length > 0 ? (
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <GroupedListView
              model={model}
              appApiName={appApiName}
              companyId={companyId}
              groupByFields={groupByFields}
              visibleColumns={tableColumns
                .map((c) => c.field)
                .filter((f): f is CatalogField => f !== undefined)}
              filter={buildCombinedFilterAst(decoded.filter, decoded.q, model, decoded.domain)}
              archived={decoded.archived}
              refreshKey={groupedRefreshKey}
              onRowClick={handleRowActivate}
              onPreviewRow={(rec) => setPreviewRecord(rec)}
            />
          </div>
          {previewRecord && (
            <RecordPreviewDrawer
              open={true}
              record={previewRecord}
              model={model}
              appApiName={appApiName}
              companyId={companyId}
              userRoles={userRoles}
              onClose={() => setPreviewRecord(null)}
              onOpenFullSheet={(rec) => {
                setPreviewRecord(null);
                navigate(`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`);
              }}
              onSaved={(updated) => {
                setPreviewRecord(updated);
                setGroupedRefreshKey((k) => k + 1);
                void listQuery.refetch();
              }}
            />
          )}
        </div>
      ) : activeView === "table" && editGridEnabled && model.permissions.update ? (
        <InlineEditableTable
          model={model}
          companyCode={companyCode}
          companyId={companyId}
          appApiName={appApiName}
          userRoles={userRoles}
          columns={tableColumns}
          rows={rows}
          resolveTargetModel={resolveTargetModel}
        />
      ) : (
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <DataTable
              model={model}
              companyId={companyId}
              appApiName={appApiName}
              modelApiName={model.apiName}
              columns={tableColumns}
              rows={rows}
              pageMeta={listQuery.data?.page}
              page={decoded.page}
              size={decoded.size}
              sort={effectiveSort}
              isInitialLoading={listQuery.isInitialLoading}
              onToggleSort={handleToggleSort}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
              onRowActivate={handleRowActivate}
              onPreviewRow={(rec) => setPreviewRecord(rec)}
              resolveTargetModel={resolveTargetModel}
              selectedIds={selectedIds}
              onToggleRowSelection={handleToggleRowSelection}
              onToggleAllSelection={handleToggleAllSelection}
              density={density}
              focusedRowIndex={focusedRowIndex}
            />
          </div>
          {previewRecord && (
            <RecordPreviewDrawer
              open={true}
              record={previewRecord}
              model={model}
              appApiName={appApiName}
              companyId={companyId}
              userRoles={userRoles}
              onClose={() => setPreviewRecord(null)}
              onOpenFullSheet={(rec) => {
                setPreviewRecord(null);
                navigate(`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`);
              }}
              onSaved={(updated) => {
                setPreviewRecord(updated);
                void listQuery.refetch();
              }}
            />
          )}
        </div>
      )}

      <BulkEditDialog
        open={bulkEditOpen}
        onOpenChange={setBulkEditOpen}
        model={model}
        selectedCount={selectedIds.size}
        isBusy={bulkMutation.isPending}
        onSubmit={(patch) =>
          bulkMutation.mutate({
            operation: "update",
            ids: Array.from(selectedIds),
            patch,
          })
        }
      />

      <SaveViewDialog
        open={saveViewOpen}
        onOpenChange={setSaveViewOpen}
        isAdmin={isAdmin}
        isBusy={createViewMutation.isPending}
        onSubmit={(payload) => createViewMutation.mutate(payload)}
      />

      <CsvImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        companyCode={companyCode}
        companyId={companyId}
        appApiName={appApiName}
        model={model}
      />

      <KeyboardShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </div>
  );
}
