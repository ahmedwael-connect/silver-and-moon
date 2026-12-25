import {
  type CatalogField,
  type CatalogModel,
  type CatalogWorkflowTransition,
  type DataRecord,
  extractSelectOptions,
  type KanbanViewConfig,
  resolveRowDecoration,
  type RowDecorationRule,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, Lock, MoreHorizontal, Plus } from "lucide-react";
import {
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { executeUiEffects } from "@/features/actions/effect-runner";
import { CELL_RENDERERS } from "@/features/records/cell-renderers";
import { getDecorationClassName } from "@/features/records/decorations";
import { getDisplayField, getRecordDisplayLabel } from "@/features/records/display-field";
import { getFieldWidget } from "@/features/records/form-layout-helpers";
import {
  getCurrencySymbol,
  getSelectOptionColorClass,
  getSelectOptionDotClass,
} from "@/features/records/select-colors";
import {
  computeKanbanColumnSubtotal,
  getEligibleKanbanSubtotalFields,
  groupRecordsForKanban,
  type KanbanMoveBlockedReason,
  resolveKanbanCardMove,
} from "@/features/records/views-helpers";
import { isRecordStateLocked } from "@/features/records/workflow-helpers";
import { getFieldFileUrl } from "@/lib/api/attachments";
import { createRecord, updateRecord } from "@/lib/api/data";
import { executeWorkflowTransition } from "@/lib/api/workflows";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const POINTER_DRAG_THRESHOLD_PX = 6;
const SUBTOTAL_NONE_VALUE = "__none__";

export interface KanbanBoardViewProps {
  model: CatalogModel;
  records: readonly DataRecord[];
  groupByField: CatalogField;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
  rowDecorations?: readonly RowDecorationRule[];
  kanbanConfig?: KanbanViewConfig;
}

interface PendingConfirm {
  record: DataRecord;
  transition: CatalogWorkflowTransition;
  title: string;
  message: string;
}

interface PointerDragState {
  recordId: string;
  pointerId: number;
  startX: number;
  startY: number;
  active: boolean;
}

function getBlockedToastMessage(
  reason: KanbanMoveBlockedReason,
  t: (key: string) => string,
): string {
  switch (reason) {
    case "archived":
      return t("views.moveBlockedArchived");
    case "no_permission":
      return t("views.moveBlockedPermission");
    case "no_transition":
      return t("views.moveBlockedTransition");
    case "state_locked":
      return t("views.moveBlockedLocked");
  }
}

function showEffectToast(
  message: string,
  variant?: "info" | "success" | "warning" | "error",
): void {
  switch (variant) {
    case "success":
      toast.success(message);
      break;
    case "warning":
      toast.warning(message);
      break;
    case "error":
      toast.error(message);
      break;
    case "info":
      toast.info(message);
      break;
    default:
      toast(message);
      break;
  }
}

function formatSubtotalValue(
  amount: number,
  field: CatalogField,
  locale: string,
  t: (key: string) => string,
): string {
  const widget = getFieldWidget(field);
  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: field.type === "decimal" ? 2 : 0,
    maximumFractionDigits: field.type === "decimal" ? 2 : 0,
  }).format(amount);
  if (widget === "currency") {
    const currencyCode =
      typeof field.config.currencyCode === "string" ? field.config.currencyCode : undefined;
    const symbol = getCurrencySymbol(currencyCode, t("widgets.currency.symbol"));
    return `${symbol} ${formatted}`;
  }
  return formatted;
}

function findColumnAtPoint(clientX: number, clientY: number): string | null {
  if (typeof document.elementFromPoint === "function") {
    const el = document.elementFromPoint(clientX, clientY);
    const colEl = el?.closest("[data-kanban-col]");
    if (colEl) {
      return colEl.getAttribute("data-kanban-col");
    }
  }
  return null;
}

export function KanbanBoardView({
  model,
  records,
  groupByField,
  companyCode,
  companyId,
  appApiName,
  resolveTargetModel,
  rowDecorations,
  kanbanConfig,
}: KanbanBoardViewProps): ReactElement {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-US";
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const effectiveRowDecorations = rowDecorations ?? model.viewConfig?.rowDecorations;
  const effectiveKanbanConfig = kanbanConfig ?? model.viewConfig?.kanban;

  const subtotalFields = useMemo(() => getEligibleKanbanSubtotalFields(model), [model]);
  const [selectedSubtotalApiName, setSelectedSubtotalApiName] = useState<string>(() => {
    const cfgSubtotal = effectiveKanbanConfig?.subtotalField;
    if (cfgSubtotal && subtotalFields.some((f) => f.apiName === cfgSubtotal)) {
      return cfgSubtotal;
    }
    return subtotalFields[0]?.apiName ?? SUBTOTAL_NONE_VALUE;
  });

  const activeSubtotalField = useMemo(() => {
    if (selectedSubtotalApiName === SUBTOTAL_NONE_VALUE) {
      return null;
    }
    return subtotalFields.find((f) => f.apiName === selectedSubtotalApiName) ?? null;
  }, [subtotalFields, selectedSubtotalApiName]);

  const [movingRecordId, setMovingRecordId] = useState<string | null>(null);
  const [draggedRecordId, setDraggedRecordId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [quickAddCol, setQuickAddCol] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const pointerDragRef = useRef<PointerDragState | null>(null);

  const columns = useMemo(
    () => groupRecordsForKanban(records, groupByField),
    [records, groupByField],
  );

  const groupOptionsMap = useMemo(() => {
    const opts = extractSelectOptions(groupByField.config);
    return new Map(opts.map((o) => [o.value, o]));
  }, [groupByField.config]);

  const displayField = useMemo(() => getDisplayField(model), [model]);
  const cardTitleField = useMemo(() => {
    const apiName = effectiveKanbanConfig?.cardTitleField;
    if (!apiName) return null;
    return model.fields.find((f) => f.apiName === apiName) ?? null;
  }, [effectiveKanbanConfig?.cardTitleField, model.fields]);
  const cardSubtitleField = useMemo(() => {
    const apiName = effectiveKanbanConfig?.cardSubtitleField;
    if (!apiName) return null;
    return model.fields.find((f) => f.apiName === apiName) ?? null;
  }, [effectiveKanbanConfig?.cardSubtitleField, model.fields]);
  const firstImageField = useMemo(
    () => model.fields.find((f) => f.type === "image") ?? null,
    [model.fields],
  );

  const summaryFields = useMemo(() => {
    const configured = effectiveKanbanConfig?.cardFields;
    if (configured && configured.length > 0) {
      const byApiName = new Map(model.fields.map((f) => [f.apiName, f]));
      return configured
        .map((apiName) => byApiName.get(apiName))
        .filter((f): f is CatalogField => f !== undefined);
    }
    return model.fields
      .filter(
        (f) =>
          f.apiName !== displayField?.apiName &&
          f.apiName !== groupByField.apiName &&
          f.apiName !== firstImageField?.apiName,
      )
      .slice()
      .sort((a, b) =>
        a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
      )
      .slice(0, 3);
  }, [
    effectiveKanbanConfig?.cardFields,
    model.fields,
    displayField,
    groupByField.apiName,
    firstImageField,
  ]);

  const targetColumns = useMemo(() => columns.filter((c) => !c.isUnassigned), [columns]);

  async function invalidateLists(): Promise<void> {
    await queryClient.invalidateQueries({
      queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
    });
  }

  async function handleMoveCard(
    record: DataRecord,
    targetValue: string,
    confirmed?: boolean,
  ): Promise<void> {
    const resolution = resolveKanbanCardMove(model, record, groupByField.apiName, targetValue);
    if (resolution.kind === "noop") {
      return;
    }
    if (resolution.kind === "blocked") {
      toast.error(getBlockedToastMessage(resolution.reason, t));
      return;
    }

    setMovingRecordId(record.id);
    try {
      if (resolution.kind === "transition") {
        const res = await executeWorkflowTransition({
          companyId,
          app: appApiName,
          model: model.apiName,
          id: record.id,
          transitionName: resolution.transition.name,
          ...(confirmed !== undefined ? { confirmed } : {}),
          ...(record.updatedAt ? { ifMatch: `"${record.updatedAt}"` } : {}),
        });

        const hasConfirmEffect = res.uiEffects.some((e) => e.type === "confirm");
        await executeUiEffects(res.uiEffects, {
          navigate: (path) => {
            navigate(path);
          },
          toast: showEffectToast,
          onRefresh: invalidateLists,
          onConfirm: (title, message) => {
            setPendingConfirm({
              record,
              transition: resolution.transition,
              title,
              message,
            });
          },
        });

        if (!hasConfirmEffect) {
          await invalidateLists();
          if (res.uiEffects.every((e) => e.type !== "toast")) {
            toast.success(t("workflows.transitionSuccess", { label: resolution.transition.label }));
          }
        }
      } else {
        await updateRecord({
          companyId,
          app: appApiName,
          model: model.apiName,
          id: record.id,
          payload: { [groupByField.apiName]: targetValue },
          ...(record.updatedAt ? { ifMatch: record.updatedAt } : {}),
        });
        await invalidateLists();
        toast.success(t("views.moveSuccess"));
      }
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setMovingRecordId(null);
    }
  }

  function canQuickAddInColumn(colValue: string, isUnassigned: boolean): boolean {
    if (!model.permissions.create || isUnassigned) {
      return false;
    }
    if (model.workflow && model.workflow.fieldApiName === groupByField.apiName) {
      return colValue === model.workflow.initialState;
    }
    return true;
  }

  async function handleQuickAddSubmit(colValue: string): Promise<void> {
    const trimmed = quickAddTitle.trim();
    if (displayField && displayField.required && trimmed.length === 0) {
      return;
    }
    setIsCreating(true);
    try {
      const payload: Record<string, unknown> = {
        [groupByField.apiName]: colValue,
      };
      if (displayField && trimmed.length > 0) {
        payload[displayField.apiName] = trimmed;
      }
      await createRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        payload,
      });
      await invalidateLists();
      setQuickAddTitle("");
      setQuickAddCol(null);
      toast.success(t("views.quickAddSuccess"));
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setIsCreating(false);
    }
  }

  function handleDragStart(e: DragEvent<HTMLDivElement>, recordId: string): void {
    setDraggedRecordId(recordId);
    e.dataTransfer.setData("text/plain", recordId);
    e.dataTransfer.effectAllowed = "move";
  }

  function handleDragOver(
    e: DragEvent<HTMLDivElement>,
    colValue: string,
    isUnassigned: boolean,
  ): void {
    if (isUnassigned) {
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverCol !== colValue) {
      setDragOverCol(colValue);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>, colValue: string, isUnassigned: boolean): void {
    e.preventDefault();
    setDragOverCol(null);
    if (isUnassigned) {
      return;
    }
    const droppedId = e.dataTransfer.getData("text/plain") || draggedRecordId;
    setDraggedRecordId(null);
    if (!droppedId) {
      return;
    }
    const record = records.find((r) => r.id === droppedId);
    if (!record) {
      return;
    }
    void handleMoveCard(record, colValue);
  }

  function handlePointerDown(
    e: ReactPointerEvent<HTMLDivElement>,
    recordId: string,
    canDrag: boolean,
  ): void {
    if (!canDrag) {
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest("a, button, input, select, textarea, [role='menuitem']")) {
      return;
    }
    pointerDragRef.current = {
      recordId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>): void {
    const state = pointerDragRef.current;
    if (!state || state.pointerId !== e.pointerId) {
      return;
    }
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.active && Math.hypot(dx, dy) < POINTER_DRAG_THRESHOLD_PX) {
      return;
    }
    if (!state.active) {
      state.active = true;
      setDraggedRecordId(state.recordId);
    }
    const hitCol = findColumnAtPoint(e.clientX, e.clientY);
    if (hitCol !== dragOverCol) {
      setDragOverCol(hitCol);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>): void {
    const state = pointerDragRef.current;
    pointerDragRef.current = null;
    if (!state || state.pointerId !== e.pointerId || !state.active) {
      return;
    }
    const hitCol = findColumnAtPoint(e.clientX, e.clientY);
    setDraggedRecordId(null);
    setDragOverCol(null);
    if (!hitCol) {
      return;
    }
    const record = records.find((r) => r.id === state.recordId);
    if (!record) {
      return;
    }
    void handleMoveCard(record, hitCol);
  }

  function handlePointerCancel(): void {
    pointerDragRef.current = null;
    setDraggedRecordId(null);
    setDragOverCol(null);
  }

  return (
    <div className="space-y-3">
      {subtotalFields.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <label
            htmlFor="kanban-subtotal-select"
            className="text-xs font-medium text-muted-foreground"
          >
            {t("views.subtotalLabel")}
          </label>
          <select
            id="kanban-subtotal-select"
            data-testid="kanban-subtotal-select"
            value={selectedSubtotalApiName}
            onChange={(e) => setSelectedSubtotalApiName(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            <option value={SUBTOTAL_NONE_VALUE}>{t("views.subtotalNone")}</option>
            {subtotalFields.map((sf) => (
              <option key={sf.apiName} value={sf.apiName}>
                {sf.label}
              </option>
            ))}
          </select>
        </div>
      )}

      <div
        className="flex gap-4 overflow-x-auto pb-3"
        data-testid="kanban-board"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        {columns.map((col) => {
          const isDropTarget = dragOverCol === col.value && !col.isUnassigned;
          const colOption = col.isUnassigned ? undefined : groupOptionsMap.get(col.value);
          const subtotal = activeSubtotalField
            ? computeKanbanColumnSubtotal(col.records, activeSubtotalField)
            : null;
          const allowQuickAdd = canQuickAddInColumn(col.value, col.isUnassigned);

          return (
            <div
              key={col.value}
              data-testid={`kanban-column-${col.value}`}
              data-kanban-col={col.isUnassigned ? undefined : col.value}
              onDragOver={(e) => handleDragOver(e, col.value, col.isUnassigned)}
              onDragLeave={() => {
                if (dragOverCol === col.value) {
                  setDragOverCol(null);
                }
              }}
              onDrop={(e) => handleDrop(e, col.value, col.isUnassigned)}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-xl border border-border/80 bg-muted/40 p-3 transition-colors",
                isDropTarget && "border-primary bg-accent/40 ring-2 ring-primary/30",
              )}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  {!col.isUnassigned && (
                    <span
                      className={cn(
                        "h-2.5 w-2.5 shrink-0 rounded-full",
                        getSelectOptionDotClass(colOption?.color),
                      )}
                      aria-hidden="true"
                    />
                  )}
                  <h2 className="truncate text-sm font-semibold text-foreground">
                    {col.isUnassigned ? t("views.unassigned") : col.label}
                  </h2>
                  <Badge variant="secondary" className="shrink-0 tabular-nums">
                    {col.records.length}
                  </Badge>
                </div>

                {activeSubtotalField && subtotal !== null && (
                  <span
                    data-testid={`kanban-subtotal-${col.value}`}
                    className="shrink-0 text-end font-mono text-xs font-semibold text-foreground tabular-nums"
                  >
                    {formatSubtotalValue(subtotal, activeSubtotalField, locale, t)}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-2.5">
                {col.records.map((record) => {
                  const isArchived = Boolean(record.archivedAt);
                  const isLocked = isRecordStateLocked(model.workflow, record);
                  const canDrag =
                    !isArchived && model.permissions.update && movingRecordId !== record.id;
                  const customTitleRaw = cardTitleField ? record[cardTitleField.apiName] : null;
                  const title =
                    customTitleRaw !== null &&
                    customTitleRaw !== undefined &&
                    String(customTitleRaw).trim().length > 0
                      ? String(customTitleRaw)
                      : getRecordDisplayLabel(record, model);
                  const subtitleRaw = cardSubtitleField ? record[cardSubtitleField.apiName] : null;
                  const subtitle =
                    subtitleRaw !== null &&
                    subtitleRaw !== undefined &&
                    String(subtitleRaw).trim().length > 0
                      ? String(subtitleRaw)
                      : null;
                  const decorationRule = resolveRowDecoration(effectiveRowDecorations, record);
                  const imageAttachmentId =
                    firstImageField && typeof record[firstImageField.apiName] === "string"
                      ? (record[firstImageField.apiName] as string)
                      : null;
                  const imageSrc =
                    imageAttachmentId && imageAttachmentId.length > 0
                      ? getFieldFileUrl({
                          companyId,
                          app: appApiName,
                          model: model.apiName,
                          attachmentId: imageAttachmentId,
                          inline: true,
                        })
                      : null;

                  const validMoves = targetColumns.filter((targetCol) => {
                    const res = resolveKanbanCardMove(
                      model,
                      record,
                      groupByField.apiName,
                      targetCol.value,
                    );
                    return res.kind === "transition" || res.kind === "patch";
                  });

                  const badgeField = model.fields.find(
                    (f) => f.type === "select" && f.apiName !== groupByField.apiName,
                  );
                  const badgeRawVal =
                    badgeField && typeof record[badgeField.apiName] === "string"
                      ? (record[badgeField.apiName] as string)
                      : null;
                  const badgeOpt =
                    badgeField && badgeRawVal
                      ? extractSelectOptions(badgeField.config).find((o) => o.value === badgeRawVal)
                      : undefined;

                  return (
                    <div
                      key={record.id}
                      data-testid={`kanban-card-${record.id}`}
                      data-decoration-tone={decorationRule?.tone}
                      draggable={canDrag}
                      onDragStart={(e) => handleDragStart(e, record.id)}
                      onDragEnd={() => {
                        setDraggedRecordId(null);
                        setDragOverCol(null);
                      }}
                      onPointerDown={(e) => handlePointerDown(e, record.id, canDrag)}
                      className={cn(
                        "touch-none rounded-lg border border-border bg-card p-3 text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:shadow-sm",
                        canDrag && "cursor-grab active:cursor-grabbing",
                        draggedRecordId === record.id && "opacity-70 ring-2 ring-primary/40",
                        movingRecordId === record.id && "opacity-60",
                        getDecorationClassName(decorationRule),
                      )}
                    >
                      {imageSrc && firstImageField && (
                        <img
                          src={imageSrc}
                          alt={title}
                          className="mb-2.5 h-28 w-full rounded-md border border-border/60 object-cover"
                        />
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${record.id}`}
                            className="line-clamp-2 rounded text-start text-sm font-medium text-foreground hover:underline focus:outline-none focus:ring-2 focus:ring-ring"
                          >
                            {title}
                          </Link>
                          {subtitle && (
                            <p className="mt-0.5 truncate text-start text-xs text-muted-foreground">
                              {subtitle}
                            </p>
                          )}
                        </div>

                        {validMoves.length > 0 && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={movingRecordId === record.id}
                                aria-label={`${t("views.moveTo")} ${title}`}
                                data-testid={`kanban-move-btn-${record.id}`}
                                className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {validMoves.map((targetCol) => (
                                <DropdownMenuItem
                                  key={targetCol.value}
                                  data-testid={`kanban-move-option-${record.id}-${targetCol.value}`}
                                  onSelect={() => void handleMoveCard(record, targetCol.value)}
                                >
                                  <span>{targetCol.label}</span>
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>

                      {(isArchived || isLocked || badgeOpt) && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {badgeOpt && (
                            <span
                              className={cn(
                                "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                getSelectOptionColorClass(badgeOpt.color, "badge"),
                              )}
                            >
                              {badgeOpt.label}
                            </span>
                          )}
                          {isArchived && (
                            <Badge variant="outline" className="gap-1 text-[11px]">
                              <Archive className="h-3 w-3" aria-hidden="true" />
                              <span>{t("records.archivedBadge")}</span>
                            </Badge>
                          )}
                          {isLocked && (
                            <Badge variant="outline" className="gap-1 text-[11px]">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              <span>{t("workflows.lockedBadge")}</span>
                            </Badge>
                          )}
                        </div>
                      )}

                      {summaryFields.length > 0 && (
                        <dl className="mt-2 space-y-1 border-t border-border/70 pt-2 text-xs">
                          {summaryFields.map((sf) => {
                            const Renderer = CELL_RENDERERS[sf.type];
                            return (
                              <div
                                key={sf.apiName}
                                className="flex items-center justify-between gap-2"
                              >
                                <dt className="truncate text-muted-foreground">{sf.label}</dt>
                                <dd className="min-w-0 truncate text-end font-medium text-foreground">
                                  <Renderer
                                    value={record[sf.apiName]}
                                    field={sf}
                                    record={record}
                                    companyId={companyId}
                                    appApiName={appApiName}
                                    modelApiName={model.apiName}
                                    resolveTargetModel={resolveTargetModel}
                                    t={t}
                                  />
                                </dd>
                              </div>
                            );
                          })}
                        </dl>
                      )}
                    </div>
                  );
                })}
              </div>

              {allowQuickAdd && (
                <div className="mt-3">
                  {quickAddCol === col.value ? (
                    <form
                      data-testid={`kanban-quick-add-form-${col.value}`}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleQuickAddSubmit(col.value);
                      }}
                      className="space-y-2 rounded-lg border border-primary/30 bg-card p-2.5 shadow-xs"
                    >
                      <input
                        type="text"
                        autoFocus
                        data-testid={`kanban-quick-add-input-${col.value}`}
                        aria-label={t("views.quickAddTitleLabel")}
                        placeholder={t("views.quickAddPlaceholder")}
                        value={quickAddTitle}
                        onChange={(e) => setQuickAddTitle(e.target.value)}
                        className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isCreating}
                          onClick={() => {
                            setQuickAddCol(null);
                            setQuickAddTitle("");
                          }}
                          className="h-7 px-2 text-xs"
                        >
                          {t("views.quickAddCancel")}
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={isCreating}
                          data-testid={`kanban-quick-add-submit-${col.value}`}
                          className="h-7 px-2.5 text-xs"
                        >
                          {t("views.quickAddSave")}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      data-testid={`kanban-quick-add-btn-${col.value}`}
                      onClick={() => {
                        setQuickAddCol(col.value);
                        setQuickAddTitle("");
                      }}
                      className="h-8 w-full justify-start gap-1.5 text-xs font-medium text-muted-foreground hover:bg-background/80 hover:text-foreground"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("views.quickAdd")}</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingConfirm(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{pendingConfirm?.title ?? ""}</DialogTitle>
            <DialogDescription>{pendingConfirm?.message ?? ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingConfirm(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={movingRecordId !== null}
              onClick={() => {
                if (!pendingConfirm) return;
                const { record, transition } = pendingConfirm;
                setPendingConfirm(null);
                void handleMoveCard(record, transition.toState, true);
              }}
            >
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
