import {
  type CreateModelExtensionInput,
  type FieldType,
  type MetaOverviewResponseDto,
  type ModelExtensionActionInput,
  type ModelExtensionDto,
  type ModelExtensionFieldInput,
  type ModelExtensionScriptInput,
  type ScriptTrigger,
  type SmappFormLayoutPatch,
  type StatButtonOverride,
  type UpdateModelExtensionInput,
} from "@erp/shared";
import { Lock, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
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
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

const EXTENSION_TABS = ["target", "fields", "layout", "statButtons", "scriptsActions"] as const;
type ExtensionEditorTab = (typeof EXTENSION_TABS)[number];

const FIELD_TYPES: readonly FieldType[] = [
  "text",
  "number",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "select",
  "image",
  "file",
  "many_to_one",
  "one_to_many",
  "many_to_many",
];

const PATCH_OPS: readonly SmappFormLayoutPatch["op"][] = [
  "add_tab",
  "append_section",
  "insert_after",
  "insert_before",
  "hide_field",
];

const SCRIPT_TRIGGERS: readonly ScriptTrigger[] = [
  "before_create",
  "after_create",
  "before_update",
  "after_update",
  "before_delete",
  "after_delete",
  "field_change",
  "on_load",
  "action",
  "scheduled",
  "library",
];

const RELATION_TYPES = new Set<FieldType>(["many_to_one", "one_to_many", "many_to_many"]);
const ACTION_PLACEMENTS: readonly ("form" | "list" | "both")[] = ["form", "list", "both"];
const ACTION_VARIANTS: readonly ("default" | "secondary" | "destructive")[] = [
  "default",
  "secondary",
  "destructive",
];

interface DraftFieldRow {
  apiName: string;
  label: string;
  type: FieldType;
  required: boolean;
  unique: boolean;
  targetAppApiName: string;
  targetModelApiName: string;
  inverseFieldApiName: string;
}

interface DraftPatchRow {
  op: SmappFormLayoutPatch["op"];
  target: string;
  field: string;
  title: string;
  id: string;
  fieldsCsv: string;
  collapsed: boolean;
}

interface DraftStatButtonRow {
  modelApiName: string;
  filterFieldApiName: string;
  label: string;
  icon: string;
  hideWhenZero: boolean;
}

interface DraftScriptRow {
  name: string;
  trigger: ScriptTrigger;
  source: string;
  enabled: boolean;
}

interface DraftActionRow {
  name: string;
  label: string;
  scriptName: string;
  placement: "form" | "list" | "both";
  variant: "default" | "secondary" | "destructive";
  confirmMessage: string;
}

function formatModelOption(appApiName: string, label: string, apiName: string): string {
  return `${appApiName} / ${label} (${apiName})`;
}

function formatDottedModel(appApiName: string, apiName: string): string {
  return `${appApiName}.${apiName}`;
}

function formatLabelWithApi(label: string, apiName: string): string {
  return `${label} (${apiName})`;
}

function parseCsvApiNames(csv: string): string[] {
  return csv
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function dtoToDraftFields(fields: ReadonlyArray<ModelExtensionFieldInput>): DraftFieldRow[] {
  return fields.map((f) => ({
    apiName: f.apiName,
    label: f.label,
    type: f.type,
    required: Boolean(f.required),
    unique: Boolean(f.unique),
    targetAppApiName: f.relation?.targetAppApiName ?? "",
    targetModelApiName: f.relation?.targetModelApiName ?? "",
    inverseFieldApiName: f.relation?.inverseFieldApiName ?? "",
  }));
}

function dtoToDraftPatches(patches: ReadonlyArray<SmappFormLayoutPatch>): DraftPatchRow[] {
  return patches.map((p) => ({
    op: p.op,
    target: p.target ?? "",
    field: p.field ?? "",
    title: p.tab?.title ?? p.section?.title ?? "",
    id: p.tab?.id ?? p.section?.id ?? "",
    fieldsCsv: (p.tab?.fields ?? p.section?.fields ?? []).join(", "),
    collapsed: Boolean(p.section?.collapsed),
  }));
}

function dtoToDraftStatButtons(buttons: ReadonlyArray<StatButtonOverride>): DraftStatButtonRow[] {
  return buttons.map((b) => ({
    modelApiName: b.modelApiName,
    filterFieldApiName: b.filterFieldApiName,
    label: b.label ?? "",
    icon: b.icon ?? "",
    hideWhenZero: Boolean(b.hideWhenZero),
  }));
}

function dtoToDraftScripts(scripts: ReadonlyArray<ModelExtensionScriptInput>): DraftScriptRow[] {
  return scripts.map((s) => ({
    name: s.name,
    trigger: s.trigger,
    source: s.source,
    enabled: s.enabled !== false,
  }));
}

function dtoToDraftActions(actions: ReadonlyArray<ModelExtensionActionInput>): DraftActionRow[] {
  return actions.map((a) => ({
    name: a.name,
    label: a.label,
    scriptName: a.scriptName,
    placement: a.placement ?? "form",
    variant: a.variant ?? "default",
    confirmMessage: a.confirmMessage ?? "",
  }));
}

export interface ModelExtensionEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentAppId: string;
  currentAppApiName: string;
  overviewApps: MetaOverviewResponseDto["apps"];
  editingExtension: ModelExtensionDto | null;
  onSaveCreate: (input: CreateModelExtensionInput) => Promise<void>;
  onSaveUpdate: (extensionId: string, input: UpdateModelExtensionInput) => Promise<void>;
}

export function ModelExtensionEditorDialog({
  open,
  onOpenChange,
  currentAppId,
  currentAppApiName,
  overviewApps,
  editingExtension,
  onSaveCreate,
  onSaveUpdate,
}: ModelExtensionEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const isEditing = editingExtension !== null;

  const [activeTab, setActiveTab] = useState<ExtensionEditorTab>("target");
  const [targetModelId, setTargetModelId] = useState("");
  const [fields, setFields] = useState<DraftFieldRow[]>([]);
  const [patches, setPatches] = useState<DraftPatchRow[]>([]);
  const [statButtons, setStatButtons] = useState<DraftStatButtonRow[]>([]);
  const [scripts, setScripts] = useState<DraftScriptRow[]>([]);
  const [actions, setActions] = useState<DraftActionRow[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const otherApps = useMemo(
    () => overviewApps.filter((a) => a.id !== currentAppId && a.models.length > 0),
    [overviewApps, currentAppId],
  );

  const currentAppModels = useMemo(
    () => overviewApps.find((a) => a.id === currentAppId)?.models ?? [],
    [overviewApps, currentAppId],
  );

  const allModelsByApp = useMemo(
    () =>
      overviewApps.map((app) => ({
        appApiName: app.apiName,
        appLabel: app.label,
        models: app.models,
      })),
    [overviewApps],
  );

  const selectedTargetInfo = useMemo(() => {
    for (const app of otherApps) {
      const model = app.models.find((m) => m.id === targetModelId);
      if (model) {
        return { app, model };
      }
    }
    return null;
  }, [otherApps, targetModelId]);

  useEffect(() => {
    if (!open) return;
    setErrorMessage(null);
    setActiveTab(editingExtension ? "fields" : "target");
    if (editingExtension) {
      setTargetModelId(editingExtension.targetModelId);
      setFields(dtoToDraftFields(editingExtension.fields));
      setPatches(dtoToDraftPatches(editingExtension.formLayoutPatches));
      setStatButtons(dtoToDraftStatButtons(editingExtension.statButtons));
      setScripts(dtoToDraftScripts(editingExtension.scripts));
      setActions(dtoToDraftActions(editingExtension.actions));
    } else {
      const firstModel = otherApps[0]?.models[0];
      setTargetModelId(firstModel?.id ?? "");
      setFields([]);
      setPatches([]);
      setStatButtons([]);
      setScripts([]);
      setActions([]);
    }
  }, [open, editingExtension, otherApps]);

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMessage(null);

    if (!isEditing && !targetModelId) {
      setErrorMessage(t("builder.modelExtensions.errors.targetRequired"));
      setActiveTab("target");
      return;
    }

    const mappedFields: ModelExtensionFieldInput[] = fields.map((f) => {
      const isRel = RELATION_TYPES.has(f.type);
      return {
        apiName: f.apiName.trim(),
        label: f.label.trim(),
        type: f.type,
        required: f.required,
        unique: f.unique,
        ...(isRel && f.targetAppApiName && f.targetModelApiName
          ? {
              relation: {
                targetAppApiName: f.targetAppApiName.trim(),
                targetModelApiName: f.targetModelApiName.trim(),
                ...(f.inverseFieldApiName.trim()
                  ? { inverseFieldApiName: f.inverseFieldApiName.trim() }
                  : {}),
              },
            }
          : {}),
      };
    });

    const mappedPatches: SmappFormLayoutPatch[] = patches.map((p, idx) => {
      if (p.op === "add_tab") {
        return {
          op: "add_tab",
          tab: {
            id: p.id.trim() || `ext_tab_${idx + 1}`,
            title: p.title.trim() || `Tab ${idx + 1}`,
            fields: parseCsvApiNames(p.fieldsCsv),
          },
        };
      }
      if (p.op === "append_section") {
        return {
          op: "append_section",
          section: {
            id: p.id.trim() || `ext_sec_${idx + 1}`,
            title: p.title.trim() || `Section ${idx + 1}`,
            collapsed: p.collapsed,
            fields: parseCsvApiNames(p.fieldsCsv),
          },
        };
      }
      if (p.op === "hide_field") {
        return {
          op: "hide_field",
          field: p.field.trim(),
        };
      }
      return {
        op: p.op,
        target: p.target.trim(),
        field: p.field.trim(),
      };
    });

    const mappedStatButtons: StatButtonOverride[] = statButtons.map((b) => ({
      appApiName: currentAppApiName,
      modelApiName: b.modelApiName.trim(),
      filterFieldApiName: b.filterFieldApiName.trim(),
      ...(b.label.trim() ? { label: b.label.trim() } : {}),
      ...(b.icon.trim() ? { icon: b.icon.trim() } : {}),
      ...(b.hideWhenZero ? { hideWhenZero: true } : {}),
      isCustom: true,
    }));

    const mappedScripts: ModelExtensionScriptInput[] = scripts.map((s) => ({
      name: s.name.trim(),
      trigger: s.trigger,
      source: s.source,
      enabled: s.enabled,
    }));

    const mappedActions: ModelExtensionActionInput[] = actions.map((a) => ({
      name: a.name.trim(),
      label: a.label.trim(),
      scriptName: a.scriptName.trim(),
      placement: a.placement,
      variant: a.variant,
      confirmMessage: a.confirmMessage.trim() || null,
    }));

    setSubmitting(true);
    try {
      if (editingExtension) {
        await onSaveUpdate(editingExtension.id, {
          fields: mappedFields,
          formLayoutPatches: mappedPatches,
          statButtons: mappedStatButtons,
          scripts: mappedScripts,
          actions: mappedActions,
        });
      } else {
        await onSaveCreate({
          targetModelId,
          fields: mappedFields,
          formLayoutPatches: mappedPatches,
          statButtons: mappedStatButtons,
          scripts: mappedScripts,
          actions: mappedActions,
        });
      }
      onOpenChange(false);
    } catch (err) {
      setErrorMessage(getErrorMessage(t, err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="model-extension-editor-dialog"
        className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
      >
        <DialogHeader className="shrink-0 border-b border-border px-6 pt-6 pb-4">
          <DialogTitle>
            {isEditing
              ? t("builder.modelExtensions.editTitle")
              : t("builder.modelExtensions.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.modelExtensions.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <div
          role="tablist"
          aria-label={t("builder.modelExtensions.tabsAriaLabel")}
          className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-muted/30 px-6 py-2"
        >
          {EXTENSION_TABS.map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`ext-editor-tab-${tab}`}
                onClick={() => setActiveTab(tab)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  isActive
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-background/60 hover:text-foreground",
                )}
              >
                {t(`builder.modelExtensions.tabs.${tab}`)}
              </button>
            );
          })}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
            {errorMessage && (
              <div
                role="alert"
                data-testid="ext-editor-error"
                className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMessage}
              </div>
            )}

            {activeTab === "target" && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ext-target-model">
                    {t("builder.modelExtensions.targetModelLabel")}
                  </Label>
                  <select
                    id="ext-target-model"
                    data-testid="ext-target-model-select"
                    disabled={isEditing}
                    value={targetModelId}
                    onChange={(e) => setTargetModelId(e.target.value)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                  >
                    <option value="">{t("builder.modelExtensions.selectTargetPlaceholder")}</option>
                    {otherApps.map((app) => (
                      <optgroup key={app.id} label={`${app.label} (${app.apiName})`}>
                        {app.models.map((m) => (
                          <option key={m.id} value={m.id}>
                            {formatModelOption(app.apiName, m.label, m.apiName)}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                {(editingExtension?.targetAppLocked || selectedTargetInfo?.app.isLocked) && (
                  <div
                    role="status"
                    data-testid="ext-target-locked-note"
                    className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-900 dark:border-amber-400/40 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <div className="space-y-1">
                      <Badge variant="outline" className="text-[10px]">
                        {t("builder.modelExtensions.lockedTargetBadge")}
                      </Badge>
                      <p>{t("builder.modelExtensions.lockedTargetNote")}</p>
                    </div>
                  </div>
                )}

                {otherApps.length === 0 && !isEditing && (
                  <p className="text-xs text-muted-foreground">
                    {t("builder.modelExtensions.noOtherApps")}
                  </p>
                )}
              </div>
            )}

            {activeTab === "fields" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">
                    {t("builder.modelExtensions.fieldsHeading")}
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="ext-add-field-btn"
                    onClick={() =>
                      setFields((prev) => [
                        ...prev,
                        {
                          apiName: "",
                          label: "",
                          type: "text",
                          required: false,
                          unique: false,
                          targetAppApiName: "",
                          targetModelApiName: "",
                          inverseFieldApiName: "",
                        },
                      ])
                    }
                  >
                    <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.modelExtensions.addField")}</span>
                  </Button>
                </div>

                {fields.length === 0 ? (
                  <p className="rounded border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    {t("builder.modelExtensions.emptyFields")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {fields.map((row, idx) => {
                      const isRelation = RELATION_TYPES.has(row.type);
                      return (
                        <div
                          key={idx}
                          data-testid={`ext-field-row-${idx}`}
                          className="space-y-2.5 rounded-md border border-border bg-muted/20 p-3"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="space-y-1">
                              <Label className="text-xs">
                                {t("builder.modelExtensions.fieldApiName")}
                              </Label>
                              <Input
                                dir="ltr"
                                className="h-8 font-mono text-xs"
                                data-testid={`ext-field-apiname-${idx}`}
                                value={row.apiName}
                                onChange={(e) =>
                                  setFields((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, apiName: e.target.value } : item,
                                    ),
                                  )
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">
                                {t("builder.modelExtensions.fieldLabel")}
                              </Label>
                              <Input
                                className="h-8 text-xs"
                                data-testid={`ext-field-label-${idx}`}
                                value={row.label}
                                onChange={(e) =>
                                  setFields((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, label: e.target.value } : item,
                                    ),
                                  )
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">
                                {t("builder.modelExtensions.fieldType")}
                              </Label>
                              <select
                                data-testid={`ext-field-type-${idx}`}
                                value={row.type}
                                onChange={(e) =>
                                  setFields((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, type: e.target.value as FieldType }
                                        : item,
                                    ),
                                  )
                                }
                                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                              >
                                {FIELD_TYPES.map((ft) => (
                                  <option key={ft} value={ft}>
                                    {ft}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          {isRelation && (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="space-y-1">
                                <Label className="text-xs">
                                  {t("builder.modelExtensions.relationTarget")}
                                </Label>
                                <select
                                  value={
                                    row.targetAppApiName && row.targetModelApiName
                                      ? `${row.targetAppApiName}.${row.targetModelApiName}`
                                      : ""
                                  }
                                  onChange={(e) => {
                                    const [appApi = "", modelApi = ""] = e.target.value.split(".");
                                    setFields((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              targetAppApiName: appApi,
                                              targetModelApiName: modelApi,
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                                >
                                  <option value="">
                                    {t("builder.modelExtensions.selectTargetPlaceholder")}
                                  </option>
                                  {allModelsByApp.map((group) => (
                                    <optgroup key={group.appApiName} label={group.appLabel}>
                                      {group.models.map((m) => (
                                        <option
                                          key={m.id}
                                          value={formatDottedModel(group.appApiName, m.apiName)}
                                        >
                                          {formatDottedModel(group.appApiName, m.apiName)}
                                        </option>
                                      ))}
                                    </optgroup>
                                  ))}
                                </select>
                              </div>
                              {row.type === "one_to_many" && (
                                <div className="space-y-1">
                                  <Label className="text-xs">
                                    {t("builder.modelExtensions.inverseFieldApiName")}
                                  </Label>
                                  <Input
                                    dir="ltr"
                                    className="h-8 font-mono text-xs"
                                    value={row.inverseFieldApiName}
                                    onChange={(e) =>
                                      setFields((prev) =>
                                        prev.map((item, i) =>
                                          i === idx
                                            ? { ...item, inverseFieldApiName: e.target.value }
                                            : item,
                                        ),
                                      )
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-4 text-xs">
                              <label className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={row.required}
                                  onChange={(e) =>
                                    setFields((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, required: e.target.checked } : item,
                                      ),
                                    )
                                  }
                                />
                                <span>{t("builder.modelExtensions.required")}</span>
                              </label>
                              <label className="flex items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  checked={row.unique}
                                  onChange={(e) =>
                                    setFields((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, unique: e.target.checked } : item,
                                      ),
                                    )
                                  }
                                />
                                <span>{t("builder.modelExtensions.unique")}</span>
                              </label>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={t("builder.modelExtensions.removeItem")}
                              onClick={() => setFields((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-7 px-2 text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === "layout" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">
                    {t("builder.modelExtensions.layoutHeading")}
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="ext-add-patch-btn"
                    onClick={() =>
                      setPatches((prev) => [
                        ...prev,
                        {
                          op: "add_tab",
                          target: "",
                          field: "",
                          title: "",
                          id: "",
                          fieldsCsv: "",
                          collapsed: false,
                        },
                      ])
                    }
                  >
                    <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.modelExtensions.addPatch")}</span>
                  </Button>
                </div>

                {patches.length === 0 ? (
                  <p className="rounded border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    {t("builder.modelExtensions.emptyPatches")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {patches.map((p, idx) => (
                      <div
                        key={idx}
                        data-testid={`ext-patch-row-${idx}`}
                        className="space-y-2 rounded-md border border-border bg-muted/20 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={p.op}
                            onChange={(e) =>
                              setPatches((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        op: e.target.value as SmappFormLayoutPatch["op"],
                                      }
                                    : item,
                                ),
                              )
                            }
                            className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                          >
                            {PATCH_OPS.map((op) => (
                              <option key={op} value={op}>
                                {op}
                              </option>
                            ))}
                          </select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("builder.modelExtensions.removeItem")}
                            onClick={() => setPatches((prev) => prev.filter((_, i) => i !== idx))}
                            className="h-7 px-2 text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>

                        {(p.op === "add_tab" || p.op === "append_section") && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.patchIdPlaceholder")}
                              value={p.id}
                              onChange={(e) =>
                                setPatches((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, id: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                            <Input
                              className="h-8 text-xs"
                              placeholder={t("builder.modelExtensions.patchTitlePlaceholder")}
                              value={p.title}
                              onChange={(e) =>
                                setPatches((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, title: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.patchFieldsCsvPlaceholder")}
                              value={p.fieldsCsv}
                              onChange={(e) =>
                                setPatches((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, fieldsCsv: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </div>
                        )}

                        {(p.op === "insert_after" || p.op === "insert_before") && (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.patchTargetPlaceholder")}
                              value={p.target}
                              onChange={(e) =>
                                setPatches((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, target: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.patchFieldPlaceholder")}
                              value={p.field}
                              onChange={(e) =>
                                setPatches((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, field: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </div>
                        )}

                        {p.op === "hide_field" && (
                          <Input
                            dir="ltr"
                            className="h-8 font-mono text-xs"
                            placeholder={t("builder.modelExtensions.patchFieldPlaceholder")}
                            value={p.field}
                            onChange={(e) =>
                              setPatches((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, field: e.target.value } : item,
                                ),
                              )
                            }
                          />
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "statButtons" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-medium">
                    {t("builder.modelExtensions.statButtonsHeading")}
                  </h4>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="ext-add-stat-btn"
                    onClick={() =>
                      setStatButtons((prev) => [
                        ...prev,
                        {
                          modelApiName: currentAppModels[0]?.apiName ?? "",
                          filterFieldApiName: "",
                          label: "",
                          icon: "",
                          hideWhenZero: false,
                        },
                      ])
                    }
                  >
                    <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.modelExtensions.addStatButton")}</span>
                  </Button>
                </div>

                {statButtons.length === 0 ? (
                  <p className="rounded border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    {t("builder.modelExtensions.emptyStatButtons")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {statButtons.map((b, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2"
                      >
                        <select
                          value={b.modelApiName}
                          onChange={(e) =>
                            setStatButtons((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, modelApiName: e.target.value } : item,
                              ),
                            )
                          }
                          className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                        >
                          <option value="">{t("builder.modelExtensions.statModelLabel")}</option>
                          {currentAppModels.map((m) => (
                            <option key={m.id} value={m.apiName}>
                              {formatLabelWithApi(m.label, m.apiName)}
                            </option>
                          ))}
                        </select>
                        <Input
                          dir="ltr"
                          className="h-8 font-mono text-xs"
                          placeholder={t("builder.modelExtensions.statFilterFieldPlaceholder")}
                          value={b.filterFieldApiName}
                          onChange={(e) =>
                            setStatButtons((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, filterFieldApiName: e.target.value } : item,
                              ),
                            )
                          }
                        />
                        <Input
                          className="h-8 text-xs"
                          placeholder={t("builder.modelExtensions.statLabelPlaceholder")}
                          value={b.label}
                          onChange={(e) =>
                            setStatButtons((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, label: e.target.value } : item,
                              ),
                            )
                          }
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={b.hideWhenZero}
                              onChange={(e) =>
                                setStatButtons((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, hideWhenZero: e.target.checked } : item,
                                  ),
                                )
                              }
                            />
                            <span>{t("builder.modelExtensions.statHideWhenZero")}</span>
                          </label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t("builder.modelExtensions.removeItem")}
                            onClick={() =>
                              setStatButtons((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="h-7 px-2 text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "scriptsActions" && (
              <div className="space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-medium">
                      {t("builder.modelExtensions.scriptsHeading")}
                    </h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="ext-add-script-btn"
                      onClick={() =>
                        setScripts((prev) => [
                          ...prev,
                          {
                            name: "",
                            trigger: "action",
                            source: "",
                            enabled: true,
                          },
                        ])
                      }
                    >
                      <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("builder.modelExtensions.addScript")}</span>
                    </Button>
                  </div>

                  {scripts.length === 0 ? (
                    <p className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                      {t("builder.modelExtensions.emptyScripts")}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {scripts.map((s, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-md border border-border bg-muted/20 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-1 flex-wrap items-center gap-2">
                              <Input
                                dir="ltr"
                                className="h-8 w-44 font-mono text-xs"
                                placeholder={t("builder.modelExtensions.scriptNamePlaceholder")}
                                value={s.name}
                                onChange={(e) =>
                                  setScripts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, name: e.target.value } : item,
                                    ),
                                  )
                                }
                              />
                              <select
                                value={s.trigger}
                                onChange={(e) =>
                                  setScripts((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, trigger: e.target.value as ScriptTrigger }
                                        : item,
                                    ),
                                  )
                                }
                                className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                              >
                                {SCRIPT_TRIGGERS.map((tr) => (
                                  <option key={tr} value={tr}>
                                    {tr}
                                  </option>
                                ))}
                              </select>
                              <label className="flex items-center gap-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={s.enabled}
                                  onChange={(e) =>
                                    setScripts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, enabled: e.target.checked } : item,
                                      ),
                                    )
                                  }
                                />
                                <span>{t("builder.modelExtensions.enabled")}</span>
                              </label>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={t("builder.modelExtensions.removeItem")}
                              onClick={() => setScripts((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-7 px-2 text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                          <textarea
                            dir="ltr"
                            rows={4}
                            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
                            placeholder={t("builder.modelExtensions.scriptSourcePlaceholder")}
                            value={s.source}
                            onChange={(e) =>
                              setScripts((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, source: e.target.value } : item,
                                ),
                              )
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3 border-t border-border pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-medium">
                      {t("builder.modelExtensions.actionsHeading")}
                    </h4>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="ext-add-action-btn"
                      onClick={() =>
                        setActions((prev) => [
                          ...prev,
                          {
                            name: "",
                            label: "",
                            scriptName: "",
                            placement: "form",
                            variant: "default",
                            confirmMessage: "",
                          },
                        ])
                      }
                    >
                      <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t("builder.modelExtensions.addAction")}</span>
                    </Button>
                  </div>

                  {actions.length === 0 ? (
                    <p className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                      {t("builder.modelExtensions.emptyActions")}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {actions.map((a, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-md border border-border bg-muted/20 p-3"
                        >
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.actionNamePlaceholder")}
                              value={a.name}
                              onChange={(e) =>
                                setActions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, name: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                            <Input
                              className="h-8 text-xs"
                              placeholder={t("builder.modelExtensions.actionLabelPlaceholder")}
                              value={a.label}
                              onChange={(e) =>
                                setActions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, label: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                            <Input
                              dir="ltr"
                              className="h-8 font-mono text-xs"
                              placeholder={t("builder.modelExtensions.actionScriptNamePlaceholder")}
                              value={a.scriptName}
                              onChange={(e) =>
                                setActions((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, scriptName: e.target.value } : item,
                                  ),
                                )
                              }
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={a.placement}
                                onChange={(e) =>
                                  setActions((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            placement: e.target.value as "form" | "list" | "both",
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                              >
                                {ACTION_PLACEMENTS.map((pl) => (
                                  <option key={pl} value={pl}>
                                    {pl}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={a.variant}
                                onChange={(e) =>
                                  setActions((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            variant: e.target.value as
                                              "default" | "secondary" | "destructive",
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                className="flex h-8 rounded-md border border-input bg-background px-2 text-xs"
                              >
                                {ACTION_VARIANTS.map((v) => (
                                  <option key={v} value={v}>
                                    {v}
                                  </option>
                                ))}
                              </select>
                              <Input
                                className="h-8 w-48 text-xs"
                                placeholder={t("builder.modelExtensions.actionConfirmPlaceholder")}
                                value={a.confirmMessage}
                                onChange={(e) =>
                                  setActions((prev) =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? { ...item, confirmMessage: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                              />
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-label={t("builder.modelExtensions.removeItem")}
                              onClick={() => setActions((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-7 px-2 text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 gap-2 border-t border-border bg-background px-6 py-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting} data-testid="ext-editor-save-btn">
              {submitting ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
