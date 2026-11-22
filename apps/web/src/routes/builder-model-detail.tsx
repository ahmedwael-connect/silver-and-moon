import {
  API_NAME_PATTERN,
  type DesiredModelSpec,
  type DriftDiscrepancy,
  type FieldDto,
  type ModelVerificationReport,
} from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { CheckCircle2, ExternalLink, Pencil, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { type FormEvent, type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ErrorState } from "@/components/state/ErrorState";
import { NotFoundPage } from "@/components/state/NotFoundPage";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useAuth } from "@/features/auth/AuthContext";
import { archiveModelDesiredSpec, modelToDesiredSpec } from "@/features/builder/draft";
import { PlanReviewDialog } from "@/features/builder/PlanReviewDialog";
import { useMetaOverview } from "@/features/builder/useMetaOverview";
import { fetchModelChanges, fetchModelDetail, verifyModel } from "@/lib/api/meta";
import { queryKeys } from "@/lib/query-keys";

function formatFieldConfigSummary(field: FieldDto): string {
  if (field.type === "decimal") {
    const precision = typeof field.config.precision === "number" ? field.config.precision : 18;
    const scale = typeof field.config.scale === "number" ? field.config.scale : 4;
    return `${precision}, ${scale}`;
  }
  if (field.type === "select" && Array.isArray(field.config.options)) {
    return `${field.config.options.length}`;
  }
  if (field.type === "many_to_one" && field.relation) {
    return field.relation.onDelete;
  }
  return "—";
}

function formatDiscrepancyMessage(d: DriftDiscrepancy, fields: FieldDto[], t: TFunction): string {
  const matchedField = fields.find(
    (f) =>
      f.physicalColumn === d.target ||
      d.target.includes(f.physicalColumn) ||
      f.apiName === d.target ||
      d.target.startsWith(`${f.apiName} (`) ||
      f.id === d.target,
  );
  const fieldLabel = matchedField
    ? `${matchedField.label} (${matchedField.apiName})`
    : t("builder.modelDetail.structureHeading");
  return t(`builder.modelDetail.integrityKinds.${d.kind}`, { field: fieldLabel });
}

export function BuilderModelDetailPage(): ReactElement {
  const { app: appApiName = "", model: modelApiName = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const overviewQuery = useMetaOverview();

  const [verifyReport, setVerifyReport] = useState<ModelVerificationReport | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameLabel, setRenameLabel] = useState("");
  const [renameApiName, setRenameApiName] = useState("");
  const [renameErrors, setRenameErrors] = useState<{ label?: string; apiName?: string }>({});

  const [planDialogState, setPlanDialogState] = useState<{
    open: boolean;
    mode: "rename" | "archive";
    title: string;
    desiredSpec: DesiredModelSpec | null;
  }>({ open: false, mode: "rename", title: "", desiredSpec: null });

  const overviewApp = overviewQuery.data?.apps.find((a) => a.apiName === appApiName);
  const overviewModel = overviewApp?.models.find((m) => m.apiName === modelApiName);
  const modelId = overviewModel?.id ?? "";

  const detailQuery = useQuery({
    queryKey: queryKeys.meta.model(modelId),
    queryFn: ({ signal }) => fetchModelDetail(modelId, signal),
    enabled: modelId.length > 0,
  });

  const changesQuery = useQuery({
    queryKey: queryKeys.meta.changes(modelId),
    queryFn: ({ signal }) => fetchModelChanges(modelId, signal),
    enabled: modelId.length > 0,
  });

  if (overviewQuery.isPending) {
    return <PageLoading />;
  }

  if (overviewQuery.isError) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  if (!overviewApp || !overviewModel) {
    return <NotFoundPage />;
  }

  if (detailQuery.isPending) {
    return <PageLoading />;
  }

  if (detailQuery.isError) {
    return <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} />;
  }

  const model = detailQuery.data;
  const companies = user?.companies ?? [];
  const defaultCompany = companies.find((c) => c.isDefault) ?? companies[0];

  const handleVerify = async (): Promise<void> => {
    setVerifying(true);
    setVerifyError(null);
    try {
      const report = await verifyModel(model.id);
      setVerifyReport(report);
    } catch {
      setVerifyError(t("errors.UNKNOWN"));
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{model.label}</h1>
            <Badge variant="secondary">
              {model.scope === "company"
                ? t("builder.models.scopeCompany")
                : t("builder.models.scopeShared")}
            </Badge>
            <Badge variant="outline">
              {t("builder.models.revision", { revision: model.revision })}
            </Badge>
          </div>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{model.apiName}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            data-testid="verify-model-btn"
            disabled={verifying}
            onClick={() => void handleVerify()}
          >
            <ShieldCheck className="me-2 h-4 w-4" aria-hidden="true" />
            <span>
              {verifying
                ? t("builder.modelDetail.checkingIntegrity")
                : t("builder.modelDetail.integrityCheck")}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            data-testid="rename-model-btn"
            onClick={() => {
              setRenameLabel(model.label);
              setRenameApiName(model.apiName);
              setRenameErrors({});
              setRenameOpen(true);
            }}
          >
            <Pencil className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.modelDetail.renameModel")}</span>
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-testid="archive-model-btn"
            onClick={() => {
              setPlanDialogState({
                open: true,
                mode: "archive",
                title: t("builder.modelDetail.archiveDialogTitle"),
                desiredSpec: archiveModelDesiredSpec(),
              });
            }}
          >
            <Trash2 className="me-2 h-4 w-4" aria-hidden="true" />
            <span>{t("builder.modelDetail.archiveModel")}</span>
          </Button>
          {defaultCompany ? (
            <Button asChild variant="secondary" data-testid="open-in-app-btn">
              <Link to={`/c/${defaultCompany.code}/apps/${appApiName}/${model.apiName}`}>
                <ExternalLink className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("builder.modelDetail.openInApp")}</span>
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled
              title={t("builder.modelDetail.openInAppDisabled")}
              data-testid="open-in-app-btn"
            >
              <ExternalLink className="me-2 h-4 w-4" aria-hidden="true" />
              <span>{t("builder.modelDetail.openInApp")}</span>
            </Button>
          )}
        </div>
      </div>

      {verifyError && (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {verifyError}
        </div>
      )}

      {verifyReport && (
        <div
          data-testid="integrity-report"
          role="status"
          className={
            verifyReport.clean
              ? "flex items-start gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900"
              : "space-y-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-950"
          }
        >
          {verifyReport.clean ? (
            <>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("builder.modelDetail.integrityClean")}</span>
            </>
          ) : (
            <>
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <div className="font-medium">
                  {t("builder.modelDetail.integrityDrift", {
                    count: verifyReport.discrepancies.length,
                  })}
                </div>
                <ul className="list-disc ps-5">
                  {verifyReport.discrepancies.map((d, idx) => (
                    <li key={`${d.kind}-${idx}`}>{formatDiscrepancyMessage(d, model.fields, t)}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("builder.modelDetail.structureHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="py-2 pe-4 font-medium">
                    {t("builder.modelDetail.columns.label")}
                  </th>
                  <th className="py-2 pe-4 font-medium">
                    {t("builder.modelDetail.columns.apiName")}
                  </th>
                  <th className="py-2 pe-4 font-medium">{t("builder.modelDetail.columns.type")}</th>
                  <th className="py-2 pe-4 font-medium">
                    {t("builder.modelDetail.columns.required")}
                  </th>
                  <th className="py-2 pe-4 font-medium">
                    {t("builder.modelDetail.columns.unique")}
                  </th>
                  <th className="py-2 pe-4 font-medium">
                    {t("builder.modelDetail.columns.config")}
                  </th>
                  <th className="py-2 font-medium">{t("builder.modelDetail.columns.target")}</th>
                </tr>
              </thead>
              <tbody>
                {model.fields.map((field) => (
                  <tr
                    key={field.id}
                    data-testid={`structure-field-row-${field.apiName}`}
                    className="border-b border-border/60 last:border-b-0"
                  >
                    <td className="py-2.5 pe-4 font-medium">{field.label}</td>
                    <td className="py-2.5 pe-4 font-mono text-xs">{field.apiName}</td>
                    <td className="py-2.5 pe-4">{t(`builder.fieldEditor.types.${field.type}`)}</td>
                    <td className="py-2.5 pe-4">
                      {field.required ? t("common.yes") : t("common.no")}
                    </td>
                    <td className="py-2.5 pe-4">
                      {field.unique ? t("common.yes") : t("common.no")}
                    </td>
                    <td className="py-2.5 pe-4 font-mono text-xs">
                      {formatFieldConfigSummary(field)}
                    </td>
                    <td className="py-2.5">
                      {field.relation?.targetAppApiName && field.relation?.targetModelApiName ? (
                        <Link
                          to={`/builder/apps/${field.relation.targetAppApiName}/models/${field.relation.targetModelApiName}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {field.relation.targetModelLabel ?? field.relation.targetModelApiName}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">{t("form.booleanEmpty")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card id="change-log-panel" data-testid="change-log-panel">
        <CardHeader>
          <CardTitle>{t("builder.modelDetail.changeLogHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          {changesQuery.isPending && <PageLoading />}
          {changesQuery.isError && (
            <ErrorState error={changesQuery.error} onRetry={() => void changesQuery.refetch()} />
          )}
          {changesQuery.data && changesQuery.data.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t("builder.modelDetail.changeLogEmpty")}
            </p>
          )}
          {changesQuery.data && changesQuery.data.length > 0 && (
            <ul className="space-y-3">
              {changesQuery.data.map((entry) => (
                <li
                  key={entry.id}
                  data-testid={`change-log-entry-${entry.revisionTo}`}
                  className="rounded-md border border-border p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">
                        {t("builder.modelDetail.revisionBadge", {
                          from: entry.revisionFrom,
                          to: entry.revisionTo,
                        })}
                      </Badge>
                      <Badge variant="secondary">
                        {t(`builder.planReview.classes.${entry.highestClass}`)}
                      </Badge>
                      {entry.appliedBy && (
                        <span className="text-xs text-muted-foreground">
                          {t("builder.modelDetail.byActor", {
                            actor: entry.appliedByName ?? entry.appliedBy,
                          })}
                        </span>
                      )}
                    </div>
                    <time
                      dateTime={entry.appliedAt}
                      title={entry.appliedAt}
                      className="text-xs text-muted-foreground"
                    >
                      {new Date(entry.appliedAt).toLocaleString()}
                    </time>
                  </div>
                  <p className="mt-1.5 text-muted-foreground">{entry.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent data-testid="rename-model-dialog">
          <DialogHeader>
            <DialogTitle>{t("builder.modelDetail.renameDialogTitle")}</DialogTitle>
            <DialogDescription>{t("builder.modelDetail.renameDialogDesc")}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              const errs: { label?: string; apiName?: string } = {};
              if (renameLabel.trim().length === 0) {
                errs.label = t("builder.fieldEditor.errors.labelRequired");
              }
              const trimmedApi = renameApiName.trim();
              if (trimmedApi.length === 0) {
                errs.apiName = t("builder.fieldEditor.errors.apiNameRequired");
              } else if (!API_NAME_PATTERN.test(trimmedApi)) {
                errs.apiName = t("builder.fieldEditor.errors.apiNameInvalid");
              }
              if (Object.keys(errs).length > 0) {
                setRenameErrors(errs);
                return;
              }
              setRenameOpen(false);
              setPlanDialogState({
                open: true,
                mode: "rename",
                title: t("builder.modelDetail.renameDialogTitle"),
                desiredSpec: modelToDesiredSpec(model, {
                  label: renameLabel.trim(),
                  apiName: trimmedApi,
                }),
              });
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="rename-model-label">{t("builder.names.label")}</Label>
              <Input
                id="rename-model-label"
                value={renameLabel}
                aria-invalid={Boolean(renameErrors.label)}
                onChange={(e) => {
                  setRenameLabel(e.target.value);
                  setRenameErrors((prev) => {
                    const next = { ...prev };
                    delete next.label;
                    return next;
                  });
                }}
              />
              {renameErrors.label && (
                <p role="alert" className="text-xs text-destructive">
                  {renameErrors.label}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rename-model-api-name">{t("builder.names.apiName")}</Label>
              <Input
                id="rename-model-api-name"
                value={renameApiName}
                className="font-mono"
                aria-invalid={Boolean(renameErrors.apiName)}
                onChange={(e) => {
                  setRenameApiName(e.target.value);
                  setRenameErrors((prev) => {
                    const next = { ...prev };
                    delete next.apiName;
                    return next;
                  });
                }}
              />
              {renameErrors.apiName && (
                <p role="alert" className="text-xs text-destructive">
                  {renameErrors.apiName}
                </p>
              )}
            </div>

            <DialogFooter className="gap-2 sm:justify-end">
              <Button type="button" variant="outline" onClick={() => setRenameOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" data-testid="rename-model-review-btn">
                {t("builder.wizard.next")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <PlanReviewDialog
        open={planDialogState.open}
        onOpenChange={(next) => setPlanDialogState((prev) => ({ ...prev, open: next }))}
        modelId={model.id}
        modelApiName={model.apiName}
        desiredSpec={planDialogState.desiredSpec}
        title={planDialogState.title}
        onApplied={(result) => {
          if (planDialogState.mode === "archive") {
            navigate(`/builder/apps/${appApiName}`, { replace: true });
          } else {
            navigate(`/builder/apps/${appApiName}/models/${result.model.apiName}`, {
              replace: true,
            });
          }
        }}
      />
    </div>
  );
}
