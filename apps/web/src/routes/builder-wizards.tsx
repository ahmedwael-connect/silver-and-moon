import type { WizardDto } from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, Wand2 } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState } from "@/components/state/EmptyState";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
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
import { Label } from "@/components/ui/label";
import { CreateWizardDialog } from "@/features/builder/automation/CreateWizardDialog";
import { formatOptionLabel } from "@/features/builder/automation/automation-helpers";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { deleteWizard, listWizards, updateWizard } from "@/lib/api/wizards";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

function formatWizardRevision(rev: number): string {
  return `v${rev}`;
}

export function BuilderWizardsPage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const [appIdFilter, setAppIdFilter] = useState("");
  const [enabledFilter, setEnabledFilter] = useState<"" | "true" | "false">("");
  const [createOpen, setCreateOpen] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingWizard, setDeletingWizard] = useState<WizardDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const queryParams = useMemo(
    () => ({
      ...(appIdFilter ? { appId: appIdFilter } : {}),
      ...(enabledFilter ? { enabled: enabledFilter === "true" } : {}),
      limit: 100,
      offset: 0,
    }),
    [appIdFilter, enabledFilter],
  );

  const wizardsQuery = useQuery({
    queryKey: queryKeys.meta.wizards(queryParams),
    queryFn: ({ signal }) => listWizards(queryParams, signal),
  });

  const apps = overviewQuery.data?.apps ?? [];
  const appById = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);

  const invalidateWizardsAndCatalog = (): void => {
    clearCatalogEtagCache();
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.wizardsAll() });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const handleToggleEnabled = async (wizard: WizardDto): Promise<void> => {
    setTogglingId(wizard.id);
    try {
      await updateWizard(wizard.id, {
        baseRevision: wizard.revision,
        enabled: !wizard.enabled,
      });
      invalidateWizardsAndCatalog();
      toast.success(t("builder.wizards.updatedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!deletingWizard) return;
    setDeleting(true);
    try {
      await deleteWizard(deletingWizard.id);
      invalidateWizardsAndCatalog();
      toast.success(t("builder.wizards.deletedToast"));
      setDeletingWizard(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setDeleting(false);
    }
  };

  const wizards = wizardsQuery.data?.data ?? [];

  return (
    <div className="space-y-6" data-testid="builder-wizards-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("builder.wizards.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("builder.wizards.subtitle")}</p>
        </div>
        <Button
          type="button"
          data-testid="new-wizard-btn"
          onClick={() => setCreateOpen(true)}
          disabled={apps.length === 0}
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.wizards.newButton")}</span>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("builder.wizards.filtersHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wizards-filter-app">{t("builder.wizards.fields.app")}</Label>
              <select
                id="wizards-filter-app"
                value={appIdFilter}
                onChange={(e) => setAppIdFilter(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.wizards.allAppsOption")}</option>
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatOptionLabel(a.label, a.apiName)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizards-filter-enabled">{t("builder.wizards.fields.status")}</Label>
              <select
                id="wizards-filter-enabled"
                value={enabledFilter}
                onChange={(e) => setEnabledFilter(e.target.value as "" | "true" | "false")}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">{t("builder.wizards.allStatusOption")}</option>
                <option value="true">{t("builder.wizards.enabledBadge")}</option>
                <option value="false">{t("builder.wizards.disabledBadge")}</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {wizardsQuery.isPending && <PageLoading />}
      {wizardsQuery.isError && (
        <ErrorState error={wizardsQuery.error} onRetry={() => void wizardsQuery.refetch()} />
      )}
      {wizardsQuery.data && wizards.length === 0 && (
        <EmptyState
          title={t("builder.wizards.emptyTitle")}
          description={t("builder.wizards.emptyDesc")}
        />
      )}

      {wizardsQuery.data && wizards.length > 0 && (
        <Card>
          <CardContent className="pt-6">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="py-2 pe-4 font-medium">{t("builder.wizards.fields.title")}</th>
                    <th className="py-2 pe-4 font-medium">{t("builder.wizards.fields.name")}</th>
                    <th className="py-2 pe-4 font-medium">{t("builder.wizards.fields.app")}</th>
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.wizards.fields.fieldCount")}
                    </th>
                    <th className="py-2 pe-4 font-medium">
                      {t("builder.wizards.fields.revision")}
                    </th>
                    <th className="py-2 pe-4 font-medium">{t("builder.wizards.fields.status")}</th>
                    <th className="py-2 font-medium">{t("builder.wizards.actionsColumn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {wizards.map((w) => {
                    const app = appById.get(w.appId);
                    return (
                      <tr
                        key={w.id}
                        data-testid={`wizard-row-${w.name}`}
                        className="border-b border-border/60 last:border-b-0"
                      >
                        <td className="py-2.5 pe-4 font-medium">
                          <Link
                            to={`/builder/wizards/${w.id}`}
                            className="inline-flex items-center gap-1.5 text-primary hover:underline"
                          >
                            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{w.title}</span>
                          </Link>
                        </td>
                        <td
                          dir="ltr"
                          className="py-2.5 pe-4 font-mono text-xs text-muted-foreground"
                        >
                          {w.name}
                        </td>
                        <td className="py-2.5 pe-4">{app ? app.label : w.appId}</td>
                        <td className="py-2.5 pe-4">{w.fields.length}</td>
                        <td className="py-2.5 pe-4">
                          <Badge variant="outline">{formatWizardRevision(w.revision)}</Badge>
                        </td>
                        <td className="py-2.5 pe-4">
                          <Button
                            type="button"
                            size="sm"
                            variant={w.enabled ? "default" : "outline"}
                            disabled={togglingId === w.id}
                            data-testid={`toggle-wizard-${w.name}`}
                            onClick={() => void handleToggleEnabled(w)}
                          >
                            {w.enabled
                              ? t("builder.wizards.enabledBadge")
                              : t("builder.wizards.disabledBadge")}
                          </Button>
                        </td>
                        <td className="py-2.5">
                          <div className="flex items-center gap-2">
                            <Button type="button" size="sm" variant="outline" asChild>
                              <Link to={`/builder/wizards/${w.id}`}>
                                {t("builder.wizards.editButton")}
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={t("builder.wizards.deleteAria", { name: w.title })}
                              data-testid={`delete-wizard-${w.name}`}
                              onClick={() => setDeletingWizard(w)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <CreateWizardDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        apps={apps}
        defaultAppId={appIdFilter || undefined}
        onCreated={(created) => {
          invalidateWizardsAndCatalog();
          void navigate(`/builder/wizards/${created.id}`);
        }}
      />

      <Dialog
        open={deletingWizard !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingWizard(null);
        }}
      >
        <DialogContent data-testid="delete-wizard-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.wizards.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("builder.wizards.deleteConfirm", { name: deletingWizard?.title ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setDeletingWizard(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="confirm-delete-wizard-btn"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
