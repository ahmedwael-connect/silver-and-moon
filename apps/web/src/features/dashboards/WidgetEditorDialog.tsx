import {
  AGGREGATE_FUNCTIONS,
  type AggregateFunction,
  DASHBOARD_WIDGET_TYPES,
  DATE_BUCKETS,
  type DashboardWidget,
  type DashboardWidgetType,
  type DateBucket,
  type MetaOverviewResponseDto,
} from "@erp/shared";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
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
import { validateDashboardWidgetForm } from "./chart-helpers";

export interface WidgetEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  overview: MetaOverviewResponseDto | undefined;
  initialWidget?: DashboardWidget | null;
  onSave: (widget: DashboardWidget) => void;
}

export function WidgetEditorDialog({
  open,
  onOpenChange,
  overview,
  initialWidget,
  onSave,
}: WidgetEditorDialogProps): ReactElement {
  const { t } = useTranslation();

  const [type, setType] = useState<DashboardWidgetType>("kpi");
  const [title, setTitle] = useState("");
  const [appApiName, setAppApiName] = useState("");
  const [modelApiName, setModelApiName] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [dateBucket, setDateBucket] = useState<DateBucket | "">("");
  const [metricFn, setMetricFn] = useState<AggregateFunction>("count");
  const [metricField, setMetricField] = useState("");
  const [metricAlias, setMetricAlias] = useState("value");
  const [limit, setLimit] = useState("20");
  const [errorKey, setErrorKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorKey(null);
    if (initialWidget) {
      setType(initialWidget.type);
      setTitle(initialWidget.title);
      setAppApiName(initialWidget.appApiName);
      setModelApiName(initialWidget.modelApiName);
      setGroupBy(initialWidget.groupBy ?? "");
      setDateBucket(initialWidget.dateBucket ?? "");
      setMetricFn(initialWidget.metric.fn);
      setMetricField(initialWidget.metric.field ?? "");
      setMetricAlias(initialWidget.metric.alias);
      setLimit(String(initialWidget.limit ?? 20));
    } else {
      const firstApp = overview?.apps[0];
      const firstModel = firstApp?.models[0];
      setType("kpi");
      setTitle("");
      setAppApiName(firstApp?.apiName ?? "");
      setModelApiName(firstModel?.apiName ?? "");
      setGroupBy("");
      setDateBucket("");
      setMetricFn("count");
      setMetricField("");
      setMetricAlias("total_count");
      setLimit("20");
    }
  }, [open, initialWidget, overview]);

  const selectedApp = overview?.apps.find((a) => a.apiName === appApiName);
  const models = selectedApp?.models ?? [];

  const handleSave = (): void => {
    const parsedLimit = Number.parseInt(limit, 10);
    const draft: DashboardWidget = {
      id: initialWidget?.id ?? `w_${Date.now().toString(36)}`,
      type,
      title: title.trim(),
      appApiName: appApiName.trim(),
      modelApiName: modelApiName.trim(),
      ...(type !== "kpi" && groupBy.trim().length > 0 ? { groupBy: groupBy.trim() } : {}),
      ...(type !== "kpi" && dateBucket !== "" ? { dateBucket } : {}),
      metric: {
        fn: metricFn,
        ...(metricFn !== "count" && metricField.trim().length > 0
          ? { field: metricField.trim() }
          : {}),
        alias: metricAlias.trim() || "value",
      },
      limit:
        Number.isFinite(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 200 ? parsedLimit : 20,
    };

    const validation = validateDashboardWidgetForm(draft);
    if (!validation.ok) {
      setErrorKey(validation.errorKey ?? "dashboards.validation.titleRequired");
      return;
    }

    onSave(draft);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {initialWidget
              ? t("dashboards.editor.editWidgetTitle")
              : t("dashboards.editor.addWidgetTitle")}
          </DialogTitle>
          <DialogDescription>{t("dashboards.editor.widgetDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          {errorKey && (
            <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {t(errorKey)}
            </p>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="widget-type">{t("dashboards.editor.widgetType")}</Label>
              <select
                id="widget-type"
                value={type}
                onChange={(e) => setType(e.target.value as DashboardWidgetType)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {DASHBOARD_WIDGET_TYPES.map((wt) => (
                  <option key={wt} value={wt}>
                    {t(`dashboards.types.${wt}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="widget-title">{t("dashboards.editor.widgetTitle")}</Label>
              <Input
                id="widget-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("dashboards.editor.widgetTitlePlaceholder")}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="widget-app">{t("dashboards.editor.appLabel")}</Label>
              <select
                id="widget-app"
                value={appApiName}
                onChange={(e) => {
                  const nextApp = e.target.value;
                  setAppApiName(nextApp);
                  const found = overview?.apps.find((a) => a.apiName === nextApp);
                  setModelApiName(found?.models[0]?.apiName ?? "");
                }}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {(overview?.apps ?? []).map((app) => {
                  const optionLabel = `${app.label} (${app.apiName})`;
                  return (
                    <option key={app.id} value={app.apiName}>
                      {optionLabel}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="widget-model">{t("dashboards.editor.modelLabel")}</Label>
              <select
                id="widget-model"
                value={modelApiName}
                onChange={(e) => setModelApiName(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {models.map((m) => {
                  const optionLabel = `${m.label} (${m.apiName})`;
                  return (
                    <option key={m.id} value={m.apiName}>
                      {optionLabel}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {type !== "kpi" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="widget-groupby">{t("dashboards.editor.groupByField")}</Label>
                <Input
                  id="widget-groupby"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value)}
                  placeholder={t("dashboards.editor.groupByPlaceholder")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="widget-datebucket">{t("dashboards.editor.dateBucket")}</Label>
                <select
                  id="widget-datebucket"
                  value={dateBucket}
                  onChange={(e) => setDateBucket(e.target.value as DateBucket | "")}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="">{t("dashboards.editor.dateBucketNone")}</option>
                  {DATE_BUCKETS.map((b) => (
                    <option key={b} value={b}>
                      {t(`dashboards.dateBuckets.${b}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="widget-fn">{t("dashboards.editor.metricFn")}</Label>
              <select
                id="widget-fn"
                value={metricFn}
                onChange={(e) => setMetricFn(e.target.value as AggregateFunction)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              >
                {AGGREGATE_FUNCTIONS.map((fn) => (
                  <option key={fn} value={fn}>
                    {fn}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="widget-field">{t("dashboards.editor.metricField")}</Label>
              <Input
                id="widget-field"
                value={metricField}
                onChange={(e) => setMetricField(e.target.value)}
                disabled={metricFn === "count"}
                placeholder={t("dashboards.editor.metricFieldPlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="widget-alias">{t("dashboards.editor.metricAlias")}</Label>
              <Input
                id="widget-alias"
                value={metricAlias}
                onChange={(e) => setMetricAlias(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="widget-limit">{t("dashboards.editor.limitLabel")}</Label>
            <Input
              id="widget-limit"
              type="number"
              min={1}
              max={200}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="button" onClick={handleSave}>
            {t("dashboards.editor.saveWidget")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
