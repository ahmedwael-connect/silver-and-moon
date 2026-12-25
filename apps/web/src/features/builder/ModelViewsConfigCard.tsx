import {
  DECORATION_TONES,
  type DecorationTone,
  type FieldDto,
  type FilterNode,
  FilterNodeSchema,
  MAX_KANBAN_CARD_FIELDS,
  MAX_ROW_DECORATIONS,
  MODEL_DEFAULT_VIEWS,
  type ModelDefaultView,
  type ModelViewConfig,
  type ModelWithFieldsDto,
  type RowDecorationRule,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DECORATION_TONE_SWATCH_CLASS } from "@/features/records/decorations";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { updateModelSettings } from "@/lib/api/meta";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

export interface ModelViewsConfigCardProps {
  model: ModelWithFieldsDto;
  disabled?: boolean;
  onReloadModel?: () => Promise<void>;
}

interface DraftDecorationRule {
  id: string;
  label: string;
  conditionJson: string;
  tone: DecorationTone;
  bold: boolean;
  strikethrough: boolean;
}

interface ViewsConfigFormState {
  defaultView: ModelDefaultView | "";
  defaultSortField: string;
  defaultSortDir: "asc" | "desc" | "";
  defaultGroupBy: string;
  rules: DraftDecorationRule[];
  kanbanGroupByField: string;
  kanbanCardTitleField: string;
  kanbanCardSubtitleField: string;
  kanbanCardFields: string[];
  kanbanSubtotalField: string;
  calendarDateField: string;
  calendarEndDateField: string;
  calendarTitleField: string;
  calendarColorField: string;
}

const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-50";

function viewConfigToFormState(config: ModelViewConfig | null | undefined): ViewsConfigFormState {
  const rules: DraftDecorationRule[] = (config?.rowDecorations ?? []).map((rule, idx) => ({
    id: `rule-${idx}`,
    label: rule.label ?? "",
    conditionJson: JSON.stringify(rule.condition),
    tone: rule.tone,
    bold: Boolean(rule.bold),
    strikethrough: Boolean(rule.strikethrough),
  }));
  return {
    defaultView: config?.defaultView ?? "",
    defaultSortField: config?.defaultSortField ?? "",
    defaultSortDir: config?.defaultSortDir ?? "",
    defaultGroupBy: config?.defaultGroupBy ?? "",
    rules,
    kanbanGroupByField: config?.kanban?.groupByField ?? "",
    kanbanCardTitleField: config?.kanban?.cardTitleField ?? "",
    kanbanCardSubtitleField: config?.kanban?.cardSubtitleField ?? "",
    kanbanCardFields: config?.kanban?.cardFields ? [...config.kanban.cardFields] : [],
    kanbanSubtotalField: config?.kanban?.subtotalField ?? "",
    calendarDateField: config?.calendar?.dateField ?? "",
    calendarEndDateField: config?.calendar?.endDateField ?? "",
    calendarTitleField: config?.calendar?.titleField ?? "",
    calendarColorField: config?.calendar?.colorField ?? "",
  };
}

function validateConditionJson(
  raw: string,
  t: (key: string) => string,
): { node: FilterNode | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { node: null, error: t("builder.viewsConfig.decorations.conditionInvalidJson") };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { node: null, error: t("builder.viewsConfig.decorations.conditionInvalidJson") };
  }
  const result = FilterNodeSchema.safeParse(parsed);
  if (!result.success) {
    return { node: null, error: t("builder.viewsConfig.decorations.conditionInvalidNode") };
  }
  return { node: result.data, error: null };
}

function formStateToViewConfig(
  form: ViewsConfigFormState,
  parsedRules: RowDecorationRule[],
): ModelViewConfig | null {
  const kanban: NonNullable<ModelViewConfig["kanban"]> = {};
  if (form.kanbanGroupByField) kanban.groupByField = form.kanbanGroupByField;
  if (form.kanbanCardTitleField) kanban.cardTitleField = form.kanbanCardTitleField;
  if (form.kanbanCardSubtitleField) kanban.cardSubtitleField = form.kanbanCardSubtitleField;
  if (form.kanbanCardFields.length > 0) kanban.cardFields = form.kanbanCardFields;
  if (form.kanbanSubtotalField) kanban.subtotalField = form.kanbanSubtotalField;

  const calendar: NonNullable<ModelViewConfig["calendar"]> = {};
  if (form.calendarDateField) calendar.dateField = form.calendarDateField;
  if (form.calendarEndDateField) calendar.endDateField = form.calendarEndDateField;
  if (form.calendarTitleField) calendar.titleField = form.calendarTitleField;
  if (form.calendarColorField) calendar.colorField = form.calendarColorField;

  const next: ModelViewConfig = {};
  if (form.defaultView) next.defaultView = form.defaultView;
  if (form.defaultSortField) next.defaultSortField = form.defaultSortField;
  if (form.defaultSortDir) next.defaultSortDir = form.defaultSortDir;
  if (form.defaultGroupBy) next.defaultGroupBy = form.defaultGroupBy;
  if (parsedRules.length > 0) next.rowDecorations = parsedRules;
  if (Object.keys(kanban).length > 0) next.kanban = kanban;
  if (Object.keys(calendar).length > 0) next.calendar = calendar;

  return Object.keys(next).length > 0 ? next : null;
}

function getActiveFields(fields: readonly FieldDto[]): FieldDto[] {
  return fields
    .filter((f) => f.status === "active")
    .slice()
    .sort((a, b) =>
      a.position !== b.position ? a.position - b.position : a.apiName.localeCompare(b.apiName),
    );
}

export function ModelViewsConfigCard({
  model,
  disabled = false,
  onReloadModel,
}: ModelViewsConfigCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const initialConfig = model.settings?.viewConfig ?? null;
  const initialForm = useMemo(() => viewConfigToFormState(initialConfig), [initialConfig]);
  const [form, setForm] = useState<ViewsConfigFormState>(initialForm);
  const [ruleCounter, setRuleCounter] = useState(() => initialForm.rules.length);

  useEffect(() => {
    setForm(initialForm);
  }, [initialForm, model.id, model.revision]);

  const activeFields = useMemo(() => getActiveFields(model.fields), [model.fields]);
  const selectFields = useMemo(
    () => activeFields.filter((f) => f.type === "select"),
    [activeFields],
  );
  const dateFields = useMemo(
    () => activeFields.filter((f) => f.type === "date" || f.type === "datetime"),
    [activeFields],
  );
  const numericFields = useMemo(
    () => activeFields.filter((f) => f.type === "number" || f.type === "decimal"),
    [activeFields],
  );
  const groupableFields = useMemo(
    () => activeFields.filter((f) => f.type === "select" || f.type === "many_to_one"),
    [activeFields],
  );

  const ruleValidations = useMemo(
    () => form.rules.map((r) => validateConditionJson(r.conditionJson, t)),
    [form.rules, t],
  );
  const hasInvalidRule = ruleValidations.some((v) => v.error !== null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const parsedRules: RowDecorationRule[] = [];
      for (let i = 0; i < form.rules.length; i += 1) {
        const draft = form.rules[i];
        const validation = ruleValidations[i];
        if (!draft || !validation?.node) continue;
        const rule: RowDecorationRule = {
          condition: validation.node,
          tone: draft.tone,
        };
        const trimmedLabel = draft.label.trim();
        if (trimmedLabel) rule.label = trimmedLabel;
        if (draft.bold) rule.bold = true;
        if (draft.strikethrough) rule.strikethrough = true;
        parsedRules.push(rule);
      }
      const viewConfig = formStateToViewConfig(form, parsedRules);
      return updateModelSettings(model.id, {
        baseRevision: model.revision,
        viewConfig,
      });
    },
    onSuccess: async (updated) => {
      clearCatalogEtagCache();
      toast.success(t("builder.viewsConfig.savedToast", { revision: updated.revision }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(model.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(model.id) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() }),
        queryClient.invalidateQueries({ queryKey: ["catalog"] }),
      ]);
      if (onReloadModel) {
        await onReloadModel();
      }
    },
    onError: (err) => {
      toast.error(getErrorMessage(t, err) || t("builder.viewsConfig.saveError"));
    },
  });

  const controlsDisabled = disabled || saveMutation.isPending;

  const handleAddRule = (): void => {
    if (form.rules.length >= MAX_ROW_DECORATIONS) return;
    const defaultField = activeFields[0]?.apiName ?? "status";
    const nextIdx = ruleCounter + 1;
    setRuleCounter(nextIdx);
    setForm((prev) => ({
      ...prev,
      rules: [
        ...prev.rules,
        {
          id: `rule-new-${nextIdx}`,
          label: "",
          conditionJson: JSON.stringify({ field: defaultField, op: "eq", value: "" }),
          tone: "warning",
          bold: false,
          strikethrough: false,
        },
      ],
    }));
  };

  const handleRemoveRule = (id: string): void => {
    setForm((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== id),
    }));
  };

  const handleMoveRule = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= form.rules.length) return;
    setForm((prev) => {
      const next = [...prev.rules];
      const [moved] = next.splice(index, 1);
      if (moved) {
        next.splice(target, 0, moved);
      }
      return { ...prev, rules: next };
    });
  };

  const handleUpdateRule = (id: string, patch: Partial<DraftDecorationRule>): void => {
    setForm((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  const handleToggleKanbanCardField = (apiName: string): void => {
    setForm((prev) => {
      const exists = prev.kanbanCardFields.includes(apiName);
      if (exists) {
        return {
          ...prev,
          kanbanCardFields: prev.kanbanCardFields.filter((f) => f !== apiName),
        };
      }
      if (prev.kanbanCardFields.length >= MAX_KANBAN_CARD_FIELDS) {
        return prev;
      }
      return {
        ...prev,
        kanbanCardFields: [...prev.kanbanCardFields, apiName],
      };
    });
  };

  return (
    <Card id="model-views-config-card" data-testid="model-views-config-card">
      <CardHeader>
        <CardTitle>{t("builder.viewsConfig.heading")}</CardTitle>
        <CardDescription>{t("builder.viewsConfig.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Section 1: List Defaults */}
        <section className="space-y-3" aria-labelledby="views-config-defaults-heading">
          <h3 id="views-config-defaults-heading" className="text-sm font-semibold text-foreground">
            {t("builder.viewsConfig.sections.defaults")}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="vc-default-view">{t("builder.viewsConfig.defaultViewLabel")}</Label>
              <select
                id="vc-default-view"
                data-testid="vc-default-view"
                value={form.defaultView}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    defaultView: e.target.value as ModelDefaultView | "",
                  }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {MODEL_DEFAULT_VIEWS.map((view) => (
                  <option key={view} value={view}>
                    {t(`builder.viewsConfig.views.${view}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-default-sort-field">
                {t("builder.viewsConfig.defaultSortFieldLabel")}
              </Label>
              <select
                id="vc-default-sort-field"
                data-testid="vc-default-sort-field"
                value={form.defaultSortField}
                disabled={controlsDisabled}
                onChange={(e) => setForm((prev) => ({ ...prev, defaultSortField: e.target.value }))}
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                <option value="createdAt">{t("builder.viewsConfig.systemCreatedAt")}</option>
                <option value="updatedAt">{t("builder.viewsConfig.systemUpdatedAt")}</option>
                {activeFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-default-sort-dir">
                {t("builder.viewsConfig.defaultSortDirLabel")}
              </Label>
              <select
                id="vc-default-sort-dir"
                data-testid="vc-default-sort-dir"
                value={form.defaultSortDir}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    defaultSortDir: e.target.value as "asc" | "desc" | "",
                  }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                <option value="asc">{t("builder.viewsConfig.sortDirs.asc")}</option>
                <option value="desc">{t("builder.viewsConfig.sortDirs.desc")}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-default-group-by">
                {t("builder.viewsConfig.defaultGroupByLabel")}
              </Label>
              <select
                id="vc-default-group-by"
                data-testid="vc-default-group-by"
                value={form.defaultGroupBy}
                disabled={controlsDisabled}
                onChange={(e) => setForm((prev) => ({ ...prev, defaultGroupBy: e.target.value }))}
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {groupableFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* Section 2: Conditional Row & Card Decorations */}
        <section className="space-y-3" aria-labelledby="views-config-decorations-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3
                id="views-config-decorations-heading"
                className="text-sm font-semibold text-foreground"
              >
                {t("builder.viewsConfig.sections.decorations")}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t("builder.viewsConfig.decorations.hint", { max: MAX_ROW_DECORATIONS })}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="vc-add-rule-btn"
              disabled={controlsDisabled || form.rules.length >= MAX_ROW_DECORATIONS}
              onClick={handleAddRule}
            >
              <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.viewsConfig.decorations.addRule")}</span>
            </Button>
          </div>

          {form.rules.length >= MAX_ROW_DECORATIONS && (
            <p className="text-xs text-muted-foreground">
              {t("builder.viewsConfig.decorations.maxReached", { max: MAX_ROW_DECORATIONS })}
            </p>
          )}

          {form.rules.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
              {t("builder.viewsConfig.decorations.empty")}
            </p>
          ) : (
            <div className="space-y-3">
              {form.rules.map((rule, index) => {
                const validation = ruleValidations[index];
                return (
                  <div
                    key={rule.id}
                    data-testid={`vc-rule-${index}`}
                    className="space-y-3 rounded-lg border border-border bg-muted/20 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        {t("builder.viewsConfig.decorations.ruleNumber", { index: index + 1 })}
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={controlsDisabled || index === 0}
                          aria-label={t("builder.viewsConfig.decorations.moveUp")}
                          data-testid={`vc-rule-up-${index}`}
                          onClick={() => handleMoveRule(index, -1)}
                          className="h-7 w-7 p-0"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={controlsDisabled || index === form.rules.length - 1}
                          aria-label={t("builder.viewsConfig.decorations.moveDown")}
                          data-testid={`vc-rule-down-${index}`}
                          onClick={() => handleMoveRule(index, 1)}
                          className="h-7 w-7 p-0"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={controlsDisabled}
                          aria-label={t("builder.viewsConfig.decorations.remove")}
                          data-testid={`vc-rule-remove-${index}`}
                          onClick={() => handleRemoveRule(rule.id)}
                          className="h-7 w-7 p-0 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor={`vc-rule-label-${index}`}>
                          {t("builder.viewsConfig.decorations.labelLabel")}
                        </Label>
                        <Input
                          id={`vc-rule-label-${index}`}
                          data-testid={`vc-rule-label-${index}`}
                          value={rule.label}
                          disabled={controlsDisabled}
                          placeholder={t("builder.viewsConfig.decorations.labelPlaceholder")}
                          onChange={(e) => handleUpdateRule(rule.id, { label: e.target.value })}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`vc-rule-tone-${index}`}>
                          {t("builder.viewsConfig.decorations.toneLabel")}
                        </Label>
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-4 w-4 shrink-0 rounded-full border border-border",
                              DECORATION_TONE_SWATCH_CLASS[rule.tone],
                            )}
                          />
                          <select
                            id={`vc-rule-tone-${index}`}
                            data-testid={`vc-rule-tone-${index}`}
                            value={rule.tone}
                            disabled={controlsDisabled}
                            onChange={(e) =>
                              handleUpdateRule(rule.id, {
                                tone: e.target.value as DecorationTone,
                              })
                            }
                            className={SELECT_CLASS}
                          >
                            {DECORATION_TONES.map((tone) => (
                              <option key={tone} value={tone}>
                                {t(`builder.viewsConfig.decorations.tones.${tone}`)}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor={`vc-rule-condition-${index}`}>
                        {t("builder.viewsConfig.decorations.conditionLabel")}
                      </Label>
                      <Input
                        id={`vc-rule-condition-${index}`}
                        data-testid={`vc-rule-condition-${index}`}
                        value={rule.conditionJson}
                        disabled={controlsDisabled}
                        aria-invalid={Boolean(validation?.error)}
                        placeholder={t("builder.viewsConfig.decorations.conditionPlaceholder")}
                        onChange={(e) =>
                          handleUpdateRule(rule.id, { conditionJson: e.target.value })
                        }
                        className="font-mono text-xs"
                      />
                      {validation?.error && (
                        <p role="alert" className="text-xs text-destructive">
                          {validation.error}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          data-testid={`vc-rule-bold-${index}`}
                          checked={rule.bold}
                          disabled={controlsDisabled}
                          onChange={(e) => handleUpdateRule(rule.id, { bold: e.target.checked })}
                          className="h-4 w-4 rounded border-input"
                        />
                        <span>{t("builder.viewsConfig.decorations.boldLabel")}</span>
                      </label>

                      <label className="inline-flex items-center gap-2 text-xs text-foreground">
                        <input
                          type="checkbox"
                          data-testid={`vc-rule-strike-${index}`}
                          checked={rule.strikethrough}
                          disabled={controlsDisabled}
                          onChange={(e) =>
                            handleUpdateRule(rule.id, { strikethrough: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-input"
                        />
                        <span>{t("builder.viewsConfig.decorations.strikethroughLabel")}</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Section 3: Kanban Card Configuration */}
        <section className="space-y-3" aria-labelledby="views-config-kanban-heading">
          <h3 id="views-config-kanban-heading" className="text-sm font-semibold text-foreground">
            {t("builder.viewsConfig.sections.kanban")}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="vc-kanban-groupby">
                {t("builder.viewsConfig.kanban.groupByLabel")}
              </Label>
              <select
                id="vc-kanban-groupby"
                data-testid="vc-kanban-groupby"
                value={form.kanbanGroupByField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, kanbanGroupByField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {selectFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-kanban-title">
                {t("builder.viewsConfig.kanban.cardTitleLabel")}
              </Label>
              <select
                id="vc-kanban-title"
                data-testid="vc-kanban-title"
                value={form.kanbanCardTitleField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, kanbanCardTitleField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {activeFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-kanban-subtitle">
                {t("builder.viewsConfig.kanban.cardSubtitleLabel")}
              </Label>
              <select
                id="vc-kanban-subtitle"
                data-testid="vc-kanban-subtitle"
                value={form.kanbanCardSubtitleField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, kanbanCardSubtitleField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {activeFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-kanban-subtotal">
                {t("builder.viewsConfig.kanban.subtotalLabel")}
              </Label>
              <select
                id="vc-kanban-subtotal"
                data-testid="vc-kanban-subtotal"
                value={form.kanbanSubtotalField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, kanbanSubtotalField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {numericFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t("builder.viewsConfig.kanban.cardFieldsLabel", { max: MAX_KANBAN_CARD_FIELDS })}
            </span>
            <div className="flex flex-wrap gap-3">
              {activeFields.map((f) => {
                const checked = form.kanbanCardFields.includes(f.apiName);
                const disabledCheck =
                  controlsDisabled ||
                  (!checked && form.kanbanCardFields.length >= MAX_KANBAN_CARD_FIELDS);
                return (
                  <label
                    key={f.apiName}
                    className="inline-flex items-center gap-1.5 text-xs text-foreground"
                  >
                    <input
                      type="checkbox"
                      data-testid={`vc-kanban-card-field-${f.apiName}`}
                      checked={checked}
                      disabled={disabledCheck}
                      onChange={() => handleToggleKanbanCardField(f.apiName)}
                      className="h-4 w-4 rounded border-input"
                    />
                    <span>{f.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 4: Calendar Configuration */}
        <section className="space-y-3" aria-labelledby="views-config-calendar-heading">
          <h3 id="views-config-calendar-heading" className="text-sm font-semibold text-foreground">
            {t("builder.viewsConfig.sections.calendar")}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="vc-calendar-date">
                {t("builder.viewsConfig.calendar.dateFieldLabel")}
              </Label>
              <select
                id="vc-calendar-date"
                data-testid="vc-calendar-date"
                value={form.calendarDateField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, calendarDateField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {dateFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-calendar-end-date">
                {t("builder.viewsConfig.calendar.endDateFieldLabel")}
              </Label>
              <select
                id="vc-calendar-end-date"
                data-testid="vc-calendar-end-date"
                value={form.calendarEndDateField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, calendarEndDateField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {dateFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-calendar-title">
                {t("builder.viewsConfig.calendar.titleFieldLabel")}
              </Label>
              <select
                id="vc-calendar-title"
                data-testid="vc-calendar-title"
                value={form.calendarTitleField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, calendarTitleField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {activeFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vc-calendar-color">
                {t("builder.viewsConfig.calendar.colorFieldLabel")}
              </Label>
              <select
                id="vc-calendar-color"
                data-testid="vc-calendar-color"
                value={form.calendarColorField}
                disabled={controlsDisabled}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, calendarColorField: e.target.value }))
                }
                className={SELECT_CLASS}
              >
                <option value="">{t("builder.viewsConfig.noneOption")}</option>
                {selectFields.map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={controlsDisabled}
            data-testid="vc-reset-btn"
            onClick={() => setForm(initialForm)}
          >
            {t("builder.viewsConfig.reset")}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={controlsDisabled || hasInvalidRule}
            data-testid="vc-save-btn"
            onClick={() => saveMutation.mutate()}
          >
            {saveMutation.isPending
              ? t("builder.viewsConfig.saving")
              : t("builder.viewsConfig.save")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
