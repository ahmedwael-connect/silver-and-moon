import { API_NAME_PATTERN, FIELD_TYPES, type FieldType, type ModelScope } from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBlocker, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
import { mapBuilderError } from "@/features/builder/builder-errors";
import {
  createEmptyDraftField,
  type DraftField,
  type DraftModel,
  draftModelToCreateInput,
} from "@/features/builder/draft";
import { FieldEditorDialog } from "@/features/builder/FieldEditorDialog";
import { duplicateDraftField } from "@/features/builder/field-presets";
import { FieldPresetsDialog } from "@/features/builder/FieldPresetsDialog";
import { MODEL_BLUEPRINTS, type ModelBlueprintId } from "@/features/builder/model-blueprints";
import { ModelLivePreviewPane } from "@/features/builder/ModelLivePreviewPane";
import { slugifyApiName } from "@/features/builder/slugify";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { useUnsavedChanges } from "@/features/records/UnsavedChangesContext";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { createModel } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

type WizardStep = 1 | 2 | 3;

export function CreateModelWizardPage(): ReactElement {
  const { app: appApiName = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const overviewQuery = useMetaOverview();
  const { setFormDirty, isGuardBypassed } = useUnsavedChanges();

  const [step, setStep] = useState<WizardStep>(1);
  const [draft, setDraft] = useState<DraftModel>({
    label: "",
    apiName: "",
    apiNameTouched: false,
    scope: "company",
    fields: [],
  });
  const [basicsErrors, setBasicsErrors] = useState<{ label?: string; apiName?: string }>({});
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [selectedBlueprint, setSelectedBlueprint] = useState<ModelBlueprintId>("blank");
  const [quickLabel, setQuickLabel] = useState("");
  const [quickType, setQuickType] = useState<FieldType>("text");
  const [quickRequired, setQuickRequired] = useState(false);

  const allowNavigationRef = useRef(false);
  const stepHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const quickKeyCounterRef = useRef(0);

  const isDirty =
    draft.label.trim().length > 0 || draft.apiName.trim().length > 0 || draft.fields.length > 0;

  useEffect(() => {
    setFormDirty(isDirty);
    return () => setFormDirty(false);
  }, [isDirty, setFormDirty]);

  useEffect(() => {
    if (!isDirty) {
      return;
    }
    const handleBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const blocker = useBlocker(
    useCallback(
      ({
        currentLocation,
        nextLocation,
      }: {
        currentLocation: { pathname: string };
        nextLocation: { pathname: string };
      }) => {
        if (allowNavigationRef.current || isGuardBypassed() || !isDirty) {
          return false;
        }
        return currentLocation.pathname !== nextLocation.pathname;
      },
      [isDirty, isGuardBypassed],
    ),
  );

  useEffect(() => {
    stepHeadingRef.current?.focus();
  }, [step]);

  const currentApp = overviewQuery.data?.apps.find((a) => a.apiName === appApiName);
  const overviewApps = overviewQuery.data?.apps ?? [];

  const createMutation = useMutation({
    mutationFn: () => createModel(currentApp?.id ?? "", draftModelToCreateInput(draft)),
    onSuccess: async (created) => {
      toast.success(t("builder.wizard.createdToast"));
      allowNavigationRef.current = true;
      setFormDirty(false);
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      navigate(`/builder/apps/${appApiName}/models/${created.apiName}`, { replace: true });
    },
    onError: (err) => {
      const mapped = mapBuilderError(err, t);
      if (mapped.step === "basics") {
        setStep(1);
        setBasicsErrors((prev) => ({
          ...prev,
          ...(mapped.field === "apiName" ? { apiName: mapped.message } : {}),
        }));
      } else if (mapped.step === "fields") {
        setStep(2);
        setFieldsError(mapped.message);
      } else {
        setBannerError(mapped.message);
      }
    },
  });

  const existingApiNamesForEditor = useMemo(() => {
    return draft.fields.filter((_, idx) => idx !== editingIndex).map((f) => f.apiName);
  }, [draft.fields, editingIndex]);

  if (overviewQuery.isPending) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (!currentApp) {
    return <NotFoundPage />;
  }

  const validateBasics = (): boolean => {
    const errs: { label?: string; apiName?: string } = {};
    if (draft.label.trim().length === 0) {
      errs.label = t("builder.fieldEditor.errors.labelRequired");
    }
    const trimmedApi = draft.apiName.trim();
    if (trimmedApi.length === 0) {
      errs.apiName = t("builder.fieldEditor.errors.apiNameRequired");
    } else if (!API_NAME_PATTERN.test(trimmedApi)) {
      errs.apiName = t("builder.fieldEditor.errors.apiNameInvalid");
    }
    setBasicsErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const isBasicsValid =
    draft.label.trim().length > 0 && API_NAME_PATTERN.test(draft.apiName.trim());

  const showArabicGuidance =
    draft.label.trim().length > 0 &&
    !draft.apiNameTouched &&
    slugifyApiName(draft.label, "model") === "";

  const handleLabelChange = (label: string): void => {
    setBasicsErrors((prev) => {
      const next = { ...prev };
      delete next.label;
      if (!draft.apiNameTouched) {
        delete next.apiName;
      }
      return next;
    });
    setDraft((prev) => ({
      ...prev,
      label,
      ...(prev.apiNameTouched ? {} : { apiName: slugifyApiName(label, "model") }),
    }));
  };

  const moveField = (index: number, delta: -1 | 1): void => {
    const target = index + delta;
    if (target < 0 || target >= draft.fields.length) {
      return;
    }
    setDraft((prev) => {
      const next = [...prev.fields];
      const [item] = next.splice(index, 1);
      if (item) {
        next.splice(target, 0, item);
      }
      return { ...prev, fields: next };
    });
  };

  const removeField = (index: number): void => {
    setDraft((prev) => ({
      ...prev,
      fields: prev.fields.filter((_, idx) => idx !== index),
    }));
  };

  const handleSaveField = (field: DraftField): void => {
    setFieldsError(null);
    setDraft((prev) => {
      if (editingIndex === null) {
        return { ...prev, fields: [...prev.fields, field] };
      }
      return {
        ...prev,
        fields: prev.fields.map((f, idx) => (idx === editingIndex ? field : f)),
      };
    });
  };

  const handleInsertPresetFields = (fields: DraftField[]): void => {
    setFieldsError(null);
    setDraft((prev) => ({ ...prev, fields: [...prev.fields, ...fields] }));
    toast.success(t("builder.presets.insertedToast", { count: fields.length }));
  };

  const handleDuplicateField = (index: number): void => {
    const source = draft.fields[index];
    if (!source) return;
    setFieldsError(null);
    const existingNames = draft.fields.map((f) => f.apiName);
    const duplicated = duplicateDraftField(source, existingNames);
    setDraft((prev) => {
      const next = [...prev.fields];
      next.splice(index + 1, 0, duplicated);
      return { ...prev, fields: next };
    });
    toast.success(t("builder.presets.duplicatedToast", { apiName: duplicated.apiName }));
  };

  const handleSelectBlueprint = (blueprintId: ModelBlueprintId): void => {
    const bp = MODEL_BLUEPRINTS.find((item) => item.id === blueprintId);
    if (!bp) return;
    setSelectedBlueprint(bp.id);
    setFieldsError(null);
    setDraft((prev) => ({
      ...prev,
      scope: bp.defaultScope,
      fields: bp.buildFields(),
    }));
  };

  const handleQuickAddField = (): void => {
    const trimmedLabel = quickLabel.trim();
    if (trimmedLabel.length === 0) {
      return;
    }
    const existingSet = new Set(draft.fields.map((f) => f.apiName.toLowerCase()));
    const baseName = slugifyApiName(trimmedLabel, "field") || "field";
    let candidate = baseName;
    let suffix = 2;
    while (existingSet.has(candidate.toLowerCase())) {
      candidate = `${baseName}_${suffix}`;
      suffix += 1;
    }
    quickKeyCounterRef.current += 1;
    const newField = createEmptyDraftField(`quick_${quickKeyCounterRef.current}`, quickType);
    newField.label = trimmedLabel;
    newField.apiName = candidate;
    newField.apiNameTouched = true;
    newField.required = quickRequired;
    if (quickType === "select") {
      newField.selectOptions = [
        { value: "option_1", label: "Option 1", color: "secondary" },
        { value: "option_2", label: "Option 2", color: "info" },
      ];
    }
    setFieldsError(null);
    setDraft((prev) => ({ ...prev, fields: [...prev.fields, newField] }));
    setQuickLabel("");
    setQuickRequired(false);
  };

  return (
    <div className={step === 2 ? "mx-auto max-w-6xl space-y-6" : "mx-auto max-w-3xl space-y-6"}>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("builder.wizard.heading")}</h1>
        <nav aria-label={t("builder.wizard.heading")} className="mt-3 flex flex-wrap gap-2">
          {([1, 2, 3] as const).map((s) => {
            const stepLabel =
              s === 1
                ? t("builder.wizard.stepBasics")
                : s === 2
                  ? t("builder.wizard.stepFields")
                  : t("builder.wizard.stepReview");
            return (
              <Badge key={s} variant={step === s ? "default" : "outline"}>
                {stepLabel}
              </Badge>
            );
          })}
        </nav>
      </div>

      {bannerError && (
        <div
          role="alert"
          data-testid="wizard-banner-error"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {bannerError}
        </div>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>
            <h2
              ref={stepHeadingRef}
              tabIndex={-1}
              className="text-lg font-semibold leading-none tracking-tight focus:outline-none"
            >
              {t("builder.wizard.stepBasics")}
            </h2>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor="model-label">{t("builder.names.label")}</Label>
              <Input
                id="model-label"
                value={draft.label}
                aria-invalid={Boolean(basicsErrors.label)}
                aria-describedby={basicsErrors.label ? "model-label-err" : undefined}
                onChange={(e) => handleLabelChange(e.target.value)}
              />
              {basicsErrors.label && (
                <p id="model-label-err" role="alert" className="text-xs text-destructive">
                  {basicsErrors.label}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="model-api-name">{t("builder.names.apiName")}</Label>
              <Input
                id="model-api-name"
                value={draft.apiName}
                className="font-mono"
                aria-invalid={Boolean(basicsErrors.apiName)}
                aria-describedby={
                  basicsErrors.apiName ? "model-api-name-err" : "model-api-name-help"
                }
                onChange={(e) => {
                  setBasicsErrors((prev) => {
                    const next = { ...prev };
                    delete next.apiName;
                    return next;
                  });
                  setDraft((prev) => ({
                    ...prev,
                    apiName: e.target.value,
                    apiNameTouched: true,
                  }));
                }}
              />
              <p id="model-api-name-help" className="text-xs text-muted-foreground">
                {showArabicGuidance
                  ? t("builder.names.arabicGuidance")
                  : t("builder.names.apiNameHelp")}
              </p>
              {basicsErrors.apiName && (
                <p
                  id="model-api-name-err"
                  role="alert"
                  data-testid="model-api-name-err"
                  className="text-xs text-destructive"
                >
                  {basicsErrors.apiName}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="space-y-0.5">
                <div className="text-sm font-medium">{t("builder.blueprints.heading")}</div>
                <p className="text-xs text-muted-foreground">{t("builder.blueprints.subtitle")}</p>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {MODEL_BLUEPRINTS.map((bp) => {
                  const isSelected = selectedBlueprint === bp.id;
                  return (
                    <button
                      key={bp.id}
                      type="button"
                      data-testid={`model-blueprint-${bp.id}`}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectBlueprint(bp.id)}
                      className={`rounded-lg border p-3 text-start transition-colors ${
                        isSelected
                          ? "border-primary bg-primary/5 ring-1 ring-primary"
                          : "border-border hover:bg-accent/40"
                      }`}
                    >
                      <div className="text-sm font-medium">{t(bp.labelKey)}</div>
                      <p className="mt-1 text-xs text-muted-foreground">{t(bp.descriptionKey)}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("builder.wizard.scopeLabel")}</legend>
              {(["company", "shared"] as const).map((sc: ModelScope) => (
                <label
                  key={sc}
                  className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3 hover:bg-accent/40"
                >
                  <input
                    id={`scope-${sc}`}
                    type="radio"
                    name="model-scope"
                    value={sc}
                    checked={draft.scope === sc}
                    onChange={() => setDraft((prev) => ({ ...prev, scope: sc }))}
                    className="mt-1 h-4 w-4"
                  />
                  <div>
                    <div className="text-sm font-medium">
                      {sc === "company"
                        ? t("builder.wizard.scopeCompanyTitle")
                        : t("builder.wizard.scopeSharedTitle")}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {sc === "company"
                        ? t("builder.wizard.scopeCompanyDesc")
                        : t("builder.wizard.scopeSharedDesc")}
                    </p>
                  </div>
                </label>
              ))}
              <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("builder.wizard.scopeImmutableWarning")}</span>
              </p>
            </fieldset>

            <div className="flex justify-end">
              <Button
                type="button"
                data-testid="wizard-next-btn"
                onClick={() => {
                  if (validateBasics()) {
                    setStep(2);
                  }
                }}
              >
                {t("builder.wizard.next")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4">
              <h2
                ref={stepHeadingRef}
                tabIndex={-1}
                className="text-lg font-semibold leading-none tracking-tight focus:outline-none"
              >
                {t("builder.wizard.stepFields")}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="wizard-insert-preset-btn"
                  onClick={() => setPresetsOpen(true)}
                >
                  <Layers className="me-1.5 h-4 w-4" aria-hidden="true" />
                  <span>{t("builder.presets.insertButton")}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  data-testid="wizard-add-field-btn"
                  onClick={() => {
                    setEditingIndex(null);
                    setEditorOpen(true);
                  }}
                >
                  <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
                  <span>{t("builder.wizard.addField")}</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                data-testid="quick-add-field-bar"
                className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 p-2.5"
              >
                <Input
                  data-testid="quick-add-field-label"
                  value={quickLabel}
                  placeholder={t("builder.quickAdd.labelPlaceholder")}
                  className="min-w-[160px] flex-1 bg-background"
                  onChange={(e) => setQuickLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleQuickAddField();
                    }
                  }}
                />
                <select
                  data-testid="quick-add-field-type"
                  aria-label={t("builder.quickAdd.typeAria")}
                  value={quickType}
                  onChange={(e) => setQuickType(e.target.value as FieldType)}
                  className="flex h-9 rounded-md border border-input bg-background px-2.5 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {FIELD_TYPES.filter(
                    (ft) => ft !== "one_to_many" && ft !== "many_to_one" && ft !== "many_to_many",
                  ).map((ft) => (
                    <option key={ft} value={ft}>
                      {t(`builder.fieldEditor.types.${ft}`)}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={quickRequired}
                    onChange={(e) => setQuickRequired(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.quickAdd.required")}</span>
                </label>
                <Button
                  type="button"
                  size="sm"
                  data-testid="quick-add-field-btn"
                  disabled={quickLabel.trim().length === 0}
                  onClick={handleQuickAddField}
                >
                  <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("builder.quickAdd.addButton")}</span>
                </Button>
              </div>

              {fieldsError && (
                <div
                  role="alert"
                  data-testid="wizard-fields-error"
                  className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {fieldsError}
                </div>
              )}

              {draft.fields.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("builder.wizard.noFieldsHint")}</p>
              ) : (
                <ul className="space-y-2">
                  {draft.fields.map((field, idx) => (
                    <li
                      key={field.clientKey}
                      data-testid={`draft-field-row-${field.apiName}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{field.label}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {field.apiName}
                          </span>
                          <Badge variant="outline">
                            {t(`builder.fieldEditor.types.${field.type}`)}
                          </Badge>
                          {field.required && (
                            <Badge variant="secondary">
                              {t("builder.fieldEditor.requiredLabel")}
                            </Badge>
                          )}
                          {field.unique && (
                            <Badge variant="secondary">
                              {t("builder.fieldEditor.uniqueLabel")}
                            </Badge>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={idx === 0}
                          aria-label={`${t("builder.wizard.moveUp")} ${field.label}`}
                          data-testid={`move-field-up-${idx}`}
                          onClick={() => moveField(idx, -1)}
                        >
                          <ArrowUp className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={idx === draft.fields.length - 1}
                          aria-label={`${t("builder.wizard.moveDown")} ${field.label}`}
                          data-testid={`move-field-down-${idx}`}
                          onClick={() => moveField(idx, 1)}
                        >
                          <ArrowDown className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("builder.presets.duplicateField")} ${field.label}`}
                          data-testid={`duplicate-field-${idx}`}
                          onClick={() => handleDuplicateField(idx)}
                        >
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("builder.wizard.editField")} ${field.label}`}
                          data-testid={`edit-field-${idx}`}
                          onClick={() => {
                            setEditingIndex(idx);
                            setEditorOpen(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`${t("builder.wizard.removeField")} ${field.label}`}
                          data-testid={`remove-field-${idx}`}
                          onClick={() => removeField(idx)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <div className="flex justify-between">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="wizard-prev-btn"
                  onClick={() => setStep(1)}
                >
                  {t("builder.wizard.previous")}
                </Button>
                <Button type="button" data-testid="wizard-next-btn" onClick={() => setStep(3)}>
                  {t("builder.wizard.next")}
                </Button>
              </div>
            </CardContent>
          </Card>

          <aside className="xl:sticky xl:top-4">
            <ModelLivePreviewPane
              modelLabel={draft.label || t("builder.wizard.heading")}
              modelApiName={draft.apiName || "new_model"}
              fields={draft.fields.map((field) => ({
                id: field.clientKey,
                field,
                isNew: true,
              }))}
            />
          </aside>
        </div>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>
            <h2
              ref={stepHeadingRef}
              tabIndex={-1}
              className="text-lg font-semibold leading-none tracking-tight focus:outline-none"
            >
              {t("builder.wizard.stepReview")}
            </h2>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1 rounded-md border border-border p-3 text-sm">
              <div className="font-medium">{t("builder.wizard.reviewBasics")}</div>
              <div className="flex flex-wrap items-center gap-2">
                <span>{draft.label}</span>
                <span className="font-mono text-xs text-muted-foreground">{draft.apiName}</span>
                <Badge variant="secondary">
                  {draft.scope === "company"
                    ? t("builder.models.scopeCompany")
                    : t("builder.models.scopeShared")}
                </Badge>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-sm font-medium">
                {t("builder.wizard.reviewFields", { count: draft.fields.length })}
              </div>
              <ul className="space-y-1 text-sm">
                {draft.fields.map((f) => (
                  <li
                    key={f.clientKey}
                    className="flex items-center justify-between rounded border border-border px-3 py-1.5"
                  >
                    <span className="flex items-center gap-2">
                      <span>{f.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">{f.apiName}</span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {t(`builder.fieldEditor.types.${f.type}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex justify-between">
              <Button
                type="button"
                variant="outline"
                data-testid="wizard-prev-btn"
                disabled={createMutation.isPending}
                onClick={() => setStep(2)}
              >
                {t("builder.wizard.previous")}
              </Button>
              <Button
                type="button"
                data-testid="wizard-create-btn"
                disabled={!isBasicsValid || createMutation.isPending}
                onClick={() => {
                  setBannerError(null);
                  createMutation.mutate();
                }}
              >
                {createMutation.isPending
                  ? t("builder.wizard.creating")
                  : t("builder.wizard.createButton")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <FieldPresetsDialog
        open={presetsOpen}
        onOpenChange={setPresetsOpen}
        existingApiNames={draft.fields.map((f) => f.apiName)}
        onInsertFields={handleInsertPresetFields}
      />

      <FieldEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        initialField={editingIndex !== null ? (draft.fields[editingIndex] ?? null) : null}
        isEditing={editingIndex !== null}
        modelScope={draft.scope}
        existingApiNames={existingApiNamesForEditor}
        siblingFields={draft.fields
          .filter((_, idx) => idx !== editingIndex)
          .map((f) => ({
            apiName: f.apiName,
            label: f.label,
            type: f.type,
            config: {
              ...(f.formula ? { formula: f.formula } : {}),
              ...(f.type === "select"
                ? {
                    options: f.selectOptions
                      .filter((o) => o.value.trim().length > 0)
                      .map((o) => ({ value: o.value, label: o.label, color: o.color })),
                  }
                : {}),
            },
          }))}
        overviewApps={overviewApps}
        appId={currentApp.id}
        onSave={handleSaveField}
      />

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(next) => {
          if (!next) {
            blocker.reset?.();
          }
        }}
      >
        <DialogContent data-testid="unsaved-blocker-dialog">
          <DialogHeader>
            <DialogTitle>{t("form.unsavedDialog.title")}</DialogTitle>
            <DialogDescription>{t("form.unsavedDialog.description")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              data-testid="unsaved-stay-btn"
              onClick={() => blocker.reset?.()}
            >
              {t("form.actions.stay")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="unsaved-leave-btn"
              onClick={() => {
                allowNavigationRef.current = true;
                blocker.proceed?.();
              }}
            >
              {t("form.actions.leave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
