import type { DashboardWidget } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DashboardWidgetCard } from "@/features/dashboards/DashboardWidgetCard";
import { WidgetEditorDialog } from "@/features/dashboards/WidgetEditorDialog";
import { getDashboard, updateDashboard } from "@/lib/api/analytics";
import { fetchMetaOverview } from "@/lib/api/meta";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export function BuilderDashboardEditorPage(): ReactElement {
  const { dashboardId = "" } = useParams<{ dashboardId: string }>();
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const dashboardQuery = useQuery({
    queryKey: queryKeys.meta.dashboard(dashboardId),
    queryFn: () => getDashboard(dashboardId),
    enabled: dashboardId.length > 0,
  });

  const overviewQuery = useQuery({
    queryKey: queryKeys.meta.overview(),
    queryFn: ({ signal }) => fetchMetaOverview(signal),
  });

  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [allowedRolesText, setAllowedRolesText] = useState("");
  const [widgets, setWidgets] = useState<DashboardWidget[]>([]);
  const [widgetDialogOpen, setWidgetDialogOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  useEffect(() => {
    const d = dashboardQuery.data;
    if (!d) return;
    setLabel(d.label);
    setDescription(d.description ?? "");
    setEnabled(d.enabled);
    setAllowedRolesText(d.allowedRoles.join(", "));
    setWidgets(d.widgets);
  }, [dashboardQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const d = dashboardQuery.data;
      if (!d) {
        throw new Error("Dashboard not loaded");
      }
      const allowedRoles = allowedRolesText
        .split(",")
        .map((r) => r.trim())
        .filter((r) => r.length > 0);

      return updateDashboard(d.id, {
        baseRevision: d.revision,
        label: label.trim(),
        description: description.trim() || null,
        enabled,
        allowedRoles,
        widgets,
      });
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.meta.dashboard(dashboardId), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.dashboards() });
      toast.success(t("dashboards.editor.saved"));
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        toast.error(t("errors.INTERNAL_ERROR"));
      }
    },
  });

  const handleSaveWidget = (widget: DashboardWidget): void => {
    setWidgets((prev) => {
      if (editingIndex !== null && editingIndex >= 0 && editingIndex < prev.length) {
        const next = [...prev];
        next[editingIndex] = widget;
        return next;
      }
      return [...prev, widget];
    });
    setEditingIndex(null);
  };

  const moveWidget = (index: number, delta: -1 | 1): void => {
    setWidgets((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const item = next[index];
      const swap = next[target];
      if (!item || !swap) return prev;
      next[index] = swap;
      next[target] = item;
      return next;
    });
  };

  if (dashboardQuery.isLoading) {
    return <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;
  }

  const dashboard = dashboardQuery.data;
  if (!dashboard) {
    return <p className="text-sm text-destructive">{t("errors.DASHBOARD_NOT_FOUND")}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/builder/dashboards"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            {t("dashboards.editor.backLink")}
          </Link>
          <h1 className="text-xl font-semibold">{dashboard.label}</h1>
          <Badge variant="outline" className="font-mono text-xs">
            {dashboard.name}
          </Badge>
        </div>

        <Button
          type="button"
          disabled={saveMutation.isPending || label.trim().length === 0}
          onClick={() => saveMutation.mutate()}
        >
          <Save className="me-1.5 h-4 w-4" aria-hidden="true" />
          {t("dashboards.editor.saveButton")}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("dashboards.editor.settingsHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="edit-dash-label">{t("dashboards.builder.labelInput")}</Label>
            <Input id="edit-dash-label" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-dash-desc">{t("dashboards.builder.descriptionInput")}</Label>
            <Input
              id="edit-dash-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-dash-roles">{t("dashboards.editor.allowedRolesLabel")}</Label>
            <Input
              id="edit-dash-roles"
              value={allowedRolesText}
              onChange={(e) => setAllowedRolesText(e.target.value)}
              placeholder={t("dashboards.editor.allowedRolesPlaceholder")}
            />
          </div>
          <div className="flex items-end pb-1">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-input"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              <span>{t("dashboards.editor.enabledLabel")}</span>
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-base">{t("dashboards.editor.widgetsHeading")}</CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setEditingIndex(null);
              setWidgetDialogOpen(true);
            }}
          >
            <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t("dashboards.editor.addWidgetButton")}
          </Button>
        </CardHeader>
        <CardContent>
          {widgets.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("dashboards.editor.noWidgets")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {widgets.map((w, idx) => {
                const metricText = w.metric.field
                  ? `${w.metric.fn}(${w.metric.field})`
                  : w.metric.fn;
                const summary = w.groupBy
                  ? `${w.appApiName}.${w.modelApiName} · ${metricText} · ${w.groupBy}`
                  : `${w.appApiName}.${w.modelApiName} · ${metricText}`;
                return (
                  <li key={w.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{w.title}</span>
                        <Badge variant="secondary">{t(`dashboards.types.${w.type}`)}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{summary}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={idx === 0}
                        aria-label={t("dashboards.editor.moveUp")}
                        onClick={() => moveWidget(idx, -1)}
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={idx === widgets.length - 1}
                        aria-label={t("dashboards.editor.moveDown")}
                        onClick={() => moveWidget(idx, 1)}
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("dashboards.editor.editWidgetAria", { title: w.title })}
                        onClick={() => {
                          setEditingIndex(idx);
                          setWidgetDialogOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={t("dashboards.editor.removeWidgetAria", { title: w.title })}
                        onClick={() => setWidgets((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {widgets.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-base font-semibold">{t("dashboards.editor.previewHeading")}</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {widgets.map((w) => (
              <DashboardWidgetCard key={w.id} widget={w} companyId={null} />
            ))}
          </div>
        </div>
      )}

      <WidgetEditorDialog
        open={widgetDialogOpen}
        onOpenChange={setWidgetDialogOpen}
        overview={overviewQuery.data}
        initialWidget={editingIndex !== null ? (widgets[editingIndex] ?? null) : null}
        onSave={handleSaveWidget}
      />
    </div>
  );
}
