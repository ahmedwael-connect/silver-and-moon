import {
  type CatalogField,
  type CatalogModel,
  type CatalogWorkflowTransition,
  type DataRecord,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Archive, Lock, MoreHorizontal } from "lucide-react";
import { type DragEvent, type ReactElement, useMemo, useState } from "react";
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
import { getDisplayField, getRecordDisplayLabel } from "@/features/records/display-field";
import {
  groupRecordsForKanban,
  type KanbanMoveBlockedReason,
  resolveKanbanCardMove,
} from "@/features/records/views-helpers";
import { isRecordStateLocked } from "@/features/records/workflow-helpers";
import { updateRecord } from "@/lib/api/data";
import { executeWorkflowTransition } from "@/lib/api/workflows";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export interface KanbanBoardViewProps {
  model: CatalogModel;
  records: readonly DataRecord[];
  groupByField: CatalogField;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
}

interface PendingConfirm {
  record: DataRecord;
  transition: CatalogWorkflowTransition;
  title: string;
  message: string;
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

export function KanbanBoardView({
  model,
  records,
  groupByField,
  companyCode,
  companyId,
  appApiName,
  resolveTargetModel,
}: KanbanBoardViewProps): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [movingRecordId, setMovingRecordId] = useState<string | null>(null);
  const [draggedRecordId, setDraggedRecordId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);

  const columns = useMemo(
    () => groupRecordsForKanban(records, groupByField),
    [records, groupByField],
  );

  const displayField = useMemo(() => getDisplayField(model), [model]);

  const summaryFields = useMemo(() => {
    return model.fields
      .filter((f) => f.apiName !== displayField?.apiName && f.apiName !== groupByField.apiName)
      .slice()
      .sort((a, b) =>
        a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
      )
      .slice(0, 3);
  }, [model.fields, displayField, groupByField.apiName]);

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

  return (
    <>
      <div className="flex gap-4 overflow-x-auto pb-3" data-testid="kanban-board">
        {columns.map((col) => {
          const isDropTarget = dragOverCol === col.value && !col.isUnassigned;
          return (
            <div
              key={col.value}
              data-testid={`kanban-column-${col.value}`}
              onDragOver={(e) => handleDragOver(e, col.value, col.isUnassigned)}
              onDragLeave={() => {
                if (dragOverCol === col.value) {
                  setDragOverCol(null);
                }
              }}
              onDrop={(e) => handleDrop(e, col.value, col.isUnassigned)}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-lg border border-border bg-muted/40 p-3 transition-colors",
                isDropTarget && "border-primary bg-accent/40 ring-2 ring-primary/30",
              )}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="truncate text-sm font-semibold text-foreground">
                  {col.isUnassigned ? t("views.unassigned") : col.label}
                </h2>
                <Badge variant="secondary" className="shrink-0 tabular-nums">
                  {col.records.length}
                </Badge>
              </div>

              <div className="flex flex-col gap-2.5">
                {col.records.map((record) => {
                  const isArchived = Boolean(record.archivedAt);
                  const isLocked = isRecordStateLocked(model.workflow, record);
                  const canDrag =
                    !isArchived && model.permissions.update && movingRecordId !== record.id;
                  const title = getRecordDisplayLabel(record, model);

                  const validMoves = targetColumns.filter((targetCol) => {
                    const res = resolveKanbanCardMove(
                      model,
                      record,
                      groupByField.apiName,
                      targetCol.value,
                    );
                    return res.kind === "transition" || res.kind === "patch";
                  });

                  return (
                    <div
                      key={record.id}
                      data-testid={`kanban-card-${record.id}`}
                      draggable={canDrag}
                      onDragStart={(e) => handleDragStart(e, record.id)}
                      onDragEnd={() => {
                        setDraggedRecordId(null);
                        setDragOverCol(null);
                      }}
                      className={cn(
                        "rounded-md border border-border bg-card p-3 text-card-foreground shadow-xs transition-shadow hover:shadow-sm",
                        canDrag && "cursor-grab active:cursor-grabbing",
                        movingRecordId === record.id && "opacity-60",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${record.id}`}
                          className="line-clamp-2 text-start text-sm font-medium text-foreground hover:underline focus:outline-none focus:ring-2 focus:ring-ring rounded"
                        >
                          {title}
                        </Link>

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

                      {(isArchived || isLocked) && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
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
                        <dl className="mt-2 space-y-1 border-t border-border pt-2 text-xs">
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
    </>
  );
}
