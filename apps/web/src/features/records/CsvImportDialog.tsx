import { type CatalogModel, type CsvImportResult } from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { type ReactElement, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { importRecordsCsv, triggerBlobDownload } from "@/lib/api/csv";
import { getErrorMessage } from "@/lib/errors";
import { buildTemplateCsv, summarizeImportResult } from "./csv-helpers";

export interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  model: CatalogModel;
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

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dryRunResult, setDryRunResult] = useState<CsvImportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const isBusy = isValidating || isImporting;
  const summary = dryRunResult ? summarizeImportResult(dryRunResult) : null;

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen && isBusy) {
      return;
    }
    if (!nextOpen) {
      setSelectedFile(null);
      setDryRunResult(null);
      setErrorMessage(null);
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
    setDryRunResult(null);
    setErrorMessage(null);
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
      });
      setDryRunResult(result);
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
      });
      if (result.errorRows > 0) {
        setDryRunResult(result);
        return;
      }
      await queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      toast.success(t("csv.importSuccess", { count: result.importedCount }));
      handleOpenChange(false);
    } catch (err) {
      setErrorMessage(getErrorMessage(t, err));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="csv-import-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden="true" />
            <span>{t("csv.importTitle", { model: model.label })}</span>
          </DialogTitle>
          <DialogDescription>{t("csv.importDescription")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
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

          <div className="space-y-1.5">
            <label htmlFor={fileInputId} className="block text-sm font-medium text-foreground">
              {t("csv.selectFileLabel")}
            </label>
            <input
              id={fileInputId}
              type="file"
              accept=".csv,text/csv"
              data-testid="csv-file-input"
              disabled={isBusy}
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
              className="block w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground file:me-3 file:rounded file:border-0 file:bg-primary/10 file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-primary"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              data-testid="csv-import-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          {dryRunResult && summary && (
            <div className="space-y-3" data-testid="csv-dry-run-summary">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.totalRows")}</div>
                  <div className="text-lg font-semibold text-foreground">{summary.totalRows}</div>
                </div>
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.validRows")}</div>
                  <div className="text-lg font-semibold text-emerald-600">{summary.validRows}</div>
                </div>
                <div className="rounded-md border border-border bg-background p-2">
                  <div className="text-xs text-muted-foreground">{t("csv.errorRows")}</div>
                  <div className="text-lg font-semibold text-destructive">{summary.errorRows}</div>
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
