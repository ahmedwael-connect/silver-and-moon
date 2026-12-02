import type { ArchivedFilter, CatalogModel, FilterNode, ListDataResponse } from "@erp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { fetchRecordList } from "@/lib/api/data";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import {
  buildUiFilterAst,
  type PageSize,
  serializeSortEntries,
  type SortEntry,
  type UiFilterState,
} from "./list-state";

export function isStaleCatalogApiError(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  if (error.code === "MODEL_CHANGED" || error.code === "EXPAND_INVALID") {
    return true;
  }
  if (error.code === "INVALID_QUERY" && /Unknown (field|sort field)/i.test(error.message)) {
    return true;
  }
  if (
    error.code === "FILTER_INVALID" &&
    Array.isArray(error.details) &&
    error.details.some((d) => d.code === "UNKNOWN_FIELD")
  ) {
    return true;
  }
  return false;
}

export function isInlineFilterInvalidError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError && error.code === "FILTER_INVALID" && !isStaleCatalogApiError(error)
  );
}

export interface UseRecordListOptions {
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  model: CatalogModel;
  visibleColumnIds: readonly string[];
  sort: readonly SortEntry[];
  page: number;
  size: PageSize;
  q: string;
  filter: UiFilterState;
  archived?: ArchivedFilter;
  limitOverride?: number;
  extraFilterAst?: FilterNode | null;
  onStaleCatalogDetected: () => void;
}

export interface UseRecordListResult {
  data: ListDataResponse | undefined;
  isInitialLoading: boolean;
  isFetching: boolean;
  pageError: unknown;
  inlineFilterError: ApiError | null;
  refetch: () => void;
}

export function useRecordList(options: UseRecordListOptions): UseRecordListResult {
  const {
    companyCode,
    companyId,
    appApiName,
    model,
    visibleColumnIds,
    sort,
    page,
    size,
    q,
    filter,
    archived = "active",
    limitOverride,
    extraFilterAst = null,
    onStaleCatalogDetected,
  } = options;

  const queryParams = useMemo(() => {
    const fieldsSet = new Set<string>(["id", ...visibleColumnIds]);
    const fields = [...fieldsSet];

    const expand: string[] = [];
    for (const colId of visibleColumnIds) {
      const f = model.fields.find((item) => item.apiName === colId);
      if (f && f.type === "many_to_one" && f.relation?.targetReadable) {
        expand.push(f.apiName);
      }
    }

    const sortStr = serializeSortEntries(sort);
    const baseFilterAst = buildUiFilterAst(filter);
    const filterAst: FilterNode | null =
      baseFilterAst && extraFilterAst
        ? { and: [baseFilterAst, extraFilterAst] }
        : (baseFilterAst ?? extraFilterAst ?? null);
    const limit = limitOverride ?? size;
    const offset = limitOverride !== undefined ? 0 : (page - 1) * size;
    const trimmedQ = q.trim();

    return {
      fields,
      expand,
      sort: sortStr,
      filter: filterAst,
      ...(trimmedQ.length > 0 ? { q: trimmedQ } : {}),
      limit,
      offset,
      withTotal: true,
      archived,
    };
  }, [
    visibleColumnIds,
    model,
    sort,
    filter,
    q,
    size,
    page,
    archived,
    limitOverride,
    extraFilterAst,
  ]);

  const query = useQuery({
    queryKey: queryKeys.data.list(companyCode, appApiName, model.apiName, queryParams),
    queryFn: ({ signal }) =>
      fetchRecordList(
        {
          companyId,
          app: appApiName,
          model: model.apiName,
          fields: queryParams.fields,
          expand: queryParams.expand,
          sort: queryParams.sort,
          filter: queryParams.filter,
          q: queryParams.q,
          limit: queryParams.limit,
          offset: queryParams.offset,
          withTotal: true,
          archived: queryParams.archived,
        },
        signal,
      ),
    placeholderData: keepPreviousData,
  });

  // Reset lastGoodData when company or model changes so no cross-company row is ever retained
  const contextKey = `${companyCode}:${appApiName}.${model.apiName}`;
  const lastGoodRef = useRef<{ key: string; data: ListDataResponse | undefined }>({
    key: contextKey,
    data: undefined,
  });

  if (lastGoodRef.current.key !== contextKey) {
    lastGoodRef.current = { key: contextKey, data: undefined };
  }
  if (query.data) {
    lastGoodRef.current = { key: contextKey, data: query.data };
  }

  // Single-shot stale catalog recovery (refetch catalog at most once per model revision)
  const staleHandledForRevisionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!query.error || !isStaleCatalogApiError(query.error)) {
      return;
    }
    const revisionTag = `${companyCode}:${appApiName}.${model.apiName}@${model.revision}`;
    if (staleHandledForRevisionRef.current === revisionTag) {
      return;
    }
    staleHandledForRevisionRef.current = revisionTag;
    clearCatalogEtagCache();
    onStaleCatalogDetected();
  }, [query.error, companyCode, appApiName, model.apiName, model.revision, onStaleCatalogDetected]);

  const inlineFilterError = isInlineFilterInvalidError(query.error) ? query.error : null;
  const isStaleErr = isStaleCatalogApiError(query.error);
  const pageError = query.error && !inlineFilterError && !isStaleErr ? query.error : null;

  const effectiveData = query.data ?? (inlineFilterError ? lastGoodRef.current.data : undefined);

  return {
    data: effectiveData,
    isInitialLoading: query.isPending && !effectiveData,
    isFetching: query.isFetching,
    pageError,
    inlineFilterError,
    refetch: () => {
      void query.refetch();
    },
  };
}
