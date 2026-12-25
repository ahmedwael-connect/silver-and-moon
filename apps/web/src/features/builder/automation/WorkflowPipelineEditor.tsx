import {
  API_NAME_PATTERN,
  type FieldDto,
  type ScriptDto,
  type WorkflowTransition,
} from "@erp/shared";
import { ArrowRight, Check, Lock, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { ExpressionInput } from "./ExpressionInput";

export interface WorkflowPipelineEditorProps {
  options: ReadonlyArray<{ value: string; label: string }>;
  fields: ReadonlyArray<FieldDto>;
  actionScripts: ReadonlyArray<ScriptDto>;
  initialState: string;
  lockedStates: readonly string[];
  transitions: ReadonlyArray<WorkflowTransition>;
  onChangeInitialState: (next: string) => void;
  onToggleLockedState: (stateValue: string, checked: boolean) => void;
  onChangeTransitions: (next: WorkflowTransition[]) => void;
}

type InspectorSelection =
  | { kind: "none" }
  | { kind: "state"; value: string }
  | { kind: "transition"; index: number }
  | { kind: "new-transition" };

interface DraftTransition {
  name: string;
  label: string;
  fromStates: string[];
  toState: string;
  allowedRolesText: string;
  guardExpr: string;
  confirmMessage: string;
  scriptId: string;
}

const NO_SCRIPT_VALUE = "__none__";
const SELECT_CLASS =
  "flex h-8 w-full rounded-md border border-input bg-background px-2.5 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

export interface PipelineValidationIssue {
  key: string;
  message: string;
}

export function validateWorkflowPipeline(
  options: ReadonlyArray<{ value: string; label: string }>,
  initialState: string,
  transitions: ReadonlyArray<WorkflowTransition>,
  t: (key: string, opts?: Record<string, string>) => string,
): PipelineValidationIssue[] {
  const issues: PipelineValidationIssue[] = [];
  const validStates = new Set(options.map((o) => o.value));

  if (!initialState || !validStates.has(initialState)) {
    issues.push({
      key: "no-initial",
      message: t("builder.workflowPipeline.validationNoInitial"),
    });
  }

  const seenNames = new Set<string>();
  for (let i = 0; i < transitions.length; i += 1) {
    const tr = transitions[i];
    if (!tr) continue;

    if (!API_NAME_PATTERN.test(tr.name)) {
      issues.push({
        key: `bad-name-${i}`,
        message: t("builder.workflowPipeline.validationInvalidName"),
      });
    } else if (seenNames.has(tr.name)) {
      issues.push({
        key: `dup-name-${tr.name}-${i}`,
        message: t("builder.workflowPipeline.validationDuplicateName", { name: tr.name }),
      });
    }
    seenNames.add(tr.name);

    if (!tr.label.trim()) {
      issues.push({
        key: `empty-label-${tr.name}-${i}`,
        message: t("builder.workflowPipeline.validationRequiredLabel"),
      });
    }

    if (tr.fromStates.length === 0) {
      issues.push({
        key: `empty-from-${tr.name}-${i}`,
        message: t("builder.workflowPipeline.validationEmptyFrom", { name: tr.name }),
      });
    } else if (tr.fromStates.some((s) => !validStates.has(s))) {
      issues.push({
        key: `bad-from-${tr.name}-${i}`,
        message: t("builder.workflowPipeline.validationInvalidFrom", { name: tr.name }),
      });
    }

    if (!validStates.has(tr.toState)) {
      issues.push({
        key: `bad-to-${tr.name}-${i}`,
        message: t("builder.workflowPipeline.validationInvalidTo", { name: tr.name }),
      });
    }
  }

  return issues;
}

export function WorkflowPipelineEditor({
  options,
  fields,
  actionScripts,
  initialState,
  lockedStates,
  transitions,
  onChangeInitialState,
  onToggleLockedState,
  onChangeTransitions,
}: WorkflowPipelineEditorProps): ReactElement {
  const { t } = useTranslation();

  const [selection, setSelection] = useState<InspectorSelection>({ kind: "none" });
  const [draft, setDraft] = useState<DraftTransition>({
    name: "",
    label: "",
    fromStates: options[0] ? [options[0].value] : [],
    toState: options[1]?.value ?? options[0]?.value ?? "",
    allowedRolesText: "",
    guardExpr: "",
    confirmMessage: "",
    scriptId: NO_SCRIPT_VALUE,
  });
  const [draftError, setDraftError] = useState<string | null>(null);

  const optionsKey = useMemo(() => options.map((o) => o.value).join("\0"), [options]);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const currentOptions = optionsRef.current;
    setSelection({ kind: "none" });
    setDraftError(null);
    setDraft({
      name: "",
      label: "",
      fromStates: currentOptions[0] ? [currentOptions[0].value] : [],
      toState: currentOptions[1]?.value ?? currentOptions[0]?.value ?? "",
      allowedRolesText: "",
      guardExpr: "",
      confirmMessage: "",
      scriptId: NO_SCRIPT_VALUE,
    });
  }, [optionsKey]);

  const labelByState = useMemo(() => new Map(options.map((o) => [o.value, o.label])), [options]);

  const indexByState = useMemo(() => new Map(options.map((o, idx) => [o.value, idx])), [options]);

  const validationIssues = useMemo(
    () =>
      validateWorkflowPipeline(options, initialState, transitions, (key, opts) =>
        opts ? t(key, opts) : t(key),
      ),
    [options, initialState, transitions, t],
  );

  function openNewTransition(): void {
    setDraft({
      name: "",
      label: "",
      fromStates: options[0] ? [options[0].value] : [],
      toState: options[1]?.value ?? options[0]?.value ?? "",
      allowedRolesText: "",
      guardExpr: "",
      confirmMessage: "",
      scriptId: NO_SCRIPT_VALUE,
    });
    setDraftError(null);
    setSelection({ kind: "new-transition" });
  }

  function openEditTransition(index: number): void {
    const tr = transitions[index];
    if (!tr) return;
    setDraft({
      name: tr.name,
      label: tr.label,
      fromStates: [...tr.fromStates],
      toState: tr.toState,
      allowedRolesText: (tr.allowedRoles ?? []).join(", "),
      guardExpr: tr.guardExpr ?? "",
      confirmMessage: tr.confirmMessage ?? "",
      scriptId: tr.scriptId ?? NO_SCRIPT_VALUE,
    });
    setDraftError(null);
    setSelection({ kind: "transition", index });
  }

  function handleApplyDraft(): void {
    const cleanName = draft.name.trim();
    const cleanLabel = draft.label.trim();

    if (!API_NAME_PATTERN.test(cleanName)) {
      setDraftError(t("builder.workflowPipeline.validationInvalidName"));
      return;
    }
    if (!cleanLabel) {
      setDraftError(t("builder.workflowPipeline.validationRequiredLabel"));
      return;
    }
    if (draft.fromStates.length === 0) {
      setDraftError(t("builder.workflowPipeline.validationEmptyFrom", { name: cleanName }));
      return;
    }
    if (!draft.toState || !options.some((o) => o.value === draft.toState)) {
      setDraftError(t("builder.workflowPipeline.validationInvalidTo", { name: cleanName }));
      return;
    }

    const editingIndex = selection.kind === "transition" ? selection.index : null;
    const duplicate = transitions.some((tr, i) => i !== editingIndex && tr.name === cleanName);
    if (duplicate) {
      setDraftError(t("builder.workflowPipeline.validationDuplicateName", { name: cleanName }));
      return;
    }

    const existing = editingIndex !== null ? transitions[editingIndex] : undefined;
    const nextTransition: WorkflowTransition = {
      name: cleanName,
      label: cleanLabel,
      fromStates: draft.fromStates,
      toState: draft.toState,
      variant: existing?.variant ?? "default",
      allowedRoles: draft.allowedRolesText
        .split(",")
        .map((r) => r.trim())
        .filter((r) => r.length > 0),
      guardExpr: draft.guardExpr.trim() || null,
      confirmTitle: existing?.confirmTitle ?? null,
      confirmMessage: draft.confirmMessage.trim() || null,
      scriptId: draft.scriptId === NO_SCRIPT_VALUE ? null : draft.scriptId,
    };

    if (editingIndex !== null) {
      onChangeTransitions(
        transitions.map((item, i) => (i === editingIndex ? nextTransition : item)),
      );
      setSelection({ kind: "transition", index: editingIndex });
    } else {
      const next = [...transitions, nextTransition];
      onChangeTransitions(next);
      setSelection({ kind: "transition", index: next.length - 1 });
    }
    setDraftError(null);
  }

  function handleDeleteSelectedTransition(): void {
    if (selection.kind !== "transition") return;
    onChangeTransitions(transitions.filter((_, i) => i !== selection.index));
    setSelection({ kind: "none" });
  }

  const nodeSpacing = 172;
  const nodeWidth = 140;
  const svgWidth = Math.max(options.length * nodeSpacing, 240);
  const svgHeight = Math.max(76, 44 + transitions.length * 16);

  const selectedStateValue = selection.kind === "state" ? selection.value : null;
  const outgoingForState = selectedStateValue
    ? transitions.filter((tr) => tr.fromStates.includes(selectedStateValue))
    : [];
  const incomingForState = selectedStateValue
    ? transitions.filter((tr) => tr.toState === selectedStateValue)
    : [];

  return (
    <div
      data-testid="workflow-pipeline-editor"
      className="space-y-4 rounded-lg border border-border bg-muted/10 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("builder.workflowPipeline.title")}</h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={options.length === 0}
          data-testid="wf-pipeline-add-transition-btn"
          onClick={openNewTransition}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("builder.workflowPipeline.addTransition")}</span>
        </Button>
      </div>

      {/* Live Runtime Stepper Preview */}
      <div
        data-testid="wf-stepper-preview"
        className="space-y-1.5 rounded-md border border-border bg-background p-3"
      >
        <div className="text-[11px] font-medium text-muted-foreground">
          {t("builder.workflowPipeline.stepperPreviewLabel")}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {options.map((opt, idx) => {
            const isInitial = opt.value === initialState;
            const isLocked = lockedStates.includes(opt.value);
            return (
              <div key={opt.value} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                    isInitial
                      ? "border-primary bg-primary text-primary-foreground"
                      : isLocked
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : "border-border bg-muted/30 text-foreground",
                  )}
                >
                  {isLocked && <Lock className="h-3 w-3" aria-hidden="true" />}
                  <span>{opt.label}</span>
                </span>
                {idx < options.length - 1 && (
                  <ArrowRight
                    className="h-3.5 w-3.5 text-muted-foreground rtl:rotate-180"
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Inline Validation Issues */}
      {validationIssues.length > 0 && (
        <div
          role="alert"
          data-testid="wf-pipeline-validation"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <div className="font-semibold">{t("builder.workflowPipeline.validationHeading")}</div>
          <ul className="mt-1 list-disc space-y-0.5 ps-4">
            {validationIssues.map((issue) => (
              <li key={issue.key}>{issue.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Diagram + Side Inspector */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
        {/* Horizontal State-Pipeline Diagram */}
        <div
          data-testid="wf-pipeline-diagram"
          aria-label={t("builder.workflowPipeline.pipelineDiagramLabel")}
          className="space-y-3 overflow-x-auto rounded-md border border-border bg-background p-3.5"
        >
          <div className="flex items-start gap-8">
            {options.map((opt) => {
              const isInitial = opt.value === initialState;
              const isLocked = lockedStates.includes(opt.value);
              const isSelected = selection.kind === "state" && selection.value === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`wf-state-node-${opt.value}`}
                  onClick={() => setSelection({ kind: "state", value: opt.value })}
                  className={cn(
                    "flex w-[140px] shrink-0 flex-col items-start gap-1.5 rounded-lg border px-3 py-2.5 text-start shadow-xs transition-colors",
                    isSelected
                      ? "border-primary bg-primary/5 ring-1 ring-primary"
                      : "border-border bg-card hover:border-primary/50",
                  )}
                >
                  <span className="truncate text-xs font-semibold">{opt.label}</span>
                  <code className="font-mono text-[10px] text-muted-foreground">{opt.value}</code>
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    {isInitial && (
                      <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                        {t("builder.workflowPipeline.initialBadge")}
                      </Badge>
                    )}
                    {isLocked && (
                      <Badge variant="secondary" className="gap-0.5 px-1.5 py-0 text-[10px]">
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{t("builder.workflowPipeline.lockedBadge")}</span>
                      </Badge>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Crisp SVG Transition Arrows */}
          {options.length > 0 && (
            <svg
              data-testid="wf-pipeline-svg"
              width={svgWidth}
              height={svgHeight}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="overflow-visible rtl:scale-x-[-1]"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="wf-arrow-head"
                  markerWidth="8"
                  markerHeight="8"
                  refX="6"
                  refY="4"
                  orient="auto"
                >
                  <path d="M0,1 L6,4 L0,7 Z" className="fill-primary/70" />
                </marker>
              </defs>
              {transitions.map((tr, tIdx) => {
                const toIdx = indexByState.get(tr.toState);
                if (toIdx === undefined) return null;
                const toX = toIdx * nodeSpacing + nodeWidth / 2;
                const curveY = 24 + tIdx * 16;
                const isSelected = selection.kind === "transition" && selection.index === tIdx;
                return tr.fromStates.map((fromVal) => {
                  const fromIdx = indexByState.get(fromVal);
                  if (fromIdx === undefined) return null;
                  const fromX = fromIdx * nodeSpacing + nodeWidth / 2;
                  const d = `M ${fromX} 4 C ${fromX} ${curveY}, ${toX} ${curveY}, ${toX} 4`;
                  return (
                    <path
                      key={`${tr.name}-${fromVal}`}
                      d={d}
                      fill="none"
                      strokeWidth={isSelected ? 2.5 : 1.5}
                      markerEnd="url(#wf-arrow-head)"
                      className={cn(
                        "cursor-pointer transition-colors",
                        isSelected ? "stroke-primary" : "stroke-primary/50 hover:stroke-primary",
                      )}
                      onClick={() => openEditTransition(tIdx)}
                    />
                  );
                });
              })}
            </svg>
          )}

          {/* Clickable Transition Chips */}
          {transitions.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {transitions.map((tr, tIdx) => {
                const isSelected = selection.kind === "transition" && selection.index === tIdx;
                return (
                  <button
                    key={tr.name}
                    type="button"
                    data-testid={`wf-transition-edge-${tr.name}`}
                    onClick={() => openEditTransition(tIdx)}
                    className={cn(
                      "inline-flex flex-wrap items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors",
                      isSelected
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-muted/20 hover:border-primary/40",
                    )}
                  >
                    <span className="font-medium">{tr.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {tr.fromStates.map((s) => labelByState.get(s) ?? s).join(", ")}
                    </span>
                    <ArrowRight
                      className="h-3 w-3 text-muted-foreground rtl:rotate-180"
                      aria-hidden="true"
                    />
                    <span className="text-[10px] font-medium">
                      {labelByState.get(tr.toState) ?? tr.toState}
                    </span>
                    {tr.guardExpr && (
                      <Badge variant="secondary" className="gap-0.5 px-1 py-0 text-[10px]">
                        <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>{t("builder.workflowPipeline.guardBadge")}</span>
                      </Badge>
                    )}
                    {tr.confirmMessage && (
                      <Badge variant="outline" className="px-1 py-0 text-[10px]">
                        {t("builder.workflowPipeline.confirmBadge")}
                      </Badge>
                    )}
                    {(tr.allowedRoles?.length ?? 0) > 0 && (
                      <Badge variant="outline" className="px-1 py-0 text-[10px]">
                        {t("builder.workflowPipeline.rolesBadge", {
                          count: String(tr.allowedRoles?.length ?? 0),
                        })}
                      </Badge>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Side Inspector Panel */}
        <aside
          data-testid="wf-pipeline-inspector"
          aria-label={t("builder.workflowPipeline.title")}
          className="space-y-3 rounded-md border border-border bg-background p-3.5"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <h5 className="text-xs font-semibold">
              {t("builder.workflowPipeline.inspectorTitle")}
            </h5>
            {selection.kind !== "none" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                aria-label={t("builder.workflowPipeline.closeInspector")}
                onClick={() => setSelection({ kind: "none" })}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>

          {selection.kind === "none" && (
            <p className="text-xs text-muted-foreground">
              {t("builder.workflowPipeline.inspectorEmpty")}
            </p>
          )}

          {selection.kind === "state" && (
            <div className="space-y-3 text-xs">
              <div className="font-semibold">
                {t("builder.workflowPipeline.stateInspectorTitle", {
                  state: labelByState.get(selection.value) ?? selection.value,
                })}
              </div>

              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={selection.value === initialState ? "default" : "outline"}
                  data-testid="wf-inspector-set-initial-btn"
                  onClick={() => onChangeInitialState(selection.value)}
                  className="w-full justify-start"
                >
                  <Check className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("builder.workflowPipeline.setInitialBtn")}</span>
                </Button>

                <label className="flex cursor-pointer items-center gap-2 rounded border border-border px-2.5 py-2">
                  <input
                    type="checkbox"
                    checked={lockedStates.includes(selection.value)}
                    data-testid="wf-inspector-locked-checkbox"
                    className="h-4 w-4 rounded border-input accent-primary"
                    onChange={(e) => onToggleLockedState(selection.value, e.target.checked)}
                  />
                  <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>{t("builder.workflowPipeline.toggleLockedLabel")}</span>
                </label>
              </div>

              <div className="space-y-1">
                <div className="font-medium text-muted-foreground">
                  {t("builder.workflowPipeline.outgoingTransitions")}
                </div>
                {outgoingForState.length === 0 ? (
                  <p className="text-muted-foreground">
                    {t("builder.workflowPipeline.noConnectedTransitions")}
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {outgoingForState.map((tr) => (
                      <li key={tr.name} className="rounded border border-border px-2 py-1">
                        {tr.label}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-1">
                <div className="font-medium text-muted-foreground">
                  {t("builder.workflowPipeline.incomingTransitions")}
                </div>
                {incomingForState.length === 0 ? (
                  <p className="text-muted-foreground">
                    {t("builder.workflowPipeline.noConnectedTransitions")}
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {incomingForState.map((tr) => (
                      <li key={tr.name} className="rounded border border-border px-2 py-1">
                        {tr.label}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {(selection.kind === "transition" || selection.kind === "new-transition") && (
            <div className="space-y-2.5 text-xs">
              <div className="font-semibold">
                {selection.kind === "new-transition"
                  ? t("builder.workflowPipeline.newTransitionTitle")
                  : t("builder.workflowPipeline.transitionInspectorTitle")}
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-name" className="text-xs">
                  {t("builder.workflowPipeline.transitionName")}
                </Label>
                <Input
                  id="wf-insp-name"
                  value={draft.name}
                  data-testid="wf-inspector-name-input"
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  className="h-8 font-mono text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-label" className="text-xs">
                  {t("builder.workflowPipeline.transitionLabel")}
                </Label>
                <Input
                  id="wf-insp-label"
                  value={draft.label}
                  data-testid="wf-inspector-label-input"
                  onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">{t("builder.workflowPipeline.fromStates")}</Label>
                <div className="flex flex-wrap gap-2 rounded border border-border p-2">
                  {options.map((opt) => {
                    const checked = draft.fromStates.includes(opt.value);
                    return (
                      <label key={opt.value} className="flex cursor-pointer items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          data-testid={`wf-inspector-from-${opt.value}`}
                          className="h-3.5 w-3.5 rounded border-input accent-primary"
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              fromStates: e.target.checked
                                ? prev.fromStates.includes(opt.value)
                                  ? prev.fromStates
                                  : [...prev.fromStates, opt.value]
                                : prev.fromStates.filter((s) => s !== opt.value),
                            }))
                          }
                        />
                        <span>{opt.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-to" className="text-xs">
                  {t("builder.workflowPipeline.toState")}
                </Label>
                <select
                  id="wf-insp-to"
                  value={draft.toState}
                  data-testid="wf-inspector-to-select"
                  className={SELECT_CLASS}
                  onChange={(e) => setDraft((prev) => ({ ...prev, toState: e.target.value }))}
                >
                  {options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-roles" className="text-xs">
                  {t("builder.workflowPipeline.allowedRoles")}
                </Label>
                <Input
                  id="wf-insp-roles"
                  value={draft.allowedRolesText}
                  data-testid="wf-inspector-roles-input"
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, allowedRolesText: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-guard" className="text-xs">
                  {t("builder.workflowPipeline.guardExpr")}
                </Label>
                <ExpressionInput
                  id="wf-insp-guard"
                  value={draft.guardExpr}
                  onChange={(val) => setDraft((prev) => ({ ...prev, guardExpr: val }))}
                  fields={fields}
                  placeholder={t("builder.workflows.guardPlaceholder")}
                  allowEmpty
                  dataTestId="wf-inspector-guard-input"
                  externalError={null}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-confirm" className="text-xs">
                  {t("builder.workflowPipeline.confirmMessage")}
                </Label>
                <Input
                  id="wf-insp-confirm"
                  value={draft.confirmMessage}
                  data-testid="wf-inspector-confirm-input"
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, confirmMessage: e.target.value }))
                  }
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="wf-insp-script" className="text-xs">
                  {t("builder.workflowPipeline.actionScript")}
                </Label>
                <select
                  id="wf-insp-script"
                  value={draft.scriptId}
                  data-testid="wf-inspector-script-select"
                  className={SELECT_CLASS}
                  onChange={(e) => setDraft((prev) => ({ ...prev, scriptId: e.target.value }))}
                >
                  <option value={NO_SCRIPT_VALUE}>{t("builder.workflowPipeline.noScript")}</option>
                  {actionScripts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              {draftError && (
                <p role="alert" data-testid="wf-inspector-error" className="text-destructive">
                  {draftError}
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                {selection.kind === "transition" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid="wf-inspector-delete-btn"
                    className="text-destructive hover:text-destructive"
                    onClick={handleDeleteSelectedTransition}
                  >
                    <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.workflowPipeline.deleteTransition")}</span>
                  </Button>
                ) : (
                  <span />
                )}
                <Button
                  type="button"
                  size="sm"
                  data-testid="wf-inspector-apply-btn"
                  onClick={handleApplyDraft}
                >
                  {t("builder.workflowPipeline.applyTransition")}
                </Button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
