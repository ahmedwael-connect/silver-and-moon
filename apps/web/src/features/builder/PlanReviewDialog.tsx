import type { DesiredModelSpec, ModelScope, Plan, StepClass } from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Ban, Check, CheckCircle2, Copy, Info, ShieldAlert } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BlockedRemedyPanel } from "@/features/builder/BlockedRemedyPanel";
import { mapBuilderError } from "@/features/builder/builder-errors";
import type { DraftField } from "@/features/builder/draft";
import {
  buildPlanViewModel,
  canApplyPlan,
  resolveAcknowledgeLevel,
} from "@/features/builder/plan-view-model";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import { applyModelChange, type ApplyModelChangeResult, planModelChange } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

export interface PlanReviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId: string;
  modelApiName: string;
  desiredSpec: DesiredModelSpec | null;
  title: string;
  onApplied: (result: ApplyModelChangeResult) => void;
  modelScope?: ModelScope;
  draftFields?: ReadonlyArray<{ key: string; field: DraftField }>;
  onBackfillChange?: (fieldKey: string, value: unknown) => void;
  onUndoStep?: (fieldKey: string) => void;
  onPlanStale?: () => void;
}

function StepClassBadge({
  stepClass,
  testId,
}: {
  stepClass: StepClass;
  testId?: string;
}): ReactElement {
  const { t } = useTranslation();

  const icon =
    stepClass === "metadata_only" ? (
      <Info className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
    ) : stepClass === "safe" ? (
      <CheckCircle2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
    ) : stepClass === "needs_confirmation" ? (
      <AlertTriangle className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
    ) : stepClass === "destructive" ? (
      <ShieldAlert className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
    ) : (
      <Ban className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
    );

  const isDanger = stepClass === "destructive" || stepClass === "blocked";
  const variant = isDanger || stepClass === "needs_confirmation" ? "default" : "secondary";

  return (
    <Badge
      variant={variant}
      data-testid={testId}
      className={
        isDanger
          ? "inline-flex items-center bg-destructive text-destructive-foreground"
          : "inline-flex items-center"
      }
    >
      {icon}
      <span>{t(`builder.planReview.classes.${stepClass}`)}</span>
    </Badge>
  );
}

export function PlanReviewDialog({
  open,
  onOpenChange,
  modelId,
  modelApiName,
  desiredSpec,
  title,
  onApplied,
  modelScope,
  draftFields,
  onBackfillChange,
  onUndoStep,
  onPlanStale,
}: PlanReviewDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [plan, setPlan] = useState<Plan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<unknown>(null);

  const [confirmedCheckbox, setConfirmedCheckbox] = useState(false);
  const [typedModelName, setTypedModelName] = useState("");
  const [staleBanner, setStaleBanner] = useState<string | null>(null);
  const [applyErrorBanner, setApplyErrorBanner] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [fatalDrift, setFatalDrift] = useState(false);
  const [copiedStepIdx, setCopiedStepIdx] = useState<number | null>(null);
  const wasOpenRef = useRef(false);

  const loadPlan = useCallback(async (): Promise<void> => {
    if (!modelId || !desiredSpec) {
      return;
    }
    setPlanLoading(true);
    setPlanError(null);
    try {
      const result = await planModelChange(modelId, desiredSpec);
      setPlan(result);
    } catch (err) {
      setPlanError(err);
    } finally {
      setPlanLoading(false);
    }
  }, [modelId, desiredSpec]);

  useEffect(() => {
    if (!open || !desiredSpec) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setPlan(null);
      setConfirmedCheckbox(false);
      setTypedModelName("");
      setStaleBanner(null);
      setApplyErrorBanner(null);
      setRetryable(false);
      setFatalDrift(false);
      setCopiedStepIdx(null);
      void loadPlan();
      return;
    }
    const timer = setTimeout(() => {
      setConfirmedCheckbox(false);
      setTypedModelName("");
      void loadPlan();
    }, 250);
    return () => clearTimeout(timer);
  }, [open, desiredSpec, loadPlan]);

  const applyMutation = useMutation({
    mutationFn: () => {
      if (!plan || !desiredSpec) {
        throw new Error("Missing plan");
      }
      const acknowledge = resolveAcknowledgeLevel(plan);
      return applyModelChange(modelId, {
        desiredSpec,
        planHash: plan.planHash,
        ...(acknowledge ? { acknowledge } : {}),
      });
    },
    onSuccess: async (result) => {
      toast.success(t("builder.planReview.appliedToast", { revision: result.model.revision }));
      clearCatalogEtagCache();
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.overview() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.model(modelId) });
      await queryClient.invalidateQueries({ queryKey: queryKeys.meta.changes(modelId) });
      await queryClient.invalidateQueries({ queryKey: ["catalog"] });
      onOpenChange(false);
      onApplied(result);
    },
    onError: (err) => {
      const mapped = mapBuilderError(err, t);
      if (mapped.action === "refresh_plan") {
        if (onPlanStale) {
          onOpenChange(false);
          onPlanStale();
          return;
        }
        setStaleBanner(mapped.message);
        setApplyErrorBanner(null);
        setConfirmedCheckbox(false);
        setTypedModelName("");
        void loadPlan();
        return;
      }
      if (mapped.action === "retry") {
        setRetryable(true);
        setApplyErrorBanner(mapped.message);
        return;
      }
      if (mapped.action === "fatal_drift") {
        setFatalDrift(true);
        setRetryable(false);
        setApplyErrorBanner(mapped.message);
        return;
      }
      setRetryable(false);
      setApplyErrorBanner(mapped.message);
    },
  });

  const vm = plan ? buildPlanViewModel(plan) : null;
  const applyAllowed =
    plan !== null &&
    !fatalDrift &&
    !applyMutation.isPending &&
    canApplyPlan(plan, {
      confirmedCheckbox,
      typedModelName,
      expectedModelApiName: modelApiName,
    });

  const handleCopySamples = async (idx: number, ids: string[]): Promise<void> => {
    try {
      await navigator.clipboard.writeText(ids.join("\n"));
      setCopiedStepIdx(idx);
      setTimeout(() => setCopiedStepIdx(null), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; ignore silently
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="plan-review-dialog"
        className="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-3">
            <span>{title}</span>
            {vm && <StepClassBadge stepClass={vm.highestClass} testId="plan-highest-class-badge" />}
          </DialogTitle>
        </DialogHeader>

        {planLoading && <PageLoading />}

        {!planLoading && planError !== null && (
          <ErrorState error={planError} onRetry={() => void loadPlan()} />
        )}

        {!planLoading && vm && plan && (
          <div className="space-y-4">
            {modelScope === "company" && !vm.isNoop && (
              <div
                data-testid="company-scope-notice"
                className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("builder.editMode.companyScopeNotice")}</span>
              </div>
            )}

            {staleBanner && (
              <div
                role="alert"
                data-testid="plan-stale-banner"
                className="rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
              >
                {staleBanner}
              </div>
            )}

            {applyErrorBanner && (
              <div
                role="alert"
                data-testid={fatalDrift ? "plan-drift-banner" : "plan-error-banner"}
                className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              >
                {applyErrorBanner}
              </div>
            )}

            {vm.isNoop ? (
              <p className="text-sm text-muted-foreground">{t("builder.planReview.noop")}</p>
            ) : (
              <>
                {vm.warnings.length > 0 && (
                  <div
                    data-testid="plan-warnings"
                    className="space-y-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950/60 dark:text-amber-200"
                  >
                    <div className="font-medium">{t("builder.planReview.warningsHeading")}</div>
                    <ul className="list-disc ps-5">
                      {vm.warnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-sm font-medium">{t("builder.planReview.stepsHeading")}</div>
                  <ol className="space-y-2">
                    {vm.steps.map((step, idx) => (
                      <li
                        key={step.id}
                        data-testid={`plan-step-${idx}`}
                        className="space-y-2 rounded-md border border-border p-3 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{step.description}</span>
                          <StepClassBadge stepClass={step.class} />
                        </div>

                        {step.blockedReason && (
                          <p
                            data-testid={`plan-blocked-reason-${idx}`}
                            className="text-xs font-medium text-destructive"
                          >
                            {step.blockedReason}
                          </p>
                        )}

                        {step.class === "blocked" && (
                          <BlockedRemedyPanel
                            step={step}
                            stepIndex={idx}
                            {...(() => {
                              const matched = draftFields?.find(
                                (df) =>
                                  (step.targetFieldId && df.key === step.targetFieldId) ||
                                  step.description.includes(`"${df.field.apiName}"`) ||
                                  step.description.includes(df.field.apiName) ||
                                  step.description.includes(df.field.label),
                              );
                              return {
                                draftField: matched?.field,
                                fieldKey: matched?.key ?? step.targetFieldId,
                              };
                            })()}
                            onBackfillChange={onBackfillChange}
                            onUndoStep={onUndoStep}
                          />
                        )}

                        {step.preflight && (
                          <div className="space-y-1.5 rounded bg-muted/40 p-2 text-xs">
                            <div>
                              {step.preflight.passed
                                ? t("builder.planReview.preflightPassed", {
                                    count: step.preflight.affectedRows,
                                  })
                                : t("builder.planReview.preflightFailed", {
                                    count: step.preflight.affectedRows,
                                  })}
                            </div>
                            {step.preflight.sampleRecordIds.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-muted-foreground">
                                  {t("builder.planReview.sampleIds")}
                                </span>
                                <span className="font-mono">
                                  {step.preflight.sampleRecordIds.slice(0, 5).join(", ")}
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  data-testid={`plan-copy-samples-${idx}`}
                                  onClick={() =>
                                    void handleCopySamples(
                                      idx,
                                      step.preflight?.sampleRecordIds.slice(0, 5) ?? [],
                                    )
                                  }
                                >
                                  {copiedStepIdx === idx ? (
                                    <Check className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                                  ) : (
                                    <Copy className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    {copiedStepIdx === idx
                                      ? t("builder.planReview.copiedIds")
                                      : t("builder.planReview.copyIds")}
                                  </span>
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                {vm.allSql.length > 0 && (
                  <details
                    data-testid="plan-technical-details"
                    className="rounded-md border border-border px-3 py-2 text-xs"
                  >
                    <summary className="cursor-pointer font-medium text-muted-foreground">
                      {t("builder.planReview.technicalDetails")}
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-xs text-foreground">
                      {vm.allSql.join("\n")}
                    </pre>
                  </details>
                )}

                {vm.ackRequirement === "checkbox" && (
                  <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
                    <input
                      type="checkbox"
                      checked={confirmedCheckbox}
                      data-testid="plan-ack-checkbox"
                      onChange={(e) => setConfirmedCheckbox(e.target.checked)}
                      className="mt-0.5 h-4 w-4"
                    />
                    <span>{t("builder.planReview.ackCheckbox")}</span>
                  </label>
                )}

                {vm.ackRequirement === "type_model_name" && (
                  <div className="space-y-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-3">
                    <Label htmlFor="plan-ack-model-input">
                      {t("builder.planReview.ackTypeModel", { apiName: modelApiName })}
                    </Label>
                    <Input
                      id="plan-ack-model-input"
                      data-testid="plan-ack-model-input"
                      value={typedModelName}
                      className="font-mono"
                      onChange={(e) => setTypedModelName(e.target.value)}
                    />
                  </div>
                )}

                {vm.ackRequirement === "blocked" && (
                  <p
                    data-testid="plan-blocked-notice"
                    className="text-sm font-medium text-destructive"
                  >
                    {t("builder.planReview.blockedNotice")}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={applyMutation.isPending}
          >
            {t("common.cancel")}
          </Button>
          {retryable && !fatalDrift && (
            <Button
              type="button"
              variant="secondary"
              data-testid="plan-retry-btn"
              disabled={!applyAllowed}
              onClick={() => applyMutation.mutate()}
            >
              {t("builder.planReview.retryApply")}
            </Button>
          )}
          <Button
            type="button"
            variant={vm?.ackRequirement === "type_model_name" ? "destructive" : "default"}
            data-testid="plan-apply-btn"
            disabled={!applyAllowed}
            onClick={() => {
              setStaleBanner(null);
              setApplyErrorBanner(null);
              applyMutation.mutate();
            }}
          >
            {applyMutation.isPending
              ? t("builder.planReview.applying")
              : t("builder.planReview.applyButton")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
