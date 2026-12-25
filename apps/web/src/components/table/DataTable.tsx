import {
  type CatalogField,
  type CatalogModel,
  type DataPageMeta,
  type DataRecord,
  resolveRowDecoration,
  type UiSystemColumnName,
} from "@erp/shared";
import { type ColumnDef, flexRender, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Eye } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CELL_RENDERERS, isRightAlignedFieldType } from "@/features/records/cell-renderers";
import { getDecorationClassName } from "@/features/records/decorations";
import { formatDateTime } from "@/features/records/format";
import {
  ALLOWED_PAGE_SIZES,
  isSortableColumn,
  type PageSize,
  type SortEntry,
} from "@/features/records/list-state";
import { cn } from "@/lib/utils";

export interface DataTableColumnSpec {
  id: string;
  label: string;
  field?: CatalogField;
  systemColumn?: UiSystemColumnName;
}

export interface DataTableProps {
  model: CatalogModel;
  columns: readonly DataTableColumnSpec[];
  rows: readonly DataRecord[];
  pageMeta?: DataPageMeta;
  page: number;
  size: PageSize;
  sort: readonly SortEntry[];
  isInitialLoading: boolean;
  onToggleSort: (columnId: string, shiftKey: boolean) => void;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: PageSize) => void;
  onRowActivate?: (record: DataRecord) => void;
  onPreviewRow?: (record: DataRecord) => void;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  selectedIds?: ReadonlySet<string>;
  onToggleRowSelection?: (recordId: string) => void;
  onToggleAllSelection?: (rowIds: readonly string[], checked: boolean) => void;
  density?: "comfortable" | "compact";
  focusedRowIndex?: number | null;
  companyId?: string | null;
  appApiName?: string;
  modelApiName?: string;
}

function renderSystemCell(
  record: DataRecord,
  sysCol: UiSystemColumnName,
  t: (key: string) => string,
): ReactElement {
  const raw = record[sysCol];
  if (raw === null || raw === undefined || raw === "") {
    return <span className="text-muted-foreground">{t("list.emptyCell")}</span>;
  }
  if (sysCol === "createdAt" || sysCol === "updatedAt") {
    const { localText, utcTooltip } = formatDateTime(String(raw));
    return (
      <span className="whitespace-nowrap text-sm" title={utcTooltip}>
        {localText}
      </span>
    );
  }
  const text = String(raw);
  return (
    <span className="block max-w-[200px] truncate text-sm" title={text}>
      {text}
    </span>
  );
}

const SKELETON_ROW_KEYS = ["sk-1", "sk-2", "sk-3", "sk-4", "sk-5"] as const;

export function DataTable({
  model,
  columns,
  rows,
  pageMeta,
  page,
  size,
  sort,
  isInitialLoading,
  onToggleSort,
  onPageChange,
  onPageSizeChange,
  onRowActivate,
  onPreviewRow,
  resolveTargetModel,
  selectedIds,
  onToggleRowSelection,
  onToggleAllSelection,
  density = "comfortable",
  focusedRowIndex = null,
  companyId,
  appApiName,
  modelApiName,
}: DataTableProps): ReactElement {
  const { t } = useTranslation();
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const selectableRowIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allSelected =
    selectedIds !== undefined &&
    selectableRowIds.length > 0 &&
    selectableRowIds.every((id) => selectedIds.has(id));
  const someSelected =
    selectedIds !== undefined && selectableRowIds.some((id) => selectedIds.has(id));

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected && !allSelected;
    }
  }, [someSelected, allSelected]);

  const tableColumns = useMemo<ColumnDef<DataRecord>[]>(() => {
    return columns.map((colSpec) => ({
      id: colSpec.id,
      header: () => colSpec.label,
      cell: ({ row }) => {
        const record = row.original;
        if (colSpec.field) {
          const renderer = CELL_RENDERERS[colSpec.field.type];
          return renderer({
            value: record[colSpec.field.apiName],
            field: colSpec.field,
            record,
            companyId,
            appApiName,
            modelApiName,
            resolveTargetModel,
            t,
          });
        }
        if (colSpec.systemColumn) {
          return renderSystemCell(record, colSpec.systemColumn, t);
        }
        return <span className="text-muted-foreground">{t("list.emptyCell")}</span>;
      },
    }));
  }, [columns, companyId, appApiName, modelApiName, resolveTargetModel, t]);

  const table = useReactTable({
    data: rows as DataRecord[],
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    getRowId: (row) => row.id,
  });

  const total = pageMeta?.total ?? rows.length;
  const actualOffset = pageMeta?.offset ?? (page - 1) * size;
  const from = total === 0 || rows.length === 0 ? 0 : actualOffset + 1;
  const to = total === 0 || rows.length === 0 ? 0 : actualOffset + rows.length;
  const hasPrevious = page > 1;
  const hasNext =
    pageMeta?.total !== undefined ? page * size < pageMeta.total : (pageMeta?.hasMore ?? false);

  return (
    <div className="space-y-3">
      <div
        role="region"
        aria-label={t("list.tableRegionLabel", { model: model.label })}
        tabIndex={0}
        data-testid="table-scroll-region"
        data-density={density}
        className="w-full overflow-x-auto rounded-xl border border-border bg-card shadow-xs focus:outline-none focus:ring-2 focus:ring-ring"
      >
        <table className="w-full border-collapse text-start text-sm">
          <caption className="sr-only">{t("list.tableCaption", { model: model.label })}</caption>
          <thead className="sticky top-0 z-10 border-b border-border bg-muted/85 backdrop-blur-sm">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {selectedIds !== undefined && (
                  <th scope="col" className="w-10 px-3 py-2.5 text-start">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label={t("bulk.selectAllRows")}
                      data-testid="bulk-select-all"
                      checked={allSelected}
                      disabled={selectableRowIds.length === 0}
                      onChange={(e) => onToggleAllSelection?.(selectableRowIds, e.target.checked)}
                      className="h-4 w-4 rounded border-input align-middle"
                    />
                  </th>
                )}
                {headerGroup.headers.map((header) => {
                  const colSpec = columns.find((c) => c.id === header.column.id);
                  const sortable = isSortableColumn(model, header.column.id);
                  const sortIdx = sort.findIndex((s) => s.field === header.column.id);
                  const sortEntry = sortIdx >= 0 ? sort[sortIdx] : undefined;
                  const isRight =
                    colSpec?.field !== undefined && isRightAlignedFieldType(colSpec.field.type);

                  const ariaSortValue: "ascending" | "descending" | "none" | undefined = !sortable
                    ? undefined
                    : sortEntry?.direction === "asc"
                      ? "ascending"
                      : sortEntry?.direction === "desc"
                        ? "descending"
                        : "none";

                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={ariaSortValue}
                      data-column-id={header.column.id}
                      className={cn(
                        "whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-muted-foreground",
                        isRight ? "text-end" : "text-start",
                      )}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={(e) => onToggleSort(header.column.id, e.shiftKey)}
                          data-testid={`sort-header-${header.column.id}`}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded px-1 py-0.5 font-semibold text-foreground hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring",
                            isRight && "ms-auto",
                          )}
                        >
                          <span>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                          {sortEntry?.direction === "asc" ? (
                            <ArrowUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          ) : sortEntry?.direction === "desc" ? (
                            <ArrowDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown
                              className="h-3.5 w-3.5 text-muted-foreground/70"
                              aria-hidden="true"
                            />
                          )}
                          {sort.length > 1 && sortIdx >= 0 && (
                            <span
                              className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary/15 text-[10px] font-bold text-primary"
                              data-testid={`sort-priority-${header.column.id}`}
                            >
                              {sortIdx + 1}
                            </span>
                          )}
                        </button>
                      ) : (
                        <span
                          data-testid={`header-${header.column.id}`}
                          className="inline-block px-1 py-0.5 font-semibold text-foreground"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </span>
                      )}
                    </th>
                  );
                })}
                {onPreviewRow && (
                  <th className="w-10 px-2 py-2.5 text-end">
                    <span className="sr-only">{t("preview.openRowAria")}</span>
                  </th>
                )}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border">
            {isInitialLoading && rows.length === 0
              ? SKELETON_ROW_KEYS.map((skKey) => (
                  <tr key={skKey} data-testid="table-skeleton-row">
                    {selectedIds !== undefined && (
                      <td className="w-10 px-3 py-3">
                        <div className="h-4 w-4 animate-pulse rounded bg-muted" />
                      </td>
                    )}
                    {columns.map((col) => (
                      <td key={col.id} className="px-3 py-3">
                        <div className="h-4 w-24 animate-pulse rounded bg-muted" />
                      </td>
                    ))}
                    {onPreviewRow && <td className="w-10 px-2 py-3" />}
                  </tr>
                ))
              : table.getRowModel().rows.map((row, rowIndex) => {
                  const isFocused = focusedRowIndex === rowIndex;
                  const cellPadY = density === "compact" ? "py-1.5" : "py-2.5";
                  const decorationRule = resolveRowDecoration(
                    model.viewConfig?.rowDecorations,
                    row.original,
                  );
                  return (
                    <tr
                      key={row.id}
                      tabIndex={0}
                      data-testid="record-row"
                      data-record-id={row.original.id}
                      data-archived={
                        typeof row.original.archivedAt === "string" ? "true" : undefined
                      }
                      data-focused={isFocused ? "true" : undefined}
                      data-decoration-tone={decorationRule?.tone}
                      onClick={() => onRowActivate?.(row.original)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && e.target === e.currentTarget) {
                          e.preventDefault();
                          onRowActivate?.(row.original);
                        }
                      }}
                      className={cn(
                        "cursor-pointer transition-colors hover:bg-accent/55 focus:bg-accent/70 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring",
                        isFocused && "bg-accent/65 ring-2 ring-inset ring-primary/50",
                        typeof row.original.archivedAt === "string" && "opacity-75",
                        getDecorationClassName(decorationRule),
                      )}
                    >
                      {selectedIds !== undefined && (
                        <td
                          className={cn("w-10 px-3 align-middle", cellPadY)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            aria-label={t("bulk.selectRow", { id: row.original.id })}
                            data-testid={`bulk-select-row-${row.original.id}`}
                            checked={selectedIds.has(row.original.id)}
                            onChange={() => onToggleRowSelection?.(row.original.id)}
                            className="h-4 w-4 rounded border-input align-middle"
                          />
                        </td>
                      )}
                      {row.getVisibleCells().map((cell, cellIdx) => {
                        const colSpec = columns.find((c) => c.id === cell.column.id);
                        const isRight =
                          colSpec?.field !== undefined &&
                          isRightAlignedFieldType(colSpec.field.type);
                        const isRowArchived = typeof row.original.archivedAt === "string";
                        return (
                          <td
                            key={cell.id}
                            data-column-id={cell.column.id}
                            className={cn(
                              "px-3 align-middle",
                              cellPadY,
                              isRight ? "text-end font-mono tabular-nums" : "text-start",
                            )}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            {cellIdx === 0 && isRowArchived && (
                              <Badge
                                variant="secondary"
                                data-testid="archived-row-badge"
                                className="ms-2"
                              >
                                {t("records.archivedBadge")}
                              </Badge>
                            )}
                          </td>
                        );
                      })}
                      {onPreviewRow && (
                        <td
                          className={cn("w-10 px-2 text-end align-middle", cellPadY)}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            aria-label={t("preview.openRowAria")}
                            data-testid={`row-preview-btn-${row.original.id}`}
                            onClick={() => onPreviewRow(row.original)}
                            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground" data-testid="pagination-summary">
          {from === 0 ? t("list.showingZero") : t("list.showingRange", { from, to, total })}
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label htmlFor="page-size-select" className="text-xs text-muted-foreground">
              {t("list.rowsPerPage")}
            </label>
            <select
              id="page-size-select"
              data-testid="page-size-select"
              value={size}
              onChange={(e) => onPageSizeChange(Number(e.target.value) as PageSize)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {ALLOWED_PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasPrevious}
              onClick={() => onPageChange(page - 1)}
              data-testid="page-prev-btn"
            >
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              <span>{t("list.previousPage")}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!hasNext}
              onClick={() => onPageChange(page + 1)}
              data-testid="page-next-btn"
            >
              <span>{t("list.nextPage")}</span>
              <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
