import {
  API_NAME_PATTERN,
  type CreateFieldInput,
  type FieldType,
  type FilterNode,
  type ModelScope,
  type ModelWithFieldsDto,
  type OnDeleteAction,
  type OneToManyWizardInput,
  type OneToManyWizardResult,
  type OverviewAppDto,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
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
import { formatOptionLabel } from "@/features/builder/automation/automation-helpers";
import { slugifyApiName } from "@/features/builder/slugify";
import {
  type DomainFieldOption,
  VisualDomainBuilder,
} from "@/features/builder/VisualDomainBuilder";
import { fetchModelDetail, runOneToManyWizard } from "@/lib/api/meta";
import { ApiError, getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface OneToManyWizardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parentModel: ModelWithFieldsDto;
  overviewApps: OverviewAppDto[];
  onCompleted?: (result: OneToManyWizardResult) => void;
}

type WizardMode = "existing_model" | "new_child_model";

interface InlineChildField {
  key: string;
  label: string;
  apiName: string;
  apiNameTouched: boolean;
  type: "text" | "number" | "decimal" | "boolean" | "date" | "select" | "many_to_one";
  required: boolean;
  optionsRaw?: string;
  targetModelId?: string;
  formula?: string;
}

const INLINE_FIELD_TYPES: readonly InlineChildField["type"][] = [
  "text",
  "number",
  "decimal",
  "boolean",
  "date",
  "select",
  "many_to_one",
];

function supportsInlineFormula(type: InlineChildField["type"]): boolean {
  return type === "text" || type === "number" || type === "decimal" || type === "boolean";
}

export function OneToManyWizardDialog({
  open,
  onOpenChange,
  parentModel,
  overviewApps,
  onCompleted,
}: OneToManyWizardDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<WizardMode>("existing_model");

  // Parent o2m field
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldApiName, setFieldApiName] = useState("");
  const [fieldApiNameTouched, setFieldApiNameTouched] = useState(false);
  const [widget, setWidget] = useState<"table" | "cards">("table");
  const [domain, setDomain] = useState<FilterNode | null>(null);
  const [selectedColumns, setSelectedColumns] = useState<string[]>([]);
  const [selectedSumColumns, setSelectedSumColumns] = useState<string[]>([]);
  const [allowLinkExisting, setAllowLinkExisting] = useState(true);
  const [allowCreateNew, setAllowCreateNew] = useState(true);
  const [allowReassign, setAllowReassign] = useState(false);

  // Mode A: existing model
  const [targetModelId, setTargetModelId] = useState("");
  const [inverseChoice, setInverseChoice] = useState<"existing" | "auto">("auto");
  const [inverseFieldId, setInverseFieldId] = useState("");
  const [autoInverseLabel, setAutoInverseLabel] = useState("");
  const [autoInverseApiName, setAutoInverseApiName] = useState("");
  const [autoInverseApiNameTouched, setAutoInverseApiNameTouched] = useState(false);
  const [autoInverseOnDelete, setAutoInverseOnDelete] = useState<OnDeleteAction>("cascade");
  const [autoInverseRequired, setAutoInverseRequired] = useState(true);

  // Mode B: new child model
  const [childLabel, setChildLabel] = useState("");
  const [childApiName, setChildApiName] = useState("");
  const [childApiNameTouched, setChildApiNameTouched] = useState(false);
  const [childScope, setChildScope] = useState<ModelScope>(parentModel.scope);
  const [newInverseLabel, setNewInverseLabel] = useState("");
  const [newInverseApiName, setNewInverseApiName] = useState("");
  const [newInverseApiNameTouched, setNewInverseApiNameTouched] = useState(false);
  const [newInverseOnDelete, setNewInverseOnDelete] = useState<OnDeleteAction>("cascade");
  const [newInverseRequired, setNewInverseRequired] = useState(true);
  const [childFields, setChildFields] = useState<InlineChildField[]>([
    {
      key: "cf_1",
      label: "Description",
      apiName: "description",
      apiNameTouched: false,
      type: "text",
      required: false,
    },
  ]);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      const parentSlug = slugifyApiName(parentModel.apiName, "field");
      setMode("existing_model");
      setFieldLabel("");
      setFieldApiName("");
      setFieldApiNameTouched(false);
      setWidget("table");
      setDomain(null);
      setSelectedColumns([]);
      setSelectedSumColumns([]);
      setAllowLinkExisting(true);
      setAllowCreateNew(true);
      setAllowReassign(false);

      setTargetModelId("");
      setInverseChoice("auto");
      setInverseFieldId("");
      setAutoInverseLabel(parentModel.label);
      setAutoInverseApiName(`${parentSlug}_id`);
      setAutoInverseApiNameTouched(false);
      setAutoInverseOnDelete("cascade");
      setAutoInverseRequired(true);

      setChildLabel("");
      setChildApiName("");
      setChildApiNameTouched(false);
      setChildScope(parentModel.scope);
      setNewInverseLabel(parentModel.label);
      setNewInverseApiName(`${parentSlug}_id`);
      setNewInverseApiNameTouched(false);
      setNewInverseOnDelete("cascade");
      setNewInverseRequired(true);
      setChildFields([
        {
          key: `cf_${Date.now()}`,
          label: "Description",
          apiName: "description",
          apiNameTouched: false,
          type: "text",
          required: false,
        },
      ]);
      setErrorMsg(null);
    }
  }, [open, parentModel]);

  const targetModelQuery = useQuery({
    queryKey: queryKeys.meta.model(targetModelId),
    queryFn: ({ signal }) => fetchModelDetail(targetModelId, signal),
    enabled: open && mode === "existing_model" && targetModelId.length > 0,
    staleTime: 10_000,
  });

  const targetFields = targetModelQuery.data?.fields ?? [];
  const inverseCandidates = useMemo(
    () =>
      targetFields.filter((f) => {
        if (f.type !== "many_to_one") return false;
        const targetId =
          f.relation?.targetModelId ??
          (typeof f.config.targetModelId === "string" ? f.config.targetModelId : undefined);
        return targetId === parentModel.id;
      }),
    [targetFields, parentModel.id],
  );

  useEffect(() => {
    if (mode === "existing_model" && targetModelId && !targetModelQuery.isLoading) {
      if (inverseCandidates.length > 0 && inverseCandidates[0]) {
        setInverseChoice("existing");
        setInverseFieldId(inverseCandidates[0].id);
      } else {
        setInverseChoice("auto");
        setInverseFieldId("");
      }
    }
  }, [mode, targetModelId, targetModelQuery.isLoading, inverseCandidates]);

  const eligibleColumns: DomainFieldOption[] = useMemo(() => {
    if (mode === "existing_model") {
      return targetFields
        .filter(
          (f) => f.id !== inverseFieldId && f.type !== "one_to_many" && f.type !== "many_to_many",
        )
        .map((f) => ({
          apiName: f.apiName,
          label: f.label,
          type: f.type,
          config: f.config,
        }));
    }
    return childFields
      .filter((f) => f.apiName.trim().length > 0)
      .map((f) => ({
        apiName: f.apiName.trim(),
        label: f.label.trim() || f.apiName.trim(),
        type: f.type as FieldType,
      }));
  }, [mode, targetFields, inverseFieldId, childFields]);

  const summableColumns = useMemo(
    () => eligibleColumns.filter((c) => c.type === "number" || c.type === "decimal"),
    [eligibleColumns],
  );

  const toggleItem = (arr: string[], item: string): string[] =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  const mutation = useMutation({
    mutationFn: (payload: OneToManyWizardInput) => runOneToManyWizard(parentModel.id, payload),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(parentModel.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(result.targetModel.id) });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      onCompleted?.(result);
      onOpenChange(false);
    },
    onError: (err) => {
      const baseMsg = getErrorMessage(t, err);
      if (
        err instanceof ApiError &&
        err.message.trim().length > 0 &&
        err.message.trim() !== baseMsg
      ) {
        setErrorMsg(`${baseMsg} — ${err.message.trim()}`);
      } else {
        setErrorMsg(baseMsg);
      }
    },
  });

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedFieldApi = fieldApiName.trim();
    const trimmedFieldLabel = fieldLabel.trim();
    if (!trimmedFieldLabel || !API_NAME_PATTERN.test(trimmedFieldApi)) {
      setErrorMsg(t("builder.o2mWizard.errors.invalidParentField"));
      return;
    }

    const commonField = {
      apiName: trimmedFieldApi,
      label: trimmedFieldLabel,
      ...(selectedColumns.length > 0 ? { columns: selectedColumns } : {}),
      ...(selectedSumColumns.length > 0 ? { sumColumns: selectedSumColumns } : {}),
      ...(domain ? { domain } : {}),
      widget,
      allowLinkExisting,
      allowCreateNew,
      allowReassign,
    };

    if (mode === "existing_model") {
      if (!targetModelId) {
        setErrorMsg(t("builder.o2mWizard.errors.selectTargetModel"));
        return;
      }
      if (inverseChoice === "existing") {
        if (!inverseFieldId) {
          setErrorMsg(t("builder.o2mWizard.errors.selectInverseField"));
          return;
        }
        mutation.mutate({
          mode: "existing_model",
          targetModelId,
          inverseFieldId,
          field: commonField,
        });
      } else {
        const invApi = autoInverseApiName.trim();
        const invLabel = autoInverseLabel.trim();
        if (!invLabel || !API_NAME_PATTERN.test(invApi)) {
          setErrorMsg(t("builder.o2mWizard.errors.invalidInverseField"));
          return;
        }
        mutation.mutate({
          mode: "existing_model",
          targetModelId,
          autoInverse: {
            apiName: invApi,
            label: invLabel,
            onDelete: autoInverseOnDelete,
            required: autoInverseRequired,
          },
          field: commonField,
        });
      }
    } else {
      const cApi = childApiName.trim();
      const cLabel = childLabel.trim();
      if (!cLabel || !API_NAME_PATTERN.test(cApi)) {
        setErrorMsg(t("builder.o2mWizard.errors.invalidChildModel"));
        return;
      }
      const invApi = newInverseApiName.trim();
      const invLabel = newInverseLabel.trim();
      if (!invLabel || !API_NAME_PATTERN.test(invApi)) {
        setErrorMsg(t("builder.o2mWizard.errors.invalidInverseField"));
        return;
      }
      const validChildFields: CreateFieldInput[] = [];
      for (const cf of childFields) {
        const fApi = cf.apiName.trim();
        const fLabel = cf.label.trim();
        if (!fLabel && !fApi) continue;
        if (!fLabel || !API_NAME_PATTERN.test(fApi)) {
          setErrorMsg(t("builder.o2mWizard.errors.invalidChildField"));
          return;
        }
        const config: Record<string, unknown> = {};
        if (cf.type === "decimal") {
          config.precision = 18;
          config.scale = 2;
        } else if (cf.type === "select") {
          const opts = (cf.optionsRaw ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0);
          if (opts.length === 0) {
            setErrorMsg(t("builder.o2mWizard.errors.invalidChildField"));
            return;
          }
          config.options = opts.map((opt) => ({
            value: slugifyApiName(opt, "field"),
            label: opt,
          }));
        } else if (cf.type === "many_to_one") {
          if (!cf.targetModelId) {
            setErrorMsg(t("builder.o2mWizard.errors.selectTargetModel"));
            return;
          }
          config.targetModelId = cf.targetModelId;
          config.onDelete = "set_null";
        }
        if (supportsInlineFormula(cf.type) && cf.formula && cf.formula.trim().length > 0) {
          config.formula = cf.formula.trim();
        }
        validChildFields.push({
          apiName: fApi,
          label: fLabel,
          type: cf.type,
          required: cf.required,
          unique: false,
          config,
        });
      }

      mutation.mutate({
        mode: "new_child_model",
        childModel: {
          apiName: cApi,
          label: cLabel,
          scope: childScope,
          fields: validChildFields,
        },
        inverseField: {
          apiName: invApi,
          label: invLabel,
          onDelete: newInverseOnDelete,
          required: newInverseRequired,
        },
        field: commonField,
      });
    }
  };

  const selectedTargetSummary = useMemo(() => {
    for (const app of overviewApps) {
      const found = app.models.find((m) => m.id === targetModelId);
      if (found) return found;
    }
    return null;
  }, [overviewApps, targetModelId]);

  const showInverseRequired =
    mode === "new_child_model" || (mode === "existing_model" && inverseChoice === "auto");
  const inverseRequiredValue =
    mode === "new_child_model" ? newInverseRequired : autoInverseRequired;
  const selectedInverseField = inverseCandidates.find((f) => f.id === inverseFieldId);
  const effectiveInverseRequired = showInverseRequired
    ? inverseRequiredValue
    : Boolean(selectedInverseField?.required);
  const showLinkExistingHint = allowLinkExisting && effectiveInverseRequired && !allowReassign;

  const handleInverseRequiredChange = (req: boolean): void => {
    if (mode === "new_child_model") {
      setNewInverseRequired(req);
      if (req && newInverseOnDelete === "set_null") {
        setNewInverseOnDelete("restrict");
      }
    } else {
      setAutoInverseRequired(req);
      if (req && autoInverseOnDelete === "set_null") {
        setAutoInverseOnDelete("restrict");
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="o2m-wizard-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>{t("builder.o2mWizard.title")}</DialogTitle>
          <DialogDescription>
            {t("builder.o2mWizard.description", { model: parentModel.label })}
          </DialogDescription>
        </DialogHeader>

        <div
          className="grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/40 p-1"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "existing_model"}
            data-testid="o2m-wizard-tab-existing"
            onClick={() => {
              setMode("existing_model");
              setSelectedColumns([]);
              setSelectedSumColumns([]);
              setDomain(null);
              setErrorMsg(null);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === "existing_model"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("builder.o2mWizard.tabExisting")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "new_child_model"}
            data-testid="o2m-wizard-tab-new"
            onClick={() => {
              setMode("new_child_model");
              setSelectedColumns([]);
              setSelectedSumColumns([]);
              setDomain(null);
              setErrorMsg(null);
            }}
            className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === "new_child_model"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t("builder.o2mWizard.tabNewChild")}
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMsg && (
            <div
              role="alert"
              data-testid="o2m-wizard-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {errorMsg}
            </div>
          )}

          {mode === "existing_model" ? (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <div className="space-y-1.5">
                <Label htmlFor="o2m-wiz-target">
                  {t("builder.fieldEditor.relation.targetLabel")}
                </Label>
                <select
                  id="o2m-wiz-target"
                  data-testid="o2m-wizard-target-select"
                  value={targetModelId}
                  onChange={(e) => {
                    setTargetModelId(e.target.value);
                    setSelectedColumns([]);
                    setSelectedSumColumns([]);
                    setDomain(null);
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">{t("builder.fieldEditor.relation.selectTarget")}</option>
                  {overviewApps.map((app) =>
                    app.models.length === 0 ? null : (
                      <optgroup key={app.id} label={app.label}>
                        {app.models
                          .filter((m) => m.id !== parentModel.id)
                          .map((m) => {
                            const disabled =
                              parentModel.scope === "company" && m.scope === "shared";
                            return (
                              <option key={m.id} value={m.id} disabled={disabled}>
                                {disabled
                                  ? t("builder.o2mWizard.incompatibleScopeOption", {
                                      label: m.label,
                                    })
                                  : m.label}
                              </option>
                            );
                          })}
                      </optgroup>
                    ),
                  )}
                </select>
              </div>

              {targetModelId && (
                <div className="space-y-2 border-t border-border pt-2.5">
                  <Label>{t("builder.o2mWizard.inverseStrategyLabel")}</Label>
                  <div className="flex flex-wrap gap-4 text-xs">
                    {inverseCandidates.length > 0 && (
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name="o2m-inverse-choice"
                          data-testid="o2m-wizard-inverse-existing-radio"
                          checked={inverseChoice === "existing"}
                          onChange={() => setInverseChoice("existing")}
                        />
                        <span>{t("builder.o2mWizard.reuseInverse")}</span>
                      </label>
                    )}
                    <label className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="o2m-inverse-choice"
                        data-testid="o2m-wizard-inverse-auto-radio"
                        checked={inverseChoice === "auto"}
                        onChange={() => setInverseChoice("auto")}
                      />
                      <span>{t("builder.o2mWizard.autoCreateInverse")}</span>
                    </label>
                  </div>

                  {inverseChoice === "existing" ? (
                    <select
                      data-testid="o2m-wizard-inverse-select"
                      value={inverseFieldId}
                      onChange={(e) => setInverseFieldId(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="">
                        {t("builder.fieldEditor.relation.selectInverseField")}
                      </option>
                      {inverseCandidates.map((f) => (
                        <option key={f.id} value={f.id}>
                          {formatOptionLabel(f.label, f.apiName)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="o2m-auto-inv-label">
                          {t("builder.o2mWizard.inverseLabel")}
                        </Label>
                        <Input
                          id="o2m-auto-inv-label"
                          data-testid="o2m-wizard-auto-inverse-label"
                          value={autoInverseLabel}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAutoInverseLabel(val);
                            if (!autoInverseApiNameTouched) {
                              setAutoInverseApiName(
                                val.trim() ? `${slugifyApiName(val, "field")}_id` : "",
                              );
                            }
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="o2m-auto-inv-api">
                          {t("builder.o2mWizard.inverseApiName")}
                        </Label>
                        <Input
                          id="o2m-auto-inv-api"
                          data-testid="o2m-wizard-auto-inverse-api"
                          dir="ltr"
                          className="font-mono"
                          value={autoInverseApiName}
                          onChange={(e) => {
                            setAutoInverseApiName(e.target.value);
                            setAutoInverseApiNameTouched(true);
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="o2m-auto-inv-ondelete">
                          {t("builder.fieldEditor.relation.onDeleteLabel")}
                        </Label>
                        <select
                          id="o2m-auto-inv-ondelete"
                          data-testid="o2m-wizard-auto-inverse-ondelete"
                          value={autoInverseOnDelete}
                          onChange={(e) => setAutoInverseOnDelete(e.target.value as OnDeleteAction)}
                          className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                        >
                          <option value="cascade">
                            {t("builder.fieldEditor.relation.onDeleteCascade")}
                          </option>
                          <option value="restrict">
                            {t("builder.fieldEditor.relation.onDeleteRestrict")}
                          </option>
                          <option value="set_null" disabled={autoInverseRequired}>
                            {t("builder.fieldEditor.relation.onDeleteSetNull")}
                          </option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="o2m-child-label">{t("builder.o2mWizard.childModelLabel")}</Label>
                  <Input
                    id="o2m-child-label"
                    data-testid="o2m-wizard-child-label"
                    value={childLabel}
                    placeholder={t("builder.o2mWizard.childModelLabelPlaceholder")}
                    onChange={(e) => {
                      const val = e.target.value;
                      setChildLabel(val);
                      if (!childApiNameTouched) {
                        setChildApiName(slugifyApiName(val, "model"));
                      }
                      if (!fieldApiNameTouched && !fieldLabel) {
                        const plural = val.trim() ? `${val.trim()}s` : "";
                        setFieldLabel(plural);
                        setFieldApiName(slugifyApiName(plural, "field"));
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="o2m-child-api">{t("builder.o2mWizard.childModelApiName")}</Label>
                  <Input
                    id="o2m-child-api"
                    data-testid="o2m-wizard-child-api"
                    dir="ltr"
                    className="font-mono"
                    value={childApiName}
                    onChange={(e) => {
                      setChildApiName(e.target.value);
                      setChildApiNameTouched(true);
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="o2m-child-scope">{t("builder.o2mWizard.childModelScope")}</Label>
                  <select
                    id="o2m-child-scope"
                    data-testid="o2m-wizard-child-scope"
                    value={childScope}
                    onChange={(e) => setChildScope(e.target.value as ModelScope)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                  >
                    <option value="company">{t("builder.scope.company")}</option>
                    <option value="shared" disabled={parentModel.scope === "company"}>
                      {t("builder.scope.shared")}
                    </option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 border-t border-border pt-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="o2m-new-inv-label">{t("builder.o2mWizard.inverseLabel")}</Label>
                  <Input
                    id="o2m-new-inv-label"
                    data-testid="o2m-wizard-new-inverse-label"
                    value={newInverseLabel}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewInverseLabel(val);
                      if (!newInverseApiNameTouched) {
                        setNewInverseApiName(
                          val.trim() ? `${slugifyApiName(val, "field")}_id` : "",
                        );
                      }
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="o2m-new-inv-api">{t("builder.o2mWizard.inverseApiName")}</Label>
                  <Input
                    id="o2m-new-inv-api"
                    data-testid="o2m-wizard-new-inverse-api"
                    dir="ltr"
                    className="font-mono"
                    value={newInverseApiName}
                    onChange={(e) => {
                      setNewInverseApiName(e.target.value);
                      setNewInverseApiNameTouched(true);
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="o2m-new-inv-ondelete">
                    {t("builder.fieldEditor.relation.onDeleteLabel")}
                  </Label>
                  <select
                    id="o2m-new-inv-ondelete"
                    data-testid="o2m-wizard-new-inverse-ondelete"
                    value={newInverseOnDelete}
                    onChange={(e) => setNewInverseOnDelete(e.target.value as OnDeleteAction)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                  >
                    <option value="cascade">
                      {t("builder.fieldEditor.relation.onDeleteCascade")}
                    </option>
                    <option value="restrict">
                      {t("builder.fieldEditor.relation.onDeleteRestrict")}
                    </option>
                    <option value="set_null" disabled={newInverseRequired}>
                      {t("builder.fieldEditor.relation.onDeleteSetNull")}
                    </option>
                  </select>
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label>{t("builder.o2mWizard.initialFieldsLabel")}</Label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      data-testid="o2m-wizard-order-line-preset"
                      onClick={() => {
                        const ts = Date.now();
                        setChildFields([
                          {
                            key: `cf_prod_${ts}`,
                            label: "Product",
                            apiName: "product",
                            apiNameTouched: true,
                            type: "text",
                            required: true,
                          },
                          {
                            key: `cf_qty_${ts}`,
                            label: "Quantity",
                            apiName: "quantity",
                            apiNameTouched: true,
                            type: "decimal",
                            required: true,
                          },
                          {
                            key: `cf_price_${ts}`,
                            label: "Unit Price",
                            apiName: "unit_price",
                            apiNameTouched: true,
                            type: "decimal",
                            required: true,
                          },
                          {
                            key: `cf_sub_${ts}`,
                            label: "Subtotal",
                            apiName: "subtotal",
                            apiNameTouched: true,
                            type: "decimal",
                            required: false,
                            formula: "round(quantity * unit_price, 2)",
                          },
                        ]);
                      }}
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("builder.o2mWizard.insertOrderLinePreset")}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="o2m-wizard-add-child-field"
                      onClick={() =>
                        setChildFields((prev) => [
                          ...prev,
                          {
                            key: `cf_${Date.now()}_${prev.length}`,
                            label: "",
                            apiName: "",
                            apiNameTouched: false,
                            type: "text",
                            required: false,
                          },
                        ])
                      }
                      className="h-7 gap-1 px-2 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("builder.o2mWizard.addChildField")}</span>
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {childFields.map((cf, idx) => (
                    <div
                      key={cf.key}
                      data-testid={`o2m-wizard-child-field-${idx}`}
                      className="space-y-1.5 rounded-md border border-border/70 bg-background/60 p-2"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Input
                          value={cf.label}
                          placeholder={t("builder.names.label")}
                          data-testid={`o2m-wizard-child-field-label-${idx}`}
                          className="h-8 min-w-[120px] flex-1 text-xs"
                          onChange={(e) => {
                            const val = e.target.value;
                            setChildFields((prev) =>
                              prev.map((row) =>
                                row.key === cf.key
                                  ? {
                                      ...row,
                                      label: val,
                                      ...(row.apiNameTouched
                                        ? {}
                                        : { apiName: slugifyApiName(val, "field") }),
                                    }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <Input
                          value={cf.apiName}
                          placeholder={t("builder.names.apiName")}
                          data-testid={`o2m-wizard-child-field-api-${idx}`}
                          dir="ltr"
                          className="h-8 min-w-[110px] flex-1 font-mono text-xs"
                          onChange={(e) => {
                            const val = e.target.value;
                            setChildFields((prev) =>
                              prev.map((row) =>
                                row.key === cf.key
                                  ? { ...row, apiName: val, apiNameTouched: true }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <select
                          value={cf.type}
                          data-testid={`o2m-wizard-child-field-type-${idx}`}
                          onChange={(e) => {
                            const val = e.target.value as InlineChildField["type"];
                            setChildFields((prev) =>
                              prev.map((row) => (row.key === cf.key ? { ...row, type: val } : row)),
                            );
                          }}
                          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                        >
                          {INLINE_FIELD_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {t(`builder.fieldEditor.types.${ft}`)}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={childFields.length <= 1}
                          aria-label={t("common.delete")}
                          onClick={() =>
                            setChildFields((prev) => prev.filter((row) => row.key !== cf.key))
                          }
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>

                      {cf.type === "select" && (
                        <Input
                          value={cf.optionsRaw ?? ""}
                          placeholder={t("builder.o2mWizard.selectOptionsPlaceholder")}
                          data-testid={`o2m-wizard-child-field-options-${idx}`}
                          className="h-7 text-xs"
                          onChange={(e) => {
                            const val = e.target.value;
                            setChildFields((prev) =>
                              prev.map((row) =>
                                row.key === cf.key ? { ...row, optionsRaw: val } : row,
                              ),
                            );
                          }}
                        />
                      )}

                      {cf.type === "many_to_one" && (
                        <select
                          value={cf.targetModelId ?? ""}
                          data-testid={`o2m-wizard-child-field-target-${idx}`}
                          onChange={(e) => {
                            const val = e.target.value;
                            setChildFields((prev) =>
                              prev.map((row) =>
                                row.key === cf.key ? { ...row, targetModelId: val } : row,
                              ),
                            );
                          }}
                          className="flex h-7 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="">{t("builder.o2mWizard.selectTargetPlaceholder")}</option>
                          {overviewApps.flatMap((app) =>
                            app.models.map((m) => {
                              const label = `${app.label} — ${m.label} (${m.apiName})`;
                              return (
                                <option key={m.id} value={m.id}>
                                  {label}
                                </option>
                              );
                            }),
                          )}
                        </select>
                      )}

                      {supportsInlineFormula(cf.type) && (
                        <Input
                          value={cf.formula ?? ""}
                          dir="ltr"
                          placeholder={t("builder.o2mWizard.inlineFormulaPlaceholder")}
                          data-testid={`o2m-wizard-child-field-formula-${idx}`}
                          className="h-7 font-mono text-xs"
                          onChange={(e) => {
                            const val = e.target.value;
                            setChildFields((prev) =>
                              prev.map((row) =>
                                row.key === cf.key ? { ...row, formula: val } : row,
                              ),
                            );
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Parent One-to-Many Field Config */}
          <div className="space-y-3 rounded-md border border-border bg-muted/20 p-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="o2m-parent-field-label">
                  {t("builder.o2mWizard.parentFieldLabel")}
                </Label>
                <Input
                  id="o2m-parent-field-label"
                  data-testid="o2m-wizard-field-label"
                  value={fieldLabel}
                  placeholder={t("builder.o2mWizard.parentFieldLabelPlaceholder")}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFieldLabel(val);
                    if (!fieldApiNameTouched) {
                      setFieldApiName(slugifyApiName(val, "field"));
                    }
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="o2m-parent-field-api">
                  {t("builder.o2mWizard.parentFieldApiName")}
                </Label>
                <Input
                  id="o2m-parent-field-api"
                  data-testid="o2m-wizard-field-api"
                  dir="ltr"
                  className="font-mono"
                  value={fieldApiName}
                  onChange={(e) => {
                    setFieldApiName(e.target.value);
                    setFieldApiNameTouched(true);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="o2m-parent-field-widget">
                  {t("builder.fieldEditor.appearance.widgetLabel")}
                </Label>
                <select
                  id="o2m-parent-field-widget"
                  value={widget}
                  onChange={(e) => setWidget(e.target.value as "table" | "cards")}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs"
                >
                  <option value="table">{t("builder.fieldEditor.appearance.widgets.table")}</option>
                  <option value="cards">{t("builder.fieldEditor.appearance.widgets.cards")}</option>
                </select>
              </div>
            </div>

            {eligibleColumns.length > 0 && (
              <div className="space-y-1.5">
                <Label>{t("builder.fieldEditor.relation.visibleColumnsLabel")}</Label>
                <div className="flex flex-wrap gap-3">
                  {eligibleColumns.map((col) => (
                    <label key={col.apiName} className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedColumns.includes(col.apiName)}
                        onChange={() =>
                          setSelectedColumns(toggleItem(selectedColumns, col.apiName))
                        }
                        className="h-3.5 w-3.5 rounded border-input"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {summableColumns.length > 0 && (
              <div className="space-y-1.5">
                <Label>{t("builder.fieldEditor.relation.sumColumnsLabel")}</Label>
                <div className="flex flex-wrap gap-3">
                  {summableColumns.map((col) => (
                    <label key={col.apiName} className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={selectedSumColumns.includes(col.apiName)}
                        onChange={() =>
                          setSelectedSumColumns(toggleItem(selectedSumColumns, col.apiName))
                        }
                        className="h-3.5 w-3.5 rounded border-input"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(mode === "existing_model" ? Boolean(targetModelId) : eligibleColumns.length > 0) && (
              <VisualDomainBuilder
                targetModelId={mode === "existing_model" ? targetModelId : ""}
                fields={mode === "new_child_model" ? eligibleColumns : undefined}
                domain={domain}
                onChange={setDomain}
                testIdPrefix="o2m-wizard-domain"
              />
            )}
          </div>

          {/* Relation behavior */}
          <div
            data-testid="o2m-wizard-behavior-section"
            className="space-y-2.5 rounded-md border border-border bg-muted/20 p-3"
          >
            <Label className="text-xs font-semibold">{t("builder.o2mWizard.behaviorTitle")}</Label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  data-testid="o2m-wizard-allow-link-existing"
                  checked={allowLinkExisting}
                  onChange={(e) => setAllowLinkExisting(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span>{t("builder.o2mWizard.allowLinkExisting")}</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  data-testid="o2m-wizard-allow-create-new"
                  checked={allowCreateNew}
                  onChange={(e) => setAllowCreateNew(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span>{t("builder.o2mWizard.allowCreateNew")}</span>
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  data-testid="o2m-wizard-allow-reassign"
                  checked={allowReassign}
                  onChange={(e) => setAllowReassign(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-input"
                />
                <span>{t("builder.o2mWizard.allowReassign")}</span>
              </label>
              {showInverseRequired && (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    data-testid="o2m-wizard-inverse-required"
                    checked={inverseRequiredValue}
                    onChange={(e) => handleInverseRequiredChange(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-input"
                  />
                  <span>{t("builder.o2mWizard.inverseRequired")}</span>
                </label>
              )}
            </div>
            {showLinkExistingHint && (
              <p
                role="note"
                data-testid="o2m-wizard-link-existing-hint"
                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300"
              >
                {t("builder.o2mWizard.linkExistingHint")}
              </p>
            )}
          </div>

          {/* Preview */}
          <div
            data-testid="o2m-wizard-preview"
            className="space-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs"
          >
            <p className="font-semibold text-foreground">{t("builder.o2mWizard.previewTitle")}</p>
            <ul className="list-disc space-y-0.5 ps-4 text-muted-foreground">
              {mode === "existing_model" ? (
                <>
                  {inverseChoice === "auto" && (
                    <li>
                      {t("builder.o2mWizard.previewAutoInverse", {
                        field: autoInverseApiName || "parent_id",
                        target: selectedTargetSummary?.label ?? "—",
                        onDelete: autoInverseOnDelete,
                      })}
                    </li>
                  )}
                  <li>
                    {t("builder.o2mWizard.previewAddO2m", {
                      field: fieldApiName || "lines",
                      parent: parentModel.label,
                      target: selectedTargetSummary?.label ?? "—",
                    })}
                  </li>
                </>
              ) : (
                <>
                  <li>
                    {t("builder.o2mWizard.previewNewChild", {
                      child: childLabel || "—",
                      apiName: childApiName || "—",
                      count: childFields.length,
                    })}
                  </li>
                  <li>
                    {t("builder.o2mWizard.previewAutoInverse", {
                      field: newInverseApiName || "parent_id",
                      target: childLabel || "—",
                      onDelete: newInverseOnDelete,
                    })}
                  </li>
                  <li>
                    {t("builder.o2mWizard.previewAddO2m", {
                      field: fieldApiName || "lines",
                      parent: parentModel.label,
                      target: childLabel || "—",
                    })}
                  </li>
                </>
              )}
            </ul>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" data-testid="o2m-wizard-submit" disabled={mutation.isPending}>
              {mutation.isPending ? t("common.saving") : t("builder.o2mWizard.applyButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
