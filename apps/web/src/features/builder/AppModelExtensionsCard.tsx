import type {
  CreateModelExtensionInput,
  MetaOverviewResponseDto,
  ModelExtensionDto,
  UpdateModelExtensionInput,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import {
  createAppExtension,
  deleteAppExtension,
  listAppExtensions,
  updateAppExtension,
} from "@/lib/api/model-extensions";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { ModelExtensionEditorDialog } from "./ModelExtensionEditorDialog";

function formatTargetPair(appApiName: string, modelApiName: string): string {
  return `${appApiName} / ${modelApiName}`;
}

export interface AppModelExtensionsCardProps {
  appId: string;
  appApiName: string;
  isLocked: boolean;
  overviewApps: MetaOverviewResponseDto["apps"];
}

export function AppModelExtensionsCard({
  appId,
  appApiName,
  isLocked,
  overviewApps,
}: AppModelExtensionsCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingExt, setEditingExt] = useState<ModelExtensionDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ModelExtensionDto | null>(null);

  const extensionsQuery = useQuery({
    queryKey: queryKeys.meta.appExtensions(appId),
    queryFn: ({ signal }) => listAppExtensions(appId, signal),
    enabled: appId.length > 0,
  });

  const invalidateAll = async (): Promise<void> => {
    clearCatalogEtagCache();
    await queryClient.invalidateQueries({ queryKey: queryKeys.meta.appExtensions(appId) });
    await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const createMutation = useMutation({
    mutationFn: (input: CreateModelExtensionInput) => createAppExtension(appId, input),
    onSuccess: async () => {
      await invalidateAll();
      toast.success(t("builder.modelExtensions.createdToast"));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateModelExtensionInput }) =>
      updateAppExtension(appId, id, input),
    onSuccess: async () => {
      await invalidateAll();
      toast.success(t("builder.modelExtensions.updatedToast"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (extensionId: string) => deleteAppExtension(appId, extensionId),
    onSuccess: async () => {
      await invalidateAll();
      setDeleteTarget(null);
      toast.success(t("builder.modelExtensions.deletedToast"));
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err));
    },
  });

  const extensions = extensionsQuery.data ?? [];

  return (
    <Card data-testid="app-model-extensions-card">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 space-y-0">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("builder.modelExtensions.title")}</span>
          </CardTitle>
          <CardDescription>{t("builder.modelExtensions.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={isLocked}
          data-testid="new-extension-btn"
          onClick={() => {
            setEditingExt(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("builder.modelExtensions.newExtension")}</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        {extensionsQuery.isPending ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : extensionsQuery.isError ? (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {getErrorMessage(t, extensionsQuery.error)}
          </div>
        ) : extensions.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("builder.modelExtensions.empty")}
          </p>
        ) : (
          <div className="space-y-2.5">
            {extensions.map((ext) => (
              <div
                key={ext.id}
                data-testid={`model-extension-row-${ext.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/20 p-3"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span dir="ltr" className="font-mono text-sm font-semibold">
                      {formatTargetPair(ext.targetAppApiName, ext.targetModelApiName)}
                    </span>
                    {ext.targetAppLocked && (
                      <Badge variant="secondary" className="text-[11px]">
                        <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                        {t("builder.modelExtensions.lockedTargetBadge")}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    <Badge variant="outline">
                      {t("builder.modelExtensions.countFields", { count: ext.fields.length })}
                    </Badge>
                    <Badge variant="outline">
                      {t("builder.modelExtensions.countPatches", {
                        count: ext.formLayoutPatches.length,
                      })}
                    </Badge>
                    <Badge variant="outline">
                      {t("builder.modelExtensions.countStatButtons", {
                        count: ext.statButtons.length,
                      })}
                    </Badge>
                    <Badge variant="outline">
                      {t("builder.modelExtensions.countScripts", { count: ext.scripts.length })}
                    </Badge>
                    <Badge variant="outline">
                      {t("builder.modelExtensions.countActions", { count: ext.actions.length })}
                    </Badge>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isLocked}
                    data-testid={`edit-extension-btn-${ext.id}`}
                    onClick={() => {
                      setEditingExt(ext);
                      setEditorOpen(true);
                    }}
                  >
                    <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isLocked}
                    data-testid={`delete-extension-btn-${ext.id}`}
                    onClick={() => setDeleteTarget(ext)}
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.delete")}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <ModelExtensionEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        currentAppId={appId}
        currentAppApiName={appApiName}
        overviewApps={overviewApps}
        editingExtension={editingExt}
        onSaveCreate={async (input) => {
          await createMutation.mutateAsync(input);
        }}
        onSaveUpdate={async (extensionId, input) => {
          await updateMutation.mutateAsync({ id: extensionId, input });
        }}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent data-testid="delete-extension-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.modelExtensions.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.modelExtensions.deleteConfirmArchiveNote", {
                target: deleteTarget
                  ? `${deleteTarget.targetAppApiName} / ${deleteTarget.targetModelApiName}`
                  : "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleteMutation.isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-extension-btn"
              disabled={deleteMutation.isPending || !deleteTarget}
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                }
              }}
            >
              {deleteMutation.isPending
                ? t("common.loading")
                : t("builder.modelExtensions.confirmDeleteButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
