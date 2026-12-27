import { AlertTriangle, CheckCircle2, Loader2, PackagePlus, XCircle } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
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
import { getErrorMessage } from "@/lib/errors";
import { type InstallableAppItem, resolveInstallChain } from "./dependency-resolver";

export type InstallStepPhase = "idle" | "planning" | "installing" | "done" | "failed";

export interface StarterInstallModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: InstallableAppItem | null;
  catalog: readonly InstallableAppItem[];
  onInstallItem: (
    item: InstallableAppItem,
    onPhase: (phase: "planning" | "installing") => void,
  ) => Promise<void>;
  onComplete?: (installedApiNames: string[]) => void | Promise<void>;
}

export function StarterInstallModal({
  open,
  onOpenChange,
  target,
  catalog,
  onInstallItem,
  onComplete,
}: StarterInstallModalProps): ReactElement {
  const { t } = useTranslation();
  const [stepPhases, setStepPhases] = useState<Record<string, InstallStepPhase>>({});
  const [isRunning, setIsRunning] = useState(false);
  const [completedNames, setCompletedNames] = useState<string[] | null>(null);
  const [failure, setFailure] = useState<{ app: string; error: string } | null>(null);

  const chain = useMemo(() => {
    if (!target) {
      return { steps: [], missingDeps: [], hasCycle: false };
    }
    return resolveInstallChain(target.apiName, catalog);
  }, [target, catalog]);

  useEffect(() => {
    if (open) {
      setStepPhases({});
      setIsRunning(false);
      setCompletedNames(null);
      setFailure(null);
    }
  }, [open, target?.apiName]);

  const stepsToInstall = useMemo(() => {
    if (!target) return [];
    const pending = chain.steps.filter((s) => !s.alreadyInstalled).map((s) => s.item);
    // Allow re-syncing an already-installed target when no dependencies are missing.
    if (pending.length === 0 && target.installed) {
      return [target];
    }
    return pending;
  }, [chain.steps, target]);

  const isResyncOnly = Boolean(target?.installed && chain.steps.every((s) => s.alreadyInstalled));
  const isAllDone = completedNames !== null && failure === null;

  async function handleInstallAll(): Promise<void> {
    if (!target || isRunning || stepsToInstall.length === 0) {
      return;
    }

    setIsRunning(true);
    setFailure(null);
    setCompletedNames(null);
    const installed: string[] = [];

    for (const item of stepsToInstall) {
      try {
        setStepPhases((prev) => ({ ...prev, [item.apiName]: "planning" }));
        await onInstallItem(item, (phase) => {
          setStepPhases((prev) => ({ ...prev, [item.apiName]: phase }));
        });
        setStepPhases((prev) => ({ ...prev, [item.apiName]: "done" }));
        installed.push(item.apiName);
      } catch (err) {
        const message = getErrorMessage(t, err);
        setStepPhases((prev) => ({ ...prev, [item.apiName]: "failed" }));
        setFailure({ app: item.label, error: message });
        setIsRunning(false);
        if (installed.length > 0 && onComplete) {
          await onComplete(installed);
        }
        return;
      }
    }

    setCompletedNames(installed);
    setIsRunning(false);
    if (onComplete) {
      await onComplete(installed);
    }
  }

  function renderStepBadge(apiName: string, alreadyInstalled: boolean): ReactElement {
    const phase = stepPhases[apiName] ?? "idle";
    if (phase === "planning") {
      return (
        <Badge variant="secondary" data-testid={`install-step-status-${apiName}`}>
          <Loader2 className="me-1 h-3 w-3 animate-spin" aria-hidden="true" />
          {t("builder.packages.installModal.stepPlanning")}
        </Badge>
      );
    }
    if (phase === "installing") {
      return (
        <Badge variant="secondary" data-testid={`install-step-status-${apiName}`}>
          <Loader2 className="me-1 h-3 w-3 animate-spin" aria-hidden="true" />
          {t("builder.packages.installModal.stepInstalling")}
        </Badge>
      );
    }
    if (phase === "done") {
      return (
        <Badge
          variant="default"
          className="bg-emerald-700 text-white"
          data-testid={`install-step-status-${apiName}`}
        >
          <CheckCircle2 className="me-1 h-3 w-3" aria-hidden="true" />
          {t("builder.packages.installModal.stepDone")}
        </Badge>
      );
    }
    if (phase === "failed") {
      return (
        <Badge variant="destructive" data-testid={`install-step-status-${apiName}`}>
          <XCircle className="me-1 h-3 w-3" aria-hidden="true" />
          {t("builder.packages.installModal.stepFailed")}
        </Badge>
      );
    }
    if (alreadyInstalled) {
      return (
        <Badge
          variant="default"
          className="bg-emerald-700 text-white"
          data-testid={`install-step-status-${apiName}`}
        >
          <CheckCircle2 className="me-1 h-3 w-3" aria-hidden="true" />
          {t("builder.packages.installModal.stepInstalled")}
        </Badge>
      );
    }
    return (
      <Badge variant="outline" data-testid={`install-step-status-${apiName}`}>
        {t("builder.packages.installModal.stepWillInstall")}
      </Badge>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isRunning) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent data-testid="starter-install-modal">
        <DialogHeader>
          <DialogTitle>
            {isResyncOnly
              ? t("builder.packages.installModal.titleResync", { app: target?.label ?? "" })
              : t("builder.packages.installModal.title", { app: target?.label ?? "" })}
          </DialogTitle>
          <DialogDescription>{t("builder.packages.installModal.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {chain.hasCycle ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("builder.packages.installModal.cycleWarning")}</span>
            </div>
          ) : null}

          {chain.missingDeps.length > 0 ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {t("builder.packages.installModal.missingFromCatalog", {
                  deps: chain.missingDeps.join(", "),
                })}
              </span>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t("builder.packages.installModal.chainHeading")}
            </div>
            <ol className="space-y-2" data-testid="starter-install-chain">
              {chain.steps.map((step, index) => (
                <li
                  key={step.item.apiName}
                  data-testid={`install-step-${step.item.apiName}`}
                  className="flex items-center justify-between gap-3 rounded-md border bg-card px-3 py-2 text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="truncate font-medium">{step.item.label}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">
                      {step.item.apiName}
                    </span>
                    {step.item.version ? (
                      <Badge variant="outline" className="shrink-0 text-[10px]">
                        {t("builder.packages.starters.versionBadge", {
                          version: step.item.version,
                        })}
                      </Badge>
                    ) : null}
                    {step.isTarget ? (
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {t("builder.packages.installModal.stepTarget")}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="shrink-0">
                    {renderStepBadge(step.item.apiName, step.alreadyInstalled)}
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {failure ? (
            <div
              role="alert"
              data-testid="starter-install-error"
              className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {t("builder.packages.installModal.failedSummary", {
                  app: failure.app,
                  error: failure.error,
                })}
              </span>
            </div>
          ) : null}

          {isAllDone && completedNames ? (
            <div
              role="status"
              data-testid="starter-install-success"
              className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {t("builder.packages.installModal.successSummary", {
                  apps: completedNames.join(", "),
                })}
              </span>
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isRunning}
            onClick={() => onOpenChange(false)}
            data-testid="starter-install-close-btn"
          >
            {isAllDone
              ? t("builder.packages.installModal.doneAction")
              : t("builder.packages.installModal.closeAction")}
          </Button>
          {!isAllDone ? (
            <Button
              type="button"
              disabled={isRunning || chain.missingDeps.length > 0 || stepsToInstall.length === 0}
              onClick={() => void handleInstallAll()}
              data-testid="starter-install-confirm-btn"
            >
              {isRunning ? (
                <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <PackagePlus className="me-2 h-4 w-4" aria-hidden="true" />
              )}
              {isRunning
                ? t("builder.packages.installModal.installingAction")
                : isResyncOnly
                  ? t("builder.packages.installModal.resyncAction")
                  : stepsToInstall.length > 1
                    ? t("builder.packages.installModal.installAllAction", {
                        count: stepsToInstall.length,
                      })
                    : t("builder.packages.installModal.installSingleAction")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
