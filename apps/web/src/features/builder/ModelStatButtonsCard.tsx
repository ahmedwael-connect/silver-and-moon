import {
  type FilterNode,
  type ModelWithFieldsDto,
  STAT_BUTTON_ACCENTS,
  STAT_BUTTON_METRIC_FORMATS,
  STAT_BUTTON_METRICS,
  type StatButtonAccent,
  type StatButtonMetric,
  type StatButtonMetricFormat,
  type StatButtonOverride,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Briefcase,
  Clock,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Link2,
  Package,
  Pencil,
  Plus,
  Receipt,
  ShoppingCart,
  Tag,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { type ComponentType, type ReactElement, useMemo, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import {
  type DomainFieldOption,
  VisualDomainBuilder,
} from "@/features/builder/VisualDomainBuilder";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { fetchModelDetail, updateModelSettings } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

const ICON_OPTIONS = [
  "link",
  "file",
  "package",
  "users",
  "layers",
  "chart",
  "dollar",
  "receipt",
  "cart",
  "trending",
  "clock",
  "tag",
  "briefcase",
] as const;

const ICON_COMPONENTS: Record<
  string,
  ComponentType<{ className?: string; "aria-hidden"?: boolean }>
> = {
  link: Link2,
  file: FileText,
  package: Package,
  users: Users,
  layers: Layers,
  chart: BarChart3,
  dollar: DollarSign,
  receipt: Receipt,
  cart: ShoppingCart,
  trending: TrendingUp,
  clock: Clock,
  tag: Tag,
  briefcase: Briefcase,
};

const ACCENT_PREVIEW_CLASS: Record<StatButtonAccent, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-400",
};

interface DraftStatButton {
  appApiName: string;
  modelApiName: string;
  filterFieldApiName: string;
  label: string;
  icon: string;
  accent: StatButtonAccent;
  metric: StatButtonMetric;
  metricField: string;
  metricFormat: StatButtonMetricFormat;
  openSingleDirectly: boolean;
  hideWhenZero: boolean;
  hidden: boolean;
  isCustom: boolean;
  domain: FilterNode | null;
  visibleWhen: FilterNode | null;
}

function overrideToDraft(ov: StatButtonOverride): DraftStatButton {
  return {
    appApiName: ov.appApiName,
    modelApiName: ov.modelApiName,
    filterFieldApiName: ov.filterFieldApiName,
    label: ov.label ?? "",
    icon: ov.icon ?? "link",
    accent: ov.accent ?? "primary",
    metric: ov.metric ?? "count",
    metricField: ov.metricField ?? "",
    metricFormat: ov.metricFormat ?? "number",
    openSingleDirectly: Boolean(ov.openSingleDirectly),
    hideWhenZero: Boolean(ov.hideWhenZero),
    hidden: Boolean(ov.hidden),
    isCustom: Boolean(ov.isCustom),
    domain: ov.domain ?? null,
    visibleWhen: ov.visibleWhen ?? null,
  };
}

function draftToOverride(draft: DraftStatButton, position: number): StatButtonOverride {
  const result: StatButtonOverride = {
    appApiName: draft.appApiName.trim(),
    modelApiName: draft.modelApiName.trim(),
    filterFieldApiName: draft.filterFieldApiName.trim(),
    position,
  };
  if (draft.label.trim().length > 0) result.label = draft.label.trim();
  if (draft.icon.trim().length > 0) result.icon = draft.icon.trim();
  if (draft.hidden) result.hidden = true;
  if (draft.isCustom) result.isCustom = true;
  if (draft.hideWhenZero) result.hideWhenZero = true;
  if (draft.openSingleDirectly) result.openSingleDirectly = true;
  if (draft.accent !== "default") result.accent = draft.accent;
  if (draft.metric !== "count") {
    result.metric = draft.metric;
    if (draft.metricField.trim().length > 0) {
      result.metricField = draft.metricField.trim();
    }
    result.metricFormat = draft.metricFormat;
  }
  if (draft.domain) result.domain = draft.domain;
  if (draft.visibleWhen) result.visibleWhen = draft.visibleWhen;
  return result;
}

export interface ModelStatButtonsCardProps {
  model: ModelWithFieldsDto;
  disabled: boolean;
}

export function ModelStatButtonsCard({ model, disabled }: ModelStatButtonsCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();

  const storedOverrides = useMemo<StatButtonOverride[]>(
    () =>
      (model.settings?.statButtons ?? [])
        .slice()
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [model.settings?.statButtons],
  );

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<DraftStatButton | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const apps = useMemo(() => overviewQuery.data?.apps ?? [], [overviewQuery.data?.apps]);

  const selectedApp = useMemo(
    () => apps.find((a) => a.apiName === draft?.appApiName) ?? null,
    [apps, draft?.appApiName],
  );

  const selectedModelMeta = useMemo(
    () => selectedApp?.models.find((m) => m.apiName === draft?.modelApiName) ?? null,
    [selectedApp, draft?.modelApiName],
  );

  const targetModelDetailQuery = useQuery({
    queryKey: queryKeys.meta.model(selectedModelMeta?.id ?? ""),
    queryFn: () => fetchModelDetail(selectedModelMeta?.id ?? ""),
    enabled: Boolean(dialogOpen && selectedModelMeta?.id),
    staleTime: 30_000,
  });

  const targetFields = useMemo(
    () => (targetModelDetailQuery.data?.fields ?? []).filter((f) => f.status === "active"),
    [targetModelDetailQuery.data?.fields],
  );

  const targetLinkFields = useMemo(
    () => targetFields.filter((f) => f.type === "many_to_one"),
    [targetFields],
  );

  const targetNumericFields = useMemo(
    () => targetFields.filter((f) => f.type === "number" || f.type === "decimal"),
    [targetFields],
  );

  const targetDomainFields = useMemo<DomainFieldOption[]>(
    () =>
      targetFields.map((f) => ({
        apiName: f.apiName,
        label: f.label,
        type: f.type,
        config: f.config,
      })),
    [targetFields],
  );

  const parentDomainFields = useMemo<DomainFieldOption[]>(
    () =>
      model.fields
        .filter((f) => f.status === "active")
        .map((f) => ({
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          config: f.config,
        })),
    [model.fields],
  );

  const saveMutation = useMutation({
    mutationFn: (nextButtons: StatButtonOverride[]) =>
      updateModelSettings(model.id, {
        baseRevision: model.revision,
        statButtons: nextButtons.length > 0 ? nextButtons : null,
      }),
    onSuccess: async (updated) => {
      clearCatalogEtagCache();
      toast.success(t("builder.statButtons.savedToast", { revision: updated.revision }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
    },
  });

  function persistList(nextList: StatButtonOverride[]): void {
    const reindexed = nextList.map((item, idx) => ({ ...item, position: idx }));
    saveMutation.mutate(reindexed);
  }

  function handleMove(index: number, direction: "up" | "down"): void {
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= storedOverrides.length) return;
    const copy = storedOverrides.slice();
    const current = copy[index];
    const swap = copy[targetIdx];
    if (!current || !swap) return;
    copy[index] = swap;
    copy[targetIdx] = current;
    persistList(copy);
  }

  function handleToggleHidden(index: number): void {
    const copy = storedOverrides.slice();
    const current = copy[index];
    if (!current) return;
    copy[index] = { ...current, hidden: !current.hidden };
    persistList(copy);
  }

  function handleDelete(index: number): void {
    const copy = storedOverrides.filter((_, i) => i !== index);
    persistList(copy);
  }

  function openAddDialog(): void {
    const firstApp = apps[0];
    const firstModel = firstApp?.models[0];
    setEditingIndex(null);
    setValidationError(null);
    setDraft({
      appApiName: firstApp?.apiName ?? "",
      modelApiName: firstModel?.apiName ?? "",
      filterFieldApiName: "",
      label: "",
      icon: "link",
      accent: "primary",
      metric: "count",
      metricField: "",
      metricFormat: "number",
      openSingleDirectly: false,
      hideWhenZero: false,
      hidden: false,
      isCustom: true,
      domain: null,
      visibleWhen: null,
    });
    setDialogOpen(true);
  }

  function openEditDialog(index: number): void {
    const item = storedOverrides[index];
    if (!item) return;
    setEditingIndex(index);
    setValidationError(null);
    setDraft(overrideToDraft(item));
    setDialogOpen(true);
  }

  function handleApplyDraft(): void {
    if (!draft) return;
    if (
      !draft.appApiName.trim() ||
      !draft.modelApiName.trim() ||
      !draft.filterFieldApiName.trim()
    ) {
      setValidationError(t("builder.statButtons.validationRequired"));
      return;
    }
    if ((draft.metric === "sum" || draft.metric === "avg") && !draft.metricField.trim()) {
      setValidationError(t("builder.statButtons.validationMetricField"));
      return;
    }

    const position = editingIndex !== null ? editingIndex : storedOverrides.length;
    const nextOverride = draftToOverride(draft, position);
    const nextList =
      editingIndex !== null
        ? storedOverrides.map((item, i) => (i === editingIndex ? nextOverride : item))
        : [...storedOverrides, nextOverride];

    setDialogOpen(false);
    setDraft(null);
    setEditingIndex(null);
    persistList(nextList);
  }

  const controlsDisabled = disabled || saveMutation.isPending;

  return (
    <Card data-testid="model-stat-buttons-card">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle>{t("builder.statButtons.title")}</CardTitle>
          <CardDescription>{t("builder.statButtons.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={controlsDisabled}
          data-testid="add-stat-button-btn"
          onClick={openAddDialog}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" aria-hidden={true} />
          <span>{t("builder.statButtons.addButton")}</span>
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        {storedOverrides.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
            <p className="text-sm font-medium text-foreground">
              {t("builder.statButtons.emptyTitle")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("builder.statButtons.emptyDescription")}
            </p>
          </div>
        ) : (
          <div className="space-y-2" data-testid="stat-buttons-list">
            {storedOverrides.map((item, idx) => {
              const Icon = ICON_COMPONENTS[item.icon ?? "link"] ?? Link2;
              const accent: StatButtonAccent = item.accent ?? "primary";
              const metricLabel = item.metric
                ? `${item.metric.toUpperCase()}${item.metricField ? `(${item.metricField})` : ""}`
                : "COUNT";

              return (
                <div
                  key={`${item.appApiName}.${item.modelApiName}.${item.filterFieldApiName}.${idx}`}
                  data-testid={`stat-btn-row-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md ${ACCENT_PREVIEW_CLASS[accent]}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden={true} />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {item.label ?? item.modelApiName}
                        </span>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {metricLabel}
                        </Badge>
                        {item.isCustom && (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("builder.statButtons.customBadge")}
                          </Badge>
                        )}
                        {item.hidden && (
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            {t("builder.statButtons.hiddenBadge")}
                          </Badge>
                        )}
                      </div>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {t("builder.statButtons.targetSummary", {
                          app: item.appApiName,
                          model: item.modelApiName,
                          field: item.filterFieldApiName,
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={controlsDisabled || idx === 0}
                      aria-label={t("builder.statButtons.moveUp")}
                      data-testid={`stat-btn-up-${idx}`}
                      onClick={() => handleMove(idx, "up")}
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden={true} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={controlsDisabled || idx === storedOverrides.length - 1}
                      aria-label={t("builder.statButtons.moveDown")}
                      data-testid={`stat-btn-down-${idx}`}
                      onClick={() => handleMove(idx, "down")}
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden={true} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={controlsDisabled}
                      aria-label={
                        item.hidden ? t("builder.statButtons.show") : t("builder.statButtons.hide")
                      }
                      data-testid={`stat-btn-toggle-${idx}`}
                      onClick={() => handleToggleHidden(idx)}
                    >
                      {item.hidden ? (
                        <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden={true} />
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      disabled={controlsDisabled}
                      aria-label={t("builder.statButtons.edit")}
                      data-testid={`stat-btn-edit-${idx}`}
                      onClick={() => openEditDialog(idx)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden={true} />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      disabled={controlsDisabled}
                      aria-label={t("builder.statButtons.delete")}
                      data-testid={`stat-btn-delete-${idx}`}
                      onClick={() => handleDelete(idx)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent
          className="max-h-[90vh] max-w-2xl overflow-y-auto"
          data-testid="stat-button-editor-dialog"
        >
          <DialogHeader>
            <DialogTitle>
              {editingIndex !== null
                ? t("builder.statButtons.dialogEditTitle")
                : t("builder.statButtons.dialogAddTitle")}
            </DialogTitle>
            <DialogDescription>{t("builder.statButtons.dialogDescription")}</DialogDescription>
          </DialogHeader>

          {draft && (
            <div className="space-y-4 py-2">
              {validationError && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {validationError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-app">{t("builder.statButtons.appLabel")}</Label>
                  <select
                    id="stat-btn-app"
                    data-testid="stat-btn-app-select"
                    value={draft.appApiName}
                    onChange={(e) => {
                      const nextApp = apps.find((a) => a.apiName === e.target.value);
                      setDraft({
                        ...draft,
                        appApiName: e.target.value,
                        modelApiName: nextApp?.models[0]?.apiName ?? "",
                        filterFieldApiName: "",
                        metricField: "",
                        domain: null,
                      });
                    }}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value="">{t("builder.statButtons.selectApp")}</option>
                    {apps.map((a) => (
                      <option key={a.id} value={a.apiName}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-model">{t("builder.statButtons.modelLabel")}</Label>
                  <select
                    id="stat-btn-model"
                    data-testid="stat-btn-model-select"
                    value={draft.modelApiName}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        modelApiName: e.target.value,
                        filterFieldApiName: "",
                        metricField: "",
                        domain: null,
                      })
                    }
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    <option value="">{t("builder.statButtons.selectModel")}</option>
                    {(selectedApp?.models ?? []).map((m) => (
                      <option key={m.id} value={m.apiName}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-link-field">
                    {t("builder.statButtons.linkFieldLabel")}
                  </Label>
                  {targetLinkFields.length > 0 ? (
                    <select
                      id="stat-btn-link-field"
                      data-testid="stat-btn-link-field"
                      value={draft.filterFieldApiName}
                      onChange={(e) => setDraft({ ...draft, filterFieldApiName: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                      <option value="">{t("builder.statButtons.selectField")}</option>
                      {targetLinkFields.map((f) => (
                        <option key={f.id} value={f.apiName}>
                          {t("builder.settings.fieldOptionLabel", {
                            label: f.label,
                            apiName: f.apiName,
                          })}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id="stat-btn-link-field"
                      data-testid="stat-btn-link-field"
                      value={draft.filterFieldApiName}
                      placeholder={t("builder.statButtons.linkFieldPlaceholder")}
                      onChange={(e) => setDraft({ ...draft, filterFieldApiName: e.target.value })}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-label">{t("builder.statButtons.labelLabel")}</Label>
                  <Input
                    id="stat-btn-label"
                    data-testid="stat-btn-label-input"
                    value={draft.label}
                    placeholder={t("builder.statButtons.labelPlaceholder")}
                    onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-icon">{t("builder.statButtons.iconLabel")}</Label>
                  <select
                    id="stat-btn-icon"
                    data-testid="stat-btn-icon-select"
                    value={draft.icon}
                    onChange={(e) => setDraft({ ...draft, icon: e.target.value })}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {ICON_OPTIONS.map((ic) => (
                      <option key={ic} value={ic}>
                        {t(`builder.statButtons.icons.${ic}`)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-accent">{t("builder.statButtons.accentLabel")}</Label>
                  <select
                    id="stat-btn-accent"
                    data-testid="stat-btn-accent-select"
                    value={draft.accent}
                    onChange={(e) =>
                      setDraft({ ...draft, accent: e.target.value as StatButtonAccent })
                    }
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {STAT_BUTTON_ACCENTS.map((ac) => (
                      <option key={ac} value={ac}>
                        {t(`builder.statButtons.accents.${ac}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="stat-btn-metric">{t("builder.statButtons.metricLabel")}</Label>
                  <select
                    id="stat-btn-metric"
                    data-testid="stat-btn-metric-select"
                    value={draft.metric}
                    onChange={(e) =>
                      setDraft({ ...draft, metric: e.target.value as StatButtonMetric })
                    }
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                  >
                    {STAT_BUTTON_METRICS.map((m) => (
                      <option key={m} value={m}>
                        {m === "count"
                          ? t("builder.statButtons.metricCount")
                          : m === "sum"
                            ? t("builder.statButtons.metricSum")
                            : t("builder.statButtons.metricAvg")}
                      </option>
                    ))}
                  </select>
                </div>

                {draft.metric !== "count" && (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="stat-btn-metric-field">
                        {t("builder.statButtons.metricFieldLabel")}
                      </Label>
                      {targetNumericFields.length > 0 ? (
                        <select
                          id="stat-btn-metric-field"
                          data-testid="stat-btn-metric-field-select"
                          value={draft.metricField}
                          onChange={(e) => setDraft({ ...draft, metricField: e.target.value })}
                          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                        >
                          <option value="">{t("builder.statButtons.selectField")}</option>
                          {targetNumericFields.map((f) => (
                            <option key={f.id} value={f.apiName}>
                              {t("builder.settings.fieldOptionLabel", {
                                label: f.label,
                                apiName: f.apiName,
                              })}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Input
                          id="stat-btn-metric-field"
                          data-testid="stat-btn-metric-field-select"
                          value={draft.metricField}
                          onChange={(e) => setDraft({ ...draft, metricField: e.target.value })}
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stat-btn-metric-format">
                        {t("builder.statButtons.metricFormatLabel")}
                      </Label>
                      <select
                        id="stat-btn-metric-format"
                        data-testid="stat-btn-metric-format-select"
                        value={draft.metricFormat}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            metricFormat: e.target.value as StatButtonMetricFormat,
                          })
                        }
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                      >
                        {STAT_BUTTON_METRIC_FORMATS.map((fmt) => (
                          <option key={fmt} value={fmt}>
                            {fmt === "currency"
                              ? t("builder.statButtons.formatCurrency")
                              : fmt === "percent"
                                ? t("builder.statButtons.formatPercent")
                                : t("builder.statButtons.formatNumber")}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    data-testid="stat-btn-open-single"
                    checked={draft.openSingleDirectly}
                    onChange={(e) => setDraft({ ...draft, openSingleDirectly: e.target.checked })}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  <span>{t("builder.statButtons.openSingleLabel")}</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    data-testid="stat-btn-hide-zero"
                    checked={draft.hideWhenZero}
                    onChange={(e) => setDraft({ ...draft, hideWhenZero: e.target.checked })}
                    className="h-4 w-4 rounded border-input text-primary"
                  />
                  <span>{t("builder.statButtons.hideWhenZeroLabel")}</span>
                </label>
              </div>

              <div className="space-y-1.5 border-t border-border pt-3">
                <Label>{t("builder.statButtons.domainLabel")}</Label>
                <VisualDomainBuilder
                  fields={targetDomainFields}
                  domain={draft.domain}
                  onChange={(next) => setDraft({ ...draft, domain: next })}
                  testIdPrefix="stat-btn-domain"
                />
              </div>

              <div className="space-y-1.5 border-t border-border pt-3">
                <Label>{t("builder.statButtons.visibleWhenLabel")}</Label>
                <VisualDomainBuilder
                  fields={parentDomainFields}
                  domain={draft.visibleWhen}
                  onChange={(next) => setDraft({ ...draft, visibleWhen: next })}
                  testIdPrefix="stat-btn-visible-when"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
              {t("builder.statButtons.cancel")}
            </Button>
            <Button type="button" data-testid="stat-btn-save-dialog-btn" onClick={handleApplyDraft}>
              {t("builder.statButtons.apply")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
