import type { DashboardDto } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutDashboard, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createDashboard, deleteDashboard, listDashboards } from "@/lib/api/analytics";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function BuilderDashboardsPage(): ReactElement {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [deleting, setDeleting] = useState<DashboardDto | null>(null);

  const dashboardsQuery = useQuery({
    queryKey: queryKeys.meta.dashboards(),
    queryFn: () => listDashboards(),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createDashboard({
        name: name.trim(),
        label: label.trim(),
        description: description.trim() || null,
        enabled: true,
        widgets: [],
        allowedRoles: [],
      }),
    onSuccess: (created) => {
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

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteDashboard(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.dashboards() });
      toast.success(t("dashboards.builder.deleted"));
      setDeleting(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const dashboards = dashboardsQuery.data?.dashboards ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-primary" aria-hidden="true" />
          <h1 className="text-xl font-semibold">{t("dashboards.builder.heading")}</h1>
        </div>
        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          {t("dashboards.builder.newButton")}
        </Button>
      </div>

      {dashboardsQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : dashboards.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-muted-foreground">{t("dashboards.builder.empty")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {dashboards.map((dash) => (
            <Card key={dash.id}>
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <div className="min-w-0">
                  <CardTitle className="text-base">
                    <Link to={`/builder/dashboards/${dash.id}`} className="hover:underline">
                      {dash.label}
                    </Link>
                  </CardTitle>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">{dash.name}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant={dash.enabled ? "default" : "secondary"}>
                    {dash.enabled
                      ? t("dashboards.builder.enabledBadge")
                      : t("dashboards.builder.disabledBadge")}
                  </Badge>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t("dashboards.builder.deleteAria", { label: dash.label })}
                    onClick={() => setDeleting(dash)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {dash.description && (
                  <p className="text-sm text-muted-foreground">{dash.description}</p>
                )}
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t("dashboards.builder.widgetCount", { count: dash.widgets.length })}</span>
                  <Link
                    to={`/builder/dashboards/${dash.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {t("dashboards.builder.editLink")}
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dashboards.builder.createTitle")}</DialogTitle>
            <DialogDescription>{t("dashboards.builder.createDescription")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="dash-label">{t("dashboards.builder.labelInput")}</Label>
              <Input
                id="dash-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t("dashboards.builder.labelPlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dash-name">{t("dashboards.builder.nameInput")}</Label>
              <Input
                id="dash-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("dashboards.builder.namePlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dash-desc">{t("dashboards.builder.descriptionInput")}</Label>
              <Input
                id="dash-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={
                createMutation.isPending || name.trim().length === 0 || label.trim().length === 0
              }
              onClick={() => createMutation.mutate()}
            >
              {t("dashboards.builder.createButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dashboards.builder.deleteTitle")}</DialogTitle>
            <DialogDescription>
              {t("dashboards.builder.deleteDescription", {
                label: deleting?.label ?? "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleting(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteMutation.isPending}
              onClick={() => {
                if (deleting) {
                  deleteMutation.mutate(deleting.id);
                }
              }}
            >
              {t("common.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
