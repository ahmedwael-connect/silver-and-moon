import type { ActionDto, FieldDto } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2, Zap } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { deleteAction, listActions, updateAction } from "@/lib/api/actions";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { ActionEditorDialog } from "./ActionEditorDialog";

export interface ModelActionsCardProps {
  appId: string;
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
}

export function ModelActionsCard({ appId, modelId, fields }: ModelActionsCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAction, setEditingAction] = useState<ActionDto | null>(null);
  const [deletingAction, setDeletingAction] = useState<ActionDto | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const actionsQuery = useQuery({
    queryKey: queryKeys.meta.actions({ modelId }),
    queryFn: ({ signal }) => listActions({ modelId, limit: 50, offset: 0 }, signal),
  });

  const invalidateActionsAndCatalog = (): void => {
    clearCatalogEtagCache();
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.actionsAll() });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const handleToggleEnabled = async (action: ActionDto): Promise<void> => {
    setBusyId(action.id);
    try {
      await updateAction(action.id, {
        baseRevision: action.revision,
        enabled: !action.enabled,
      });
      invalidateActionsAndCatalog();
      toast.success(t("builder.actions.updatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingAction) return;
    setBusyId(deletingAction.id);
    try {
      await deleteAction(deletingAction.id);
      invalidateActionsAndCatalog();
      toast.success(t("builder.actions.deletedToast"));
      setDeletingAction(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setBusyId(null);
    }
  };

  const actions = actionsQuery.data?.data ?? [];

  return (
    <Card data-testid="model-actions-card">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Zap className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.actions.modelCardTitle")}</span>
        </CardTitle>
        <Button
          type="button"
          size="sm"
          variant="outline"
          data-testid="new-action-btn"
          onClick={() => {
            setEditingAction(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("builder.actions.newButton")}</span>
        </Button>
      </CardHeader>
      <CardContent>
        {actionsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : actions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.actions.modelCardEmpty")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {actions.map((a) => (
              <li
                key={a.id}
                data-testid={`action-row-${a.name}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{a.label}</span>
                    <Badge variant="secondary">
                      {t(`builder.actions.placements.${a.placement}`)}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={
                        a.variant === "destructive"
                          ? "border-destructive/50 text-destructive"
                          : undefined
                      }
                    >
                      {t(`builder.actions.variants.${a.variant}`)}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span dir="ltr" className="font-mono">
                      {a.name}
                    </span>
                    <Link
                      to={`/builder/scripts/${a.scriptId}`}
                      className="text-primary hover:underline"
                    >
                      {t("builder.actions.openScriptLink")}
                    </Link>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={a.enabled ? "default" : "outline"}
                    disabled={busyId === a.id || Boolean(a.packageManaged)}
                    data-testid={`toggle-action-${a.name}`}
                    onClick={() => void handleToggleEnabled(a)}
                  >
                    {a.enabled
                      ? t("builder.actions.enabledBadge")
                      : t("builder.actions.disabledBadge")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(a.packageManaged)}
                    aria-label={t("builder.actions.editAria", { name: a.label })}
                    data-testid={`edit-action-${a.name}`}
                    onClick={() => {
                      setEditingAction(a);
                      setEditorOpen(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={Boolean(a.packageManaged)}
                    aria-label={t("builder.actions.deleteAria", { name: a.label })}
                    data-testid={`delete-action-${a.name}`}
                    onClick={() => setDeletingAction(a)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <ActionEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        appId={appId}
        modelId={modelId}
        fields={fields}
        action={editingAction}
        onSaved={invalidateActionsAndCatalog}
      />

      <Dialog
        open={deletingAction !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingAction(null);
        }}
      >
        <DialogContent data-testid="delete-action-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.actions.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.actions.deleteConfirm", { name: deletingAction?.label ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDeletingAction(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-action-btn"
              disabled={busyId !== null}
              onClick={() => void handleConfirmDelete()}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
