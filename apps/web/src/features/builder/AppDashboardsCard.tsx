import { type DashboardDto } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Home, LayoutDashboard, Pencil, Plus } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createDashboard, listDashboards } from "@/lib/api/analytics";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateApp } from "@/lib/api/meta";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface AppDashboardsCardProps {
  appId: string;
  defaultDashboardId?: string | null;
  isLocked?: boolean;
}

export function AppDashboardsCard({
  appId,
  defaultDashboardId = null,
  isLocked = false,
}: AppDashboardsCardProps): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");

  const dashboardsQuery = useQuery({
    queryKey: queryKeys.meta.dashboards(appId),
    queryFn: () => listDashboards(appId),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createDashboard({
        appId,
        name: name.trim(),
        label: label.trim(),
        description: description.trim() || null,
        enabled: true,
        widgets: [],
        allowedRoles: [],
      }),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.dashboards(appId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.dashboards() });
      toast.success(t("dashboards.builder.created"));
      setCreateOpen(false);
      setName("");
      setLabel("");
      setDescription("");
      navigate(`/builder/dashboards/${created.id}`);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const setMainScreenMutation = useMutation({
    mutationFn: (nextDashboardId: string | null) =>
      updateApp(appId, { defaultDashboardId: nextDashboardId }),
    onSuccess: async (_updated, nextDashboardId) => {
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      toast.success(
        nextDashboardId
          ? t("dashboards.appCard.mainScreenSetToast")
          : t("dashboards.appCard.mainScreenClearedToast"),
      );
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const handleCreateSubmit = (e: FormEvent): void => {
    e.preventDefault();
    if (!name.trim() || !label.trim()) {
      return;
    }
    createMutation.mutate();
  };

  const dashboards: DashboardDto[] = dashboardsQuery.data?.dashboards ?? [];

  return (
    <Card data-testid="app-dashboards-card">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <LayoutDashboard className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{t("dashboards.appCard.heading")}</span>
          </CardTitle>
          <CardDescription>{t("dashboards.appCard.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={isLocked}
          data-testid="app-dashboard-new-btn"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("dashboards.appCard.newButton")}</span>
        </Button>
      </CardHeader>

      <CardContent>
        {dashboardsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : dashboards.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("dashboards.appCard.empty")}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border">
            {dashboards.map((dash) => {
              const isMainScreen = defaultDashboardId === dash.id;
              return (
                <li
                  key={dash.id}
                  data-testid={`app-dashboard-row-${dash.name}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{dash.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">{dash.name}</span>
                      {!dash.enabled && (
                        <Badge variant="secondary">{t("dashboards.builder.disabledBadge")}</Badge>
                      )}
                      {isMainScreen && (
                        <Badge
                          variant="default"
                          data-testid={`app-dashboard-main-badge-${dash.name}`}
                        >
                          <Home className="me-1 h-3 w-3" aria-hidden="true" />
                          <span>{t("dashboards.appCard.mainScreenBadge")}</span>
                        </Badge>
                      )}
                    </div>
                    {dash.description && (
                      <p className="truncate text-xs text-muted-foreground">{dash.description}</p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={isMainScreen ? "default" : "outline"}
                      aria-pressed={isMainScreen}
                      disabled={
                        isLocked ||
                        (!dash.enabled && !isMainScreen) ||
                        setMainScreenMutation.isPending
                      }
                      data-testid={`app-dashboard-main-toggle-${dash.name}`}
                      onClick={() => setMainScreenMutation.mutate(isMainScreen ? null : dash.id)}
                    >
                      <Home className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isMainScreen
                          ? t("dashboards.appCard.unsetMainScreen")
                          : t("dashboards.appCard.setMainScreen")}
                      </span>
                    </Button>
                    <Button asChild type="button" size="sm" variant="ghost">
                      <Link
                        to={`/builder/dashboards/${dash.id}`}
                        data-testid={`app-dashboard-edit-${dash.name}`}
                      >
                        <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("common.edit")}</span>
                      </Link>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent data-testid="app-dashboard-create-dialog">
          <DialogHeader>
            <DialogTitle>{t("dashboards.builder.createTitle")}</DialogTitle>
            <DialogDescription>{t("dashboards.builder.createDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="app-dash-name">{t("dashboards.builder.nameInput")}</Label>
              <Input
                id="app-dash-name"
                data-testid="app-dashboard-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("dashboards.builder.namePlaceholder")}
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="app-dash-label">{t("dashboards.builder.labelInput")}</Label>
              <Input
                id="app-dash-label"
                data-testid="app-dashboard-label-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t("dashboards.builder.labelPlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="app-dash-desc">{t("dashboards.builder.descriptionInput")}</Label>
              <Input
                id="app-dash-desc"
                data-testid="app-dashboard-description-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <DialogFooter className="gap-2 sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={createMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                data-testid="app-dashboard-create-submit"
                disabled={createMutation.isPending || !name.trim() || !label.trim()}
              >
                {t("dashboards.builder.createButton")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
