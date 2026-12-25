import {
  type CatalogModel,
  type CsvImportResult,
  type ImportColumnMapping,
  type ImportPreviewResult,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Download, FileSpreadsheet, Upload } from "lucide-react";
import { type ReactElement, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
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
import { importRecordsCsv, previewImportFile, triggerBlobDownload } from "@/lib/api/csv";
import { getErrorMessage } from "@/lib/errors";
import { buildTemplateCsv, summarizeImportResult } from "./csv-helpers";

export type ImportWizardStep = "upload" | "map" | "review";

export interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  model: CatalogModel;
}

const SKIP_VALUE = "__skip__";

function formatFieldOption(field: { label: string; apiName: string }): string {
  return `${field.label} (${field.apiName})`;
}

export function CsvImportDialog({
  open,
  onOpenChange,
  companyCode,
  companyId,
  appApiName,
  model,
}: CsvImportDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const fileInputId = useId();
  const upsertSelectId = useId();

  const [step, setStep] = useState<ImportWizardStep>("upload");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewResult, setPreviewResult] = useState<ImportPreviewResult | null>(null);
  const [mapping, setMapping] = useState<ImportColumnMapping>({});
  const [upsertKey, setUpsertKey] = useState<string>("");
  const [dryRunResult, setDryRunResult] = useState<CsvImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const isBusy = isPreviewing || isValidating || isImporting;
  const summary = dryRunResult ? summarizeImportResult(dryRunResult) : null;
  const uniqueFields = model.fields.filter((f) => f.unique);

  const resetState = (): void => {
    setStep("upload");
    setSelectedFile(null);
    setPreviewResult(null);
    setMapping({});
    setUpsertKey("");
    setDryRunResult(null);
    setErrorMessage(null);
  };

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen && isBusy) {
      return;
    }
    if (!nextOpen) {
      resetState();
    }
    onOpenChange(nextOpen);
  };

  const handleDownloadTemplate = (): void => {
    const csvText = buildTemplateCsv(model);
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
    triggerBlobDownload(blob, `${model.apiName}-template.csv`);
  };

  const handleFileChange = (file: File | null): void => {
    setSelectedFile(file);
    setPreviewResult(null);
    setMapping({});
    setDryRunResult(null);
    setErrorMessage(null);
  };

  const handlePreviewFile = async (): Promise<void> => {
    if (!selectedFile) return;
    setIsPreviewing(true);
    setErrorMessage(null);
    try {
      const preview = await previewImportFile({
        companyId,
        app: appApiName,
        model: model.apiName,
        file: selectedFile,
      });
      setPreviewResult(preview);
      setMapping(preview.suggestedMapping);
      setDryRunResult(null);
      setStep("map");
    } catch (err) {
      setErrorMessage(getErrorMessage(t, err));
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleMappingChange = (sourceHeader: string, targetValue: string): void => {
    setMapping((prev) => ({
      ...prev,
      [sourceHeader]: targetValue === SKIP_VALUE ? null : targetValue,
    }));
    setDryRunResult(null);
  };

  const buildRequestMapping = (): ImportColumnMapping | undefined => {
    if (!previewResult) return undefined;
    return mapping;
  };

  const handleDryRun = async (): Promise<void> => {
    if (!selectedFile) return;
    setIsValidating(true);
    setErrorMessage(null);
    try {
      const result = await importRecordsCsv({
        companyId,
        app: appApiName,
        model: model.apiName,
        file: selectedFile,
        dryRun: true,
        ...(previewResult ? { mapping: buildRequestMapping() } : {}),
        ...(upsertKey ? { upsertKey } : {}),
      });
      setDryRunResult(result);
      setStep("review");
    } catch (err) {
      setDryRunResult(null);
      setErrorMessage(getErrorMessage(t, err));
    } finally {
      setIsValidating(false);
    }
  };

  const handleCommitImport = async (): Promise<void> => {
    if (!selectedFile || !summary?.canCommit) return;
    setIsImporting(true);
    setErrorMessage(null);
    try {
      const result = await importRecordsCsv({
        companyId,
        app: appApiName,
        model: model.apiName,
        file: selectedFile,
        dryRun: false,
        ...(previewResult ? { mapping: buildRequestMapping() } : {}),
        ...(upsertKey ? { upsertKey } : {}),
      });
      if (result.errorRows > 0) {
        setDryRunResult(result);
        setStep("review");
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      const updated = result.updatedRows ?? 0;
      const created = Math.max(0, result.importedCount - updated);
      if (updated > 0) {
        toast.success(t("csv.importUpsertSuccess", { created, updated }));
      } else {
        toast.success(t("csv.importSuccess", { count: result.importedCount }));
      }
      handleOpenChange(false);
    } catch (err) {
      setErrorMessage(getErrorMessage(t, err));
    } finally {
      setIsImporting(false);
    }
  };

  const steps: Array<{ id: ImportWizardStep; label: string }> = [
    { id: "upload", label: t("csv.stepUpload") },
    { id: "map", label: t("csv.stepMap") },
    { id: "review", label: t("csv.stepReview") },
  ];
  const stepOrder: Record<ImportWizardStep, number> = { upload: 0, map: 1, review: 2 };
  const activeStepIdx = stepOrder[step];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-3xl" data-testid="csv-import-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden="true" />
            <span>{t("csv.importTitle", { model: model.label })}</span>
          </DialogTitle>
          <DialogDescription>{t("csv.importDescription")}</DialogDescription>
        </DialogHeader>

        <nav
          aria-label={t("csv.importTitle", { model: model.label })}
          className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
          data-testid="import-wizard-steps"
        >
          {steps.map((s, idx) => {
            const isActive = s.id === step;
            const isCompleted = idx < activeStepIdx;
            return (
              <div
                key={s.id}
                data-testid={`import-step-indicator-${s.id}`}
                aria-current={isActive ? "step" : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  isActive
                    ? "border-primary bg-primary text-primary-foreground"
                    : isCompleted
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-border bg-muted/40 text-muted-foreground"
                }`}
              >
                {isCompleted && <Check className="h-3 w-3" aria-hidden="true" />}
                <span>{s.label}</span>
              </div>
            );
          })}
        </nav>

        <div className="space-y-4 py-2">
          {/* File upload bar remains mounted so re-uploads work from any step (incl. V91 flow). */}
          <div className={step === "upload" ? "space-y-4" : "space-y-2"}>
            {step === "upload" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 p-3">
                <div className="text-xs text-muted-foreground">{t("csv.templateHint")}</div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadTemplate}
                  data-testid="csv-download-template-btn"
                  className="gap-1.5"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("csv.downloadTemplate")}</span>
                </Button>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor={fileInputId} className="block text-sm font-medium text-foreground">
                {t("csv.selectFileLabel")}
              </label>
              <input
                id={fileInputId}
                type="file"
                accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                data-testid="csv-file-input"
                disabled={isBusy}
                onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground file:me-3 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
              />
            </div>
          </div>

          {step === "map" && previewResult && (
            <div className="space-y-4" data-testid="import-step-map">
              <div className="text-xs text-muted-foreground">
                {t("csv.wizardSummary", {
                  total: previewResult.totalRows,
                  format: previewResult.format.toUpperCase(),
                })}
              </div>

              <div className="max-h-64 overflow-y-auto rounded-md border border-border">
                <table className="w-full text-start text-xs" data-testid="import-mapping-table">
                  <thead className="bg-muted/60 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-start font-medium">
                        {t("csv.mappingSourceCol")}
                      </th>
                      <th className="px-3 py-2 text-start font-medium">
                        {t("csv.mappingSampleCol")}
                      </th>
                      <th className="px-3 py-2 text-start font-medium">
                        {t("csv.mappingTargetCol")}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {previewResult.headers.map((header, colIdx) => {
                      const samples = previewResult.sampleRows
                        .map((row) => row[colIdx] ?? "")
                        .filter((v) => v.length > 0)
                        .slice(0, 3);
                      const mappedVal = mapping[header] ?? SKIP_VALUE;
                      return (
                        <tr key={`${header}-${colIdx}`}>
                          <td className="px-3 py-2 font-mono font-medium text-foreground">
                            {header}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {samples.length > 0 ? samples.join(", ") : t("csv.emptyField")}
                          </td>
                          <td className="px-3 py-2">
                            <select
                              aria-label={header}
                              data-testid={`import-map-select-${colIdx}`}
                              value={mappedVal}
                              onChange={(e) => handleMappingChange(header, e.target.value)}
                              className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                            >
                              <option value={SKIP_VALUE}>{t("csv.mappingSkip")}</option>
                              <option value="id">{t("csv.upsertIdOption")}</option>
                              {model.fields.map((field) => (
                                <option key={field.apiName} value={field.apiName}>
                                  {formatFieldOption(field)}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-3">
                <label
                  htmlFor={upsertSelectId}
                  className="block text-xs font-medium text-foreground"
                >
                  {t("csv.upsertKeyLabel")}
                </label>
                <select
                  id={upsertSelectId}
                  data-testid="import-upsert-key-select"
                  value={upsertKey}
                  onChange={(e) => {
                    setUpsertKey(e.target.value);
                    setDryRunResult(null);
                  }}
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="">{t("csv.upsertInsertOnly")}</option>
                  <option value="id">{t("csv.upsertIdOption")}</option>
                  {uniqueFields.map((field) => (
                    <option key={field.apiName} value={field.apiName}>
                      {formatFieldOption(field)}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">{t("csv.upsertKeyHint")}</p>
              </div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              data-testid="csv-import-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          {step === "review" && dryRunResult && summary && (
            <div className="space-y-3" data-testid="csv-dry-run-summary">
              <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.totalRows")}</div>
                  <div className="text-lg font-semibold text-foreground">{summary.totalRows}</div>
                </div>
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.createdRows")}</div>
                  <div className="pt-0.5">
                    <Badge variant="secondary" data-testid="import-created-count">
                      {summary.createdRows}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.updatedRows")}</div>
                  <div className="pt-0.5">
                    <Badge variant="outline" data-testid="import-updated-count">
                      {summary.updatedRows}
                    </Badge>
                  </div>
                </div>
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.errorRows")}</div>
                  <div className="pt-0.5">
                    <Badge
                      variant={summary.errorRows > 0 ? "destructive" : "outline"}
                      data-testid="import-error-count"
                    >
                      {summary.errorRows}
                    </Badge>
                  </div>
                </div>
              </div>

              {dryRunResult.errors.length > 0 && (
                <div
                  className="max-h-56 overflow-y-auto rounded-md border border-border"
                  data-testid="csv-errors-table"
                >
                  <table className="w-full text-start text-xs">
                    <thead className="bg-muted/60 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 text-start font-medium">{t("csv.errorColRow")}</th>
                        <th className="px-3 py-2 text-start font-medium">
                          {t("csv.errorColField")}
                        </th>
                        <th className="px-3 py-2 text-start font-medium">
                          {t("csv.errorColMessage")}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {dryRunResult.errors.map((err, idx) => (
                        <tr key={`${err.row}-${err.field ?? "row"}-${idx}`}>
                          <td className="px-3 py-1.5 font-mono text-foreground">{err.row}</td>
                          <td className="px-3 py-1.5 font-mono text-muted-foreground">
                            {err.field ?? t("csv.emptyField")}
                          </td>
                          <td className="px-3 py-1.5 text-destructive">{err.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isBusy}
          >
            {t("common.cancel")}
          </Button>
          {step !== "upload" && (
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              data-testid="import-back-btn"
              onClick={() => setStep(step === "review" && previewResult ? "map" : "upload")}
              className="gap-1.5"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
              <span>{t("csv.back")}</span>
            </Button>
          )}
          {step === "upload" && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handlePreviewFile()}
              disabled={!selectedFile || isBusy}
              data-testid="csv-preview-btn"
              className="gap-1.5"
            >
              <span>{isPreviewing ? t("csv.previewLoading") : t("csv.previewFile")}</span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleDryRun()}
            disabled={!selectedFile || isBusy}
            data-testid="csv-dry-run-btn"
          >
            {isValidating ? t("csv.validating") : t("csv.validateDryRun")}
          </Button>
          <Button
            type="button"
            onClick={() => void handleCommitImport()}
            disabled={!summary?.canCommit || isBusy}
            data-testid="csv-import-commit-btn"
            className="gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isImporting
                ? t("csv.importing")
                : t("csv.importRows", { count: summary?.validRows ?? 0 })}
            </span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
