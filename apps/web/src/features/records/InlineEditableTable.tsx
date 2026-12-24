import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
  isFormulaField,
  isSequenceFieldReadonly,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Archive, Check, ExternalLink, Lock, RotateCcw, Save } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactElement,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import type { DataTableColumnSpec } from "@/components/table/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CELL_RENDERERS, isRightAlignedFieldType } from "@/features/records/cell-renderers";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import { isRecordStateLocked } from "@/features/records/workflow-helpers";
import { updateRecord } from "@/lib/api/data";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const INLINE_EDITABLE_TYPES = new Set<CatalogField["type"]>([
  "text",
  "number",
  "decimal",
  "boolean",
  "date",
  "select",
]);

export interface InlineEditableTableProps {
  model: CatalogModel;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  userRoles: readonly string[];
  columns: readonly DataTableColumnSpec[];
  rows: readonly DataRecord[];
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  onSaved?: () => void;
}

interface ActiveCellCoord {
  recordId: string;
  fieldApiName: string;
}

/**
 * Returns whether a specific cell can be edited inline in Spreadsheet Edit Grid mode.
 */
export function isInlineCellEditable(
  model: Pick<CatalogModel, "permissions" | "workflow">,
  field: CatalogField | undefined,
  record: DataRecord,
  userRoles: readonly string[],
): boolean {
  if (!field) {
    return false;
  }
  if (!INLINE_EDITABLE_TYPES.has(field.type)) {
    return false;
  }
  if (!model.permissions.update) {
    return false;
  }
  if (record.archivedAt) {
    return false;
  }
  if (isRecordStateLocked(model.workflow, record)) {
    return false;
  }
  if (model.workflow && model.workflow.fieldApiName === field.apiName) {
    return false;
  }
  if (field.readonly || isFormulaField(field) || isSequenceFieldReadonly(field)) {
    return false;
  }
  const isAdmin = userRoles.includes("admin");
  if (!isAdmin && Array.isArray(field.writableRoles) && field.writableRoles.length > 0) {
    const allowed = field.writableRoles.some((role) => userRoles.includes(role));
    if (!allowed) {
      return false;
    }
  }
  return true;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  const normA = a === undefined || a === "" ? null : a;
  const normB = b === undefined || b === "" ? null : b;
  return Object.is(normA, normB);
}

function toInputString(value: unknown, fieldType: CatalogField["type"]): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (fieldType === "date" && typeof value === "string") {
    return value.slice(0, 10);
  }
  return String(value);
}

function parseInputValue(raw: string, fieldType: CatalogField["type"]): unknown {
  if (raw === "") {
    return null;
  }
  if (fieldType === "number") {
    const num = Number(raw);
    return Number.isFinite(num) ? Math.trunc(num) : null;
  }
  return raw;
}

export function InlineEditableTable({
  model,
  companyCode,
  companyId,
  appApiName,
  userRoles,
  columns,
  rows,
  resolveTargetModel,
  onSaved,
}: InlineEditableTableProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [edits, setEdits] = useState<Record<string, Record<string, unknown>>>({});
  const editUpdatedAtRef = useRef<Map<string, string | null>>(new Map());
  const [activeCell, setActiveCell] = useState<ActiveCellCoord | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const tableRef = useRef<HTMLTableElement | null>(null);

  const dirtyCellCount = useMemo(() => {
    let count = 0;
    for (const rowPatch of Object.values(edits)) {
      count += Object.keys(rowPatch).length;
    }
    return count;
  }, [edits]);

  const editableCoords = useMemo<ActiveCellCoord[]>(() => {
    const list: ActiveCellCoord[] = [];
    for (const row of rows) {
      for (const col of columns) {
        if (isInlineCellEditable(model, col.field, row, userRoles) && col.field) {
          list.push({ recordId: row.id, fieldApiName: col.field.apiName });
        }
      }
    }
    return list;
  }, [rows, columns, model, userRoles]);

  const setCellValue = useCallback(
    (record: DataRecord, fieldApiName: string, nextValue: unknown) => {
      const originalValue = record[fieldApiName];
      setEdits((prev) => {
        const existingRow = prev[record.id] ?? {};
        const nextRow: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(existingRow)) {
          if (k !== fieldApiName) {
            nextRow[k] = v;
          }
        }
        if (!valuesEqual(nextValue, originalValue)) {
          nextRow[fieldApiName] = nextValue;
        }
        const next: Record<string, Record<string, unknown>> = {};
        for (const [rowId, patch] of Object.entries(prev)) {
          if (rowId !== record.id) {
            next[rowId] = patch;
          }
        }
        if (Object.keys(nextRow).length > 0) {
          next[record.id] = nextRow;
          if (!editUpdatedAtRef.current.has(record.id)) {
            editUpdatedAtRef.current.set(record.id, record.updatedAt ?? null);
          }
        } else {
          editUpdatedAtRef.current.delete(record.id);
        }
        return next;
      });
      setRowErrors((prev) => {
        if (!(record.id in prev)) return prev;
        const next: Record<string, string> = {};
        for (const [rowId, msg] of Object.entries(prev)) {
          if (rowId !== record.id) {
            next[rowId] = msg;
          }
        }
        return next;
      });
    },
    [],
  );

  const moveFocus = useCallback(
    (current: ActiveCellCoord, direction: "next" | "prev" | "down") => {
      const idx = editableCoords.findIndex(
        (c) => c.recordId === current.recordId && c.fieldApiName === current.fieldApiName,
      );
      if (idx === -1) {
        setActiveCell(null);
        return;
      }
      if (direction === "down") {
        const rowIdx = rows.findIndex((r) => r.id === current.recordId);
        for (let r = rowIdx + 1; r < rows.length; r += 1) {
          const candidateRow = rows[r];
          if (!candidateRow) continue;
          const match = editableCoords.find(
            (c) => c.recordId === candidateRow.id && c.fieldApiName === current.fieldApiName,
          );
          if (match) {
            setActiveCell(match);
            return;
          }
        }
        setActiveCell(null);
        return;
      }
      const nextIdx = direction === "next" ? idx + 1 : idx - 1;
      const target = editableCoords[nextIdx];
      setActiveCell(target ?? null);
    },
    [editableCoords, rows],
  );

  function handleInputKeyDown(
    e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    coord: ActiveCellCoord,
  ): void {
    if (e.key === "Tab") {
      e.preventDefault();
      moveFocus(coord, e.shiftKey ? "prev" : "next");
    } else if (e.key === "Enter") {
      e.preventDefault();
      moveFocus(coord, "down");
    } else if (e.key === "Escape") {
      e.preventDefault();
      setActiveCell(null);
    }
  }

  function handleDiscard(): void {
    setEdits({});
    editUpdatedAtRef.current.clear();
    setRowErrors({});
    setActiveCell(null);
  }

  async function handleSaveAll(): Promise<void> {
    const dirtyEntries = Object.entries(edits).filter(([, patch]) => Object.keys(patch).length > 0);
    if (dirtyEntries.length === 0) {
      return;
    }

    setIsSaving(true);
    setActiveCell(null);
    let savedCount = 0;
    const failedErrors: Record<string, string> = {};
    const remainingEdits: Record<string, Record<string, unknown>> = {};

    const nextUpdatedAt = new Map<string, string | null>();

    for (const [recordId, patch] of dirtyEntries) {
      const record = rows.find((r) => r.id === recordId);
      const ifMatch = record?.updatedAt ?? editUpdatedAtRef.current.get(recordId) ?? null;
      try {
        await updateRecord({
          companyId,
          app: appApiName,
          model: model.apiName,
          id: recordId,
          payload: patch,
          ...(ifMatch ? { ifMatch } : {}),
        });
        savedCount += 1;
      } catch (err) {
        failedErrors[recordId] = getErrorMessage(t, err);
        remainingEdits[recordId] = patch;
        nextUpdatedAt.set(recordId, ifMatch);
      }
    }

    editUpdatedAtRef.current = nextUpdatedAt;
    setEdits(remainingEdits);
    setRowErrors(failedErrors);
    setIsSaving(false);

    if (savedCount > 0) {
      await queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      onSaved?.();
    }

    const failedCount = Object.keys(failedErrors).length;
    if (failedCount === 0 && savedCount > 0) {
      toast.success(t("grid.saveSuccess", { count: savedCount }));
    } else if (failedCount > 0 && savedCount > 0) {
      toast.error(t("grid.savePartialError", { saved: savedCount, failed: failedCount }));
    } else if (failedCount > 0) {
      toast.error(t("grid.saveError"));
    }
  }

  return (
    <div className="space-y-3" data-testid="inline-edit-grid">
      <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-xs">
        <table
          ref={tableRef}
          aria-label={t("grid.tableLabel")}
          className="w-full border-collapse text-sm"
        >
          <thead>
            <tr className="border-b border-border bg-muted/50">
              <th
                scope="col"
                className="w-10 px-2.5 py-2 text-start text-xs font-semibold text-muted-foreground"
              >
                <span className="sr-only">{t("grid.readOnlyCell")}</span>
              </th>
              {columns.map((col) => {
                const alignEnd = col.field ? isRightAlignedFieldType(col.field.type) : false;
                return (
                  <th
                    key={col.id}
                    scope="col"
                    className={cn(
                      "whitespace-nowrap border-s border-border/60 px-3 py-2 text-xs font-semibold text-muted-foreground",
                      alignEnd ? "text-end" : "text-start",
                    )}
                  >
                    {col.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((record) => {
              const isArchived = Boolean(record.archivedAt);
              const isLocked = isRecordStateLocked(model.workflow, record);
              const rowPatch = edits[record.id];
              const rowError = rowErrors[record.id];
              const label = getRecordDisplayLabel(record, model);

              return (
                <tr
                  key={record.id}
                  data-testid={`grid-row-${record.id}`}
                  className={cn(
                    "border-b border-border last:border-b-0",
                    rowError && "bg-destructive/5",
                    isArchived && "bg-muted/20",
                  )}
                >
                  <td className="px-2.5 py-1.5 text-center align-middle">
                    {rowError ? (
                      <span title={rowError} className="inline-flex text-destructive">
                        <AlertCircle className="h-3.5 w-3.5" aria-label={rowError} />
                      </span>
                    ) : isArchived ? (
                      <span
                        title={t("records.archivedBadge")}
                        className="inline-flex text-muted-foreground"
                      >
                        <Archive className="h-3.5 w-3.5" aria-label={t("records.archivedBadge")} />
                      </span>
                    ) : isLocked ? (
                      <span
                        title={t("workflows.lockedBadge")}
                        className="inline-flex text-muted-foreground"
                      >
                        <Lock className="h-3.5 w-3.5" aria-label={t("workflows.lockedBadge")} />
                      </span>
                    ) : (
                      <Link
                        to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${record.id}`}
                        aria-label={label}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-xs text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </td>

                  {columns.map((col) => {
                    const field = col.field;
                    const editable = isInlineCellEditable(model, field, record, userRoles);
                    const isDirty = Boolean(field && rowPatch && field.apiName in rowPatch);
                    const effectiveValue =
                      field && isDirty && rowPatch ? rowPatch[field.apiName] : record[col.id];
                    const isActive =
                      field !== undefined &&
                      activeCell?.recordId === record.id &&
                      activeCell.fieldApiName === field.apiName;
                    const alignEnd = field ? isRightAlignedFieldType(field.type) : false;

                    if (!editable || !field) {
                      const Renderer = field ? CELL_RENDERERS[field.type] : undefined;
                      return (
                        <td
                          key={col.id}
                          data-testid={`grid-cell-${record.id}-${col.id}`}
                          data-readonly="true"
                          className={cn(
                            "border-s border-border/60 bg-muted/15 px-3 py-1.5 align-middle text-muted-foreground",
                            alignEnd ? "text-end" : "text-start",
                          )}
                        >
                          {Renderer && field ? (
                            <Renderer
                              value={record[field.apiName]}
                              field={field}
                              record={record}
                              companyId={companyId}
                              appApiName={appApiName}
                              modelApiName={model.apiName}
                              resolveTargetModel={resolveTargetModel}
                              t={t}
                            />
                          ) : (
                            <span className="truncate text-xs">
                              {effectiveValue !== null && effectiveValue !== undefined
                                ? String(effectiveValue)
                                : t("list.emptyCell")}
                            </span>
                          )}
                        </td>
                      );
                    }

                    const coord: ActiveCellCoord = {
                      recordId: record.id,
                      fieldApiName: field.apiName,
                    };

                    return (
                      <td
                        key={col.id}
                        data-testid={`grid-cell-${record.id}-${field.apiName}`}
                        data-dirty={isDirty ? "true" : "false"}
                        data-readonly="false"
                        onClick={() => {
                          if (!isActive) {
                            setActiveCell(coord);
                          }
                        }}
                        className={cn(
                          "cursor-text border-s border-border/60 p-0 align-middle transition-colors",
                          isDirty && "bg-primary/10 ring-1 ring-inset ring-primary/40",
                          isActive && "ring-2 ring-inset ring-primary",
                        )}
                      >
                        {isActive ? (
                          field.type === "boolean" ? (
                            <label className="flex h-9 w-full cursor-pointer items-center justify-center px-2">
                              <input
                                type="checkbox"
                                autoFocus
                                data-testid={`grid-input-${record.id}-${field.apiName}`}
                                aria-label={`${label} — ${field.label}`}
                                checked={Boolean(effectiveValue)}
                                onChange={(e) =>
                                  setCellValue(record, field.apiName, e.target.checked)
                                }
                                onKeyDown={(e) => handleInputKeyDown(e, coord)}
                                className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                              />
                            </label>
                          ) : field.type === "select" ? (
                            <select
                              autoFocus
                              data-testid={`grid-input-${record.id}-${field.apiName}`}
                              aria-label={`${label} — ${field.label}`}
                              value={typeof effectiveValue === "string" ? effectiveValue : ""}
                              onChange={(e) =>
                                setCellValue(
                                  record,
                                  field.apiName,
                                  e.target.value === "" ? null : e.target.value,
                                )
                              }
                              onKeyDown={(e) => handleInputKeyDown(e, coord)}
                              className="h-9 w-full bg-background px-2 text-sm text-foreground focus:outline-none"
                            >
                              <option value="">{t("grid.emptyOption")}</option>
                              {extractSelectOptions(field.config).map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={
                                field.type === "date"
                                  ? "date"
                                  : field.type === "number" || field.type === "decimal"
                                    ? "number"
                                    : "text"
                              }
                              step={field.type === "decimal" ? "any" : undefined}
                              autoFocus
                              data-testid={`grid-input-${record.id}-${field.apiName}`}
                              aria-label={`${label} — ${field.label}`}
                              value={toInputString(effectiveValue, field.type)}
                              onChange={(e) =>
                                setCellValue(
                                  record,
                                  field.apiName,
                                  parseInputValue(e.target.value, field.type),
                                )
                              }
                              onKeyDown={(e) => handleInputKeyDown(e, coord)}
                              className={cn(
                                "h-9 w-full bg-background px-2.5 text-sm text-foreground focus:outline-none",
                                alignEnd && "text-end font-mono tabular-nums",
                              )}
                            />
                          )
                        ) : (
                          <div
                            className={cn(
                              "flex h-9 w-full items-center px-3",
                              alignEnd && "justify-end font-mono tabular-nums",
                              field.type === "boolean" && "justify-center",
                            )}
                          >
                            {field.type === "boolean" ? (
                              effectiveValue ? (
                                <Check
                                  className="h-4 w-4 text-primary"
                                  aria-label={t("grid.booleanTrue")}
                                />
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  {t("grid.booleanFalse")}
                                </span>
                              )
                            ) : field.type === "select" ? (
                              typeof effectiveValue === "string" && effectiveValue.length > 0 ? (
                                <Badge variant="secondary" className="text-xs">
                                  {extractSelectOptions(field.config).find(
                                    (o) => o.value === effectiveValue,
                                  )?.label ?? effectiveValue}
                                </Badge>
                              ) : (
                                <span className="text-muted-foreground">{t("list.emptyCell")}</span>
                              )
                            ) : (
                              <span className="truncate text-foreground">
                                {effectiveValue !== null &&
                                effectiveValue !== undefined &&
                                effectiveValue !== ""
                                  ? String(effectiveValue)
                                  : t("list.emptyCell")}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {Object.keys(rowErrors).length > 0 && (
        <div
          role="alert"
          data-testid="grid-error-banner"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {Object.entries(rowErrors).map(([rowId, msg]) => (
            <div key={rowId}>{msg}</div>
          ))}
        </div>
      )}

      {dirtyCellCount > 0 && (
        <div
          role="region"
          aria-label={t("grid.unsavedChanges", { count: dirtyCellCount })}
          data-testid="grid-batch-footer"
          className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/30 bg-card/95 px-4 py-2.5 shadow-md backdrop-blur-xs"
        >
          <span className="text-sm font-medium text-foreground tabular-nums">
            {t("grid.unsavedChanges", { count: dirtyCellCount })}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              data-testid="grid-discard-btn"
              onClick={handleDiscard}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("grid.discard")}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSaving}
              data-testid="grid-save-all-btn"
              onClick={() => void handleSaveAll()}
              className="gap-1.5"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isSaving ? t("grid.saving") : t("grid.saveAll")}</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
