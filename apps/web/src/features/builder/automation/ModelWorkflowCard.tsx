import {
  type FieldDto,
  type WorkflowDto,
  type WorkflowTransition,
  extractSelectOptions,
} from "@erp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, GitBranch, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { listScripts } from "@/lib/api/scripts";
import { deleteModelWorkflow, getModelWorkflow, upsertModelWorkflow } from "@/lib/api/workflows";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import { WorkflowPipelineEditor } from "./WorkflowPipelineEditor";
import { WorkflowTransitionDialog } from "./WorkflowTransitionDialog";

export interface ModelWorkflowCardProps {
  appId: string;
  modelId: string;
  fields: ReadonlyArray<FieldDto>;
}

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export function ModelWorkflowCard({
  appId,
  modelId,
  fields,
}: ModelWorkflowCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const selectFields = useMemo(
    () => fields.filter((f) => f.type === "select" && f.status === "active"),
    [fields],
  );

  const workflowQuery = useQuery({
    queryKey: queryKeys.meta.workflow(modelId),
    queryFn: ({ signal }) => getModelWorkflow(modelId, signal),
  });

  const scriptsQuery = useQuery({
    queryKey: queryKeys.meta.scripts({ appId, trigger: "action" }),
    queryFn: ({ signal }) => listScripts({ appId, trigger: "action", limit: 100 }, signal),
  });

  const [loadedWorkflow, setLoadedWorkflow] = useState<WorkflowDto | null>(null);
  const [fieldId, setFieldId] = useState("");
  const [initialState, setInitialState] = useState("");
  const [lockedStates, setLockedStates] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [transitions, setTransitions] = useState<WorkflowTransition[]>([]);
  const [saving, setSaving] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  useEffect(() => {
    if (workflowQuery.data === undefined) return;
    const wf = workflowQuery.data;
    setLoadedWorkflow(wf);
    if (wf) {
      setFieldId(wf.fieldId);
      setInitialState(wf.initialState);
      setLockedStates([...wf.lockedStates]);
      setEnabled(wf.enabled);
      setTransitions([...wf.transitions]);
    } else {
      const firstField = selectFields[0];
      const firstOpts = firstField ? extractSelectOptions(firstField.config) : [];
      setFieldId(firstField?.id ?? "");
      setInitialState(firstOpts[0]?.value ?? "");
      setLockedStates([]);
      setEnabled(true);
      setTransitions([]);
    }
  }, [workflowQuery.data, selectFields]);

  const selectedField = useMemo(
    () => selectFields.find((f) => f.id === fieldId) ?? null,
    [selectFields, fieldId],
  );

  const options = useMemo(
    () => (selectedField ? extractSelectOptions(selectedField.config) : []),
    [selectedField],
  );

  const invalidateWorkflowAndCatalog = (): void => {
    clearCatalogEtagCache();
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.workflow(modelId) });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const handleFieldChange = (nextFieldId: string): void => {
    setFieldId(nextFieldId);
    const nextField = selectFields.find((f) => f.id === nextFieldId);
    const nextOpts = nextField ? extractSelectOptions(nextField.config) : [];
    setInitialState(nextOpts[0]?.value ?? "");
    setLockedStates([]);
    setTransitions([]);
  };

  const handleToggleLocked = (val: string, checked: boolean): void => {
    setLockedStates((prev) => {
      if (checked) {
        return prev.includes(val) ? prev : [...prev, val];
      }
      return prev.filter((item) => item !== val);
    });
  };

  const handleSaveWorkflow = async (): Promise<void> => {
    if (!fieldId || !initialState) {
      toast.error(t("builder.workflows.errors.selectFieldRequired"));
      return;
    }
    setSaving(true);
    try {
      const saved = await upsertModelWorkflow(modelId, {
        ...(loadedWorkflow ? { baseRevision: loadedWorkflow.revision } : {}),
        fieldId,
        initialState,
        lockedStates,
        transitions,
        enabled,
      });
      setLoadedWorkflow(saved);
      invalidateWorkflowAndCatalog();
      toast.success(t("builder.workflows.savedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkflow = async (): Promise<void> => {
    if (!loadedWorkflow) return;
    setSaving(true);
    try {
      await deleteModelWorkflow(modelId);
      setLoadedWorkflow(null);
      setLockedStates([]);
      setTransitions([]);
      invalidateWorkflowAndCatalog();
      toast.success(t("builder.workflows.deletedToast"));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setSaving(false);
    }
  };

  const actionScripts = scriptsQuery.data?.data ?? [];

  return (
    <Card data-testid="model-workflow-card">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <GitBranch className="h-4 w-4" aria-hidden="true" />
          <span>{t("builder.workflows.cardTitle")}</span>
        </CardTitle>
        <div className="flex items-center gap-2">
          {loadedWorkflow && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              data-testid="delete-workflow-btn"
              onClick={() => void handleDeleteWorkflow()}
            >
              <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.workflows.removeBtn")}</span>
            </Button>
          )}
          {selectFields.length > 0 && (
            <Button
              type="button"
              size="sm"
              disabled={saving || !fieldId || !initialState}
              data-testid="save-workflow-btn"
              onClick={() => void handleSaveWorkflow()}
            >
              <Save className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.workflows.saveBtn")}</span>
            </Button>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {selectFields.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.workflows.noSelectFields")}</p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="wf-field-select">{t("builder.workflows.statusField")}</Label>
                <select
                  id="wf-field-select"
                  value={fieldId}
                  className={SELECT_CLASS}
                  data-testid="wf-field-select"
                  onChange={(e) => handleFieldChange(e.target.value)}
                >
                  {selectFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="wf-initial-select">{t("builder.workflows.initialState")}</Label>
                <select
                  id="wf-initial-select"
                  value={initialState}
                  className={SELECT_CLASS}
                  data-testid="wf-initial-select"
                  onChange={(e) => setInitialState(e.target.value)}
                >
                  {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pb-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={enabled}
                    className="h-4 w-4 rounded border-input accent-primary"
                    data-testid="wf-enabled-checkbox"
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  <span>{t("builder.workflows.enabled")}</span>
                </label>
              </div>
            </div>

            {options.length > 0 && (
              <WorkflowPipelineEditor
                options={options}
                fields={fields}
                actionScripts={actionScripts}
                initialState={initialState}
                lockedStates={lockedStates}
                transitions={transitions}
                onChangeInitialState={setInitialState}
                onToggleLockedState={handleToggleLocked}
                onChangeTransitions={setTransitions}
              />
            )}

            {options.length > 0 && (
              <div className="space-y-2">
                <Label>{t("builder.workflows.lockedStates")}</Label>
                <div className="flex flex-wrap gap-3 rounded-md border border-border p-3">
                  {options.map((opt) => (
                    <label
                      key={opt.value}
                      className="flex cursor-pointer items-center gap-2 text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={lockedStates.includes(opt.value)}
                        className="h-4 w-4 rounded border-input accent-primary"
                        data-testid={`wf-locked-${opt.value}`}
                        onChange={(e) => handleToggleLocked(opt.value, e.target.checked)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>{t("builder.workflows.transitionsHeading")}</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={options.length === 0}
                  data-testid="wf-add-transition-btn"
                  onClick={() => {
                    setEditingIndex(null);
                    setDialogOpen(true);
                  }}
                >
                  <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("builder.workflows.addTransitionBtn")}</span>
                </Button>
              </div>

              {transitions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("builder.workflows.noTransitions")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {transitions.map((tr, idx) => (
                    <li
                      key={tr.name}
                      data-testid={`wf-transition-row-${tr.name}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{tr.label}</span>
                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                          {tr.name}
                        </code>
                        <Badge variant="outline" className="gap-1">
                          <span>{tr.fromStates.join(", ")}</span>
                          <ArrowRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                          <span>{tr.toState}</span>
                        </Badge>
                        {tr.guardExpr && (
                          <Badge variant="secondary">{t("builder.workflows.guardedBadge")}</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={t("builder.workflows.editTransitionAria", {
                            label: tr.label,
                          })}
                          data-testid={`wf-edit-transition-${tr.name}`}
                          onClick={() => {
                            setEditingIndex(idx);
                            setDialogOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          aria-label={t("builder.workflows.deleteTransitionAria", {
                            label: tr.label,
                          })}
                          data-testid={`wf-delete-transition-${tr.name}`}
                          onClick={() => setTransitions((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </CardContent>

      <WorkflowTransitionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        options={options}
        fields={fields}
        actionScripts={actionScripts}
        existingNames={transitions.map((tr) => tr.name)}
        editingTransition={editingIndex !== null ? (transitions[editingIndex] ?? null) : null}
        onSave={(savedTr) => {
          setTransitions((prev) => {
            if (editingIndex !== null) {
              return prev.map((item, i) => (i === editingIndex ? savedTr : item));
            }
            return [...prev, savedTr];
          });
        }}
      />
    </Card>
  );
}
