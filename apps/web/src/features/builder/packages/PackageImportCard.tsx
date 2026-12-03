import { type PackagePlanResponse, type SmappPackage, SmappPackageSchema } from "@erp/shared";
import { AlertTriangle, CheckCircle2, Upload, XCircle } from "lucide-react";
import { type ChangeEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { applyAppPackage, planAppPackage } from "@/lib/api/packages";
import { getErrorMessage } from "@/lib/errors";

export interface PackageImportCardProps {
  onApplied?: () => void;
}

export function PackageImportCard({ onApplied }: PackageImportCardProps): ReactElement {
  const { t } = useTranslation();
  const [parsedPkg, setParsedPkg] = useState<SmappPackage | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [plan, setPlan] = useState<PackagePlanResponse | null>(null);
  const [allowDowngrade, setAllowDowngrade] = useState<boolean>(false);
  const [confirmWarnings, setConfirmWarnings] = useState<boolean>(false);
  const [applyPermissions, setApplyPermissions] = useState<boolean>(false);
  const [planning, setPlanning] = useState<boolean>(false);
  const [applying, setApplying] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function runPlan(pkg: SmappPackage, nextAllowDowngrade: boolean): Promise<void> {
    setPlanning(true);
    setErrorMsg(null);
    try {
      const nextPlan = await planAppPackage({
        package: pkg,
        allowDowngrade: nextAllowDowngrade,
      });
      setPlan(nextPlan);
      setConfirmWarnings(false);
    } catch (err) {
      setPlan(null);
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setPlanning(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setErrorMsg(null);
    setPlan(null);
    setParsedPkg(null);
    setAllowDowngrade(false);
    setConfirmWarnings(false);
    setApplyPermissions(false);

    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      const validated = SmappPackageSchema.safeParse(raw);
      if (!validated.success) {
        setErrorMsg(t("builder.packages.import.invalidFile"));
        return;
      }
      setParsedPkg(validated.data);
      await runPlan(validated.data, false);
    } catch {
      setErrorMsg(t("builder.packages.import.invalidJson"));
    }
  }

  async function handleToggleAllowDowngrade(checked: boolean): Promise<void> {
    setAllowDowngrade(checked);
    if (parsedPkg) {
      await runPlan(parsedPkg, checked);
    }
  }

  async function handleApply(): Promise<void> {
    if (!parsedPkg || !plan) return;
    setApplying(true);
    setErrorMsg(null);
    try {
      const res = await applyAppPackage({
        package: parsedPkg,
        allowDowngrade,
        confirmWarnings,
        applyPermissions,
      });
      toast.success(
        t("builder.packages.import.appliedToast", {
          app: res.install.appApiName,
          version: res.install.packageVersion,
        }),
      );
      setParsedPkg(null);
      setPlan(null);
      setFileName(null);
      onApplied?.();
    } catch (err) {
      setErrorMsg(getErrorMessage(t, err));
    } finally {
      setApplying(false);
    }
  }

  const canApply =
    plan !== null &&
    plan.blockers.length === 0 &&
    (plan.warnings.length === 0 || confirmWarnings) &&
    !planning &&
    !applying;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("builder.packages.import.title")}</CardTitle>
        <CardDescription>{t("builder.packages.import.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="pkg-import-file">{t("builder.packages.import.fileLabel")}</Label>
          <input
            id="pkg-import-file"
            type="file"
            accept=".smapp,.json,application/json"
            onChange={(e) => void handleFileChange(e)}
            className="block w-full text-sm file:me-4 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary-foreground"
          />
          {fileName && (
            <p className="text-xs text-muted-foreground">
              {t("builder.packages.import.selectedFile", { fileName })}
            </p>
          )}
        </div>

        {planning && (
          <p className="text-sm text-muted-foreground">{t("builder.packages.import.planning")}</p>
        )}

        {errorMsg && (
          <p role="alert" className="text-sm text-destructive">
            {errorMsg}
          </p>
        )}

        {plan && (
          <div className="space-y-4 rounded-md border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">
                  {t("builder.packages.import.appHeading", {
                    label: plan.appLabel,
                    apiName: plan.appApiName,
                  })}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {plan.currentVersion
                    ? t("builder.packages.import.versionUpgrade", {
                        from: plan.currentVersion,
                        to: plan.incomingVersion,
                      })
                    : t("builder.packages.import.versionInstall", {
                        version: plan.incomingVersion,
                      })}
                </p>
              </div>
              <Badge variant={plan.mode === "install" ? "default" : "secondary"}>
                {plan.mode === "install"
                  ? t("builder.packages.modes.install")
                  : t("builder.packages.modes.upgrade")}
              </Badge>
            </div>

            {plan.blockers.length > 0 && (
              <div
                role="alert"
                className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
              >
                <div className="flex items-center gap-1.5 font-medium">
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t("builder.packages.import.blockersHeading")}</span>
                </div>
                <ul className="list-disc space-y-0.5 ps-5">
                  {plan.blockers.map((b, i) => (
                    <li key={`${b.code}-${i}`}>{b.message}</li>
                  ))}
                </ul>
              </div>
            )}

            {plan.warnings.length > 0 && (
              <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  <span>{t("builder.packages.import.warningsHeading")}</span>
                </div>
                <ul className="list-disc space-y-0.5 ps-5">
                  {plan.warnings.map((w, i) => (
                    <li key={`${w.code}-${i}`}>{w.message}</li>
                  ))}
                </ul>
              </div>
            )}

            {plan.blockers.length === 0 && plan.warnings.length === 0 && (
              <div className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>{t("builder.packages.import.readySummary")}</span>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                {t("builder.packages.import.modelsHeading")}
              </h4>
              <ul className="space-y-1 text-sm">
                {plan.modelPlans.map((mp) => (
                  <li
                    key={mp.modelApiName}
                    className="flex items-center justify-between rounded border px-2.5 py-1.5"
                  >
                    <span className="font-mono text-xs">{mp.modelApiName}</span>
                    <span className="text-xs text-muted-foreground">
                      {t(`builder.packages.import.modelAction.${mp.action}`, {
                        fields: mp.newFieldCount,
                        steps: mp.stepCount,
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              <span>
                {t("builder.packages.import.countsSummary", {
                  models: plan.itemCounts.models,
                  scripts: plan.itemCounts.scripts,
                  workflows: plan.itemCounts.workflows,
                  rules: plan.itemCounts.rules,
                  actions: plan.itemCounts.actions,
                  dashboards: plan.itemCounts.dashboards,
                })}
              </span>
            </div>

            <div className="space-y-2 border-t pt-3">
              {plan.versionComparison === "downgrade" && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={allowDowngrade}
                    onChange={(e) => void handleToggleAllowDowngrade(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.packages.import.allowDowngrade")}</span>
                </label>
              )}

              {plan.warnings.length > 0 && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={confirmWarnings}
                    onChange={(e) => setConfirmWarnings(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.packages.import.confirmWarnings")}</span>
                </label>
              )}

              {plan.hasPermissions && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={applyPermissions}
                    onChange={(e) => setApplyPermissions(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span>{t("builder.packages.import.applyPermissions")}</span>
                </label>
              )}
            </div>

            <Button type="button" onClick={() => void handleApply()} disabled={!canApply}>
              <Upload className="me-2 h-4 w-4" aria-hidden="true" />
              {applying
                ? t("builder.packages.import.applying")
                : t("builder.packages.import.apply")}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
