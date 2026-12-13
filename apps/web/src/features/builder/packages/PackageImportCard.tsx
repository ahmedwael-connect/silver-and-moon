import {
  type PackagePlanResponse,
  type SmappLicenseToken,
  SmappLicenseTokenSchema,
  type SmappPackage,
} from "@erp/shared";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { type ChangeEvent, type ReactElement, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { applyAppPackage, planAppPackage } from "@/lib/api/packages";
import { getErrorMessage } from "@/lib/errors";

export interface SelectedStarterPackage {
  package: SmappPackage;
  fileName: string;
  requestId: number;
}

export interface PackageImportCardProps {
  onApplied?: () => void;
  selectedStarter?: SelectedStarterPackage | null;
}

export function PackageImportCard({
  onApplied,
  selectedStarter,
}: PackageImportCardProps): ReactElement {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;
  const [parsedPkg, setParsedPkg] = useState<SmappPackage | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [plan, setPlan] = useState<PackagePlanResponse | null>(null);
  const [allowDowngrade, setAllowDowngrade] = useState<boolean>(false);
  const [confirmWarnings, setConfirmWarnings] = useState<boolean>(false);
  const [applyPermissions, setApplyPermissions] = useState<boolean>(false);
  const [planning, setPlanning] = useState<boolean>(false);
  const [applying, setApplying] = useState<boolean>(false);
  const [licenseTokenText, setLicenseTokenText] = useState<string>("");
  const [parsedLicenseToken, setParsedLicenseToken] = useState<SmappLicenseToken | undefined>(
    undefined,
  );
  const [licenseParseError, setLicenseParseError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function runPlan(
    pkg: SmappPackage,
    nextAllowDowngrade: boolean,
    nextLicenseToken: SmappLicenseToken | undefined = parsedLicenseToken,
  ): Promise<void> {
    setPlanning(true);
    setErrorMsg(null);
    try {
      const nextPlan = await planAppPackage({
        package: pkg,
        allowDowngrade: nextAllowDowngrade,
        ...(nextLicenseToken ? { licenseToken: nextLicenseToken } : {}),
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

  useEffect(() => {
    if (!selectedStarter) {
      setPlanning(false);
      return;
    }
    let cancelled = false;
    setFileName(selectedStarter.fileName);
    setErrorMsg(null);
    setPlan(null);
    setParsedPkg(selectedStarter.package);
    setAllowDowngrade(false);
    setConfirmWarnings(false);
    setApplyPermissions(true);
    setLicenseTokenText("");
    setParsedLicenseToken(undefined);
    setLicenseParseError(null);
    setPlanning(true);
    void planAppPackage({
      package: selectedStarter.package,
      allowDowngrade: false,
    })
      .then((nextPlan) => {
        if (!cancelled) {
          setPlan(nextPlan);
          setConfirmWarnings(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setPlan(null);
          setErrorMsg(getErrorMessage(tRef.current, err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPlanning(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStarter]);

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
    setLicenseTokenText("");
    setParsedLicenseToken(undefined);
    setLicenseParseError(null);

    try {
      const text = await file.text();
      const raw: unknown = JSON.parse(text);
      if (
        typeof raw !== "object" ||
        raw === null ||
        Array.isArray(raw) ||
        !("formatVersion" in raw) ||
        !("manifest" in raw)
      ) {
        setErrorMsg(t("builder.packages.import.invalidFile"));
        return;
      }
      const candidate = raw as SmappPackage;
      setParsedPkg(candidate);
      await runPlan(candidate, false, undefined);
    } catch {
      setErrorMsg(t("builder.packages.import.invalidJson"));
    }
  }

  async function handleCheckLicense(): Promise<void> {
    if (!parsedPkg) return;
    const trimmed = licenseTokenText.trim();
    if (!trimmed) {
      setParsedLicenseToken(undefined);
      setLicenseParseError(null);
      await runPlan(parsedPkg, allowDowngrade, undefined);
      return;
    }
    try {
      const raw: unknown = JSON.parse(trimmed);
      const validated = SmappLicenseTokenSchema.safeParse(raw);
      if (!validated.success) {
        setLicenseParseError(t("builder.packages.import.invalidLicenseJson"));
        return;
      }
      setLicenseParseError(null);
      setParsedLicenseToken(validated.data);
      await runPlan(parsedPkg, allowDowngrade, validated.data);
    } catch {
      setLicenseParseError(t("builder.packages.import.invalidLicenseJson"));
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
        ...(parsedLicenseToken ? { licenseToken: parsedLicenseToken } : {}),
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
      setLicenseTokenText("");
      setParsedLicenseToken(undefined);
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
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant={plan.mode === "install" ? "default" : "secondary"}>
                  {plan.mode === "install"
                    ? t("builder.packages.modes.install")
                    : t("builder.packages.modes.upgrade")}
                </Badge>
                {plan.signatureStatus && (
                  <Badge
                    data-testid="signature-status-badge"
                    variant={plan.signatureStatus === "verified" ? "default" : "outline"}
                    className={
                      plan.signatureStatus === "invalid" || plan.signatureStatus === "untrusted_key"
                        ? "border-destructive/50 bg-destructive/10 text-destructive"
                        : undefined
                    }
                  >
                    <ShieldCheck className="me-1 h-3 w-3" aria-hidden="true" />
                    {t(`builder.packages.signatureStatus.${plan.signatureStatus}`)}
                  </Badge>
                )}
                {plan.locked && (
                  <Badge data-testid="locked-paid-app-badge" variant="secondary">
                    <Lock className="me-1 h-3 w-3" aria-hidden="true" />
                    {t("builder.packages.import.lockedPaidApp")}
                  </Badge>
                )}
              </div>
            </div>

            {plan.publisher && (
              <p className="text-xs text-muted-foreground">
                {t("builder.packages.import.publisherLabel", { publisher: plan.publisher })}
              </p>
            )}

            {plan.compatibility && plan.compatibility.appliedMigrations.length > 0 && (
              <div
                data-testid="compat-migration-banner"
                className="space-y-1.5 rounded-md border border-sky-500/40 bg-sky-500/5 p-3"
              >
                <p className="text-xs font-semibold text-sky-800 dark:text-sky-200">
                  {t("builder.packages.import.compatBanner.title", {
                    from: plan.compatibility.sourceFormatVersion,
                    to: plan.compatibility.targetFormatVersion,
                    sdk: plan.compatibility.effectiveSdkVersion,
                  })}
                </p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {plan.compatibility.appliedMigrations.map((step, idx) => (
                    <li key={`${step.id}-${idx}`}>{step.description}</li>
                  ))}
                </ul>
              </div>
            )}

            {plan.requiresLicense && (
              <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor="pkg-license-token"
                    className="flex items-center gap-1.5 text-xs font-medium"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.packages.import.licenseTokenLabel")}</span>
                  </Label>
                  <Badge
                    data-testid="license-status-badge"
                    variant={plan.licenseStatus === "valid" ? "default" : "outline"}
                    className={
                      plan.licenseStatus !== "valid"
                        ? "border-destructive/50 bg-destructive/10 text-destructive"
                        : undefined
                    }
                  >
                    {t(`builder.packages.licenseStatus.${plan.licenseStatus ?? "missing"}`)}
                  </Badge>
                </div>
                <textarea
                  id="pkg-license-token"
                  data-testid="license-token-input"
                  rows={3}
                  value={licenseTokenText}
                  onChange={(e) => setLicenseTokenText(e.target.value)}
                  placeholder={t("builder.packages.import.licenseTokenPlaceholder")}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                {licenseParseError && (
                  <p role="alert" className="text-xs text-destructive">
                    {licenseParseError}
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleCheckLicense()}
                  disabled={planning}
                >
                  {t("builder.packages.import.verifyLicenseBtn")}
                </Button>
              </div>
            )}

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

            <Button
              type="button"
              data-testid="package-apply-btn"
              onClick={() => void handleApply()}
              disabled={!canApply}
            >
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
