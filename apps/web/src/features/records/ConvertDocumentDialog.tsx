import {
  Decimal,
  type DocConversionPreviewResponse,
  type ExecuteDocConversionLineInput,
  type ExecuteDocConversionResponse,
} from "@erp/shared";
import { useMutation } from "@tanstack/react-query";
import { ArrowRightLeft, CheckCircle2 } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { executeDocConversion, previewDocConversion } from "@/lib/api/doc-conversions";

export interface ConvertDocumentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  ruleName: string;
  ruleLabel: string;
  onConverted: (result: ExecuteDocConversionResponse) => void;
}

export function ConvertDocumentDialog({
  open,
  onOpenChange,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  ruleName,
  ruleLabel,
  onConverted,
}: ConvertDocumentDialogProps): ReactElement {
  const { t } = useTranslation();

  const [preview, setPreview] = useState<DocConversionPreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [lineQtys, setLineQtys] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !ruleName) {
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    setSubmitError(null);
    setPreview(null);
    setLineQtys({});

    void previewDocConversion({
      companyId,
      app: appApiName,
      model: modelApiName,
      recordId,
      ruleName,
    })
      .then((res) => {
        if (cancelled) {
          return;
        }
        setPreview(res);
        const initial: Record<string, string> = {};
        for (const line of res.lines) {
          initial[line.sourceLineId] = line.isFullyConverted ? "0" : line.remainingQty;
        }
        setLineQtys(initial);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        setPreviewError(
          err instanceof Error ? err.message : t("records.docConversions.errors.previewFailed"),
        );
      })
      .finally(() => {
        if (!cancelled) {
          setPreviewLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, companyId, appApiName, modelApiName, recordId, ruleName, t]);

  const hasLines = Boolean(preview && preview.lines.length > 0);
  const isFullyConverted = useMemo(
    () =>
      Boolean(
        preview && preview.lines.length > 0 && preview.lines.every((l) => l.isFullyConverted),
      ),
    [preview],
  );

  const executeMutation = useMutation({
    mutationFn: (lines?: ExecuteDocConversionLineInput[]) =>
      executeDocConversion({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        ruleName,
        body: lines ? { lines } : {},
      }),
    onSuccess: (result) => {
      toast.success(
        t("records.docConversions.convertedToast", {
          target: result.targetModelApiName,
        }),
      );
      onOpenChange(false);
      onConverted(result);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof Error ? err.message : t("records.docConversions.errors.executeFailed"),
      );
    },
  });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    if (!preview) {
      return;
    }
    setSubmitError(null);

    if (!preview.lines.length) {
      executeMutation.mutate(undefined);
      return;
    }

    const linesToSend: ExecuteDocConversionLineInput[] = [];
    for (const line of preview.lines) {
      if (line.isFullyConverted) {
        continue;
      }
      const raw = (lineQtys[line.sourceLineId] ?? line.remainingQty).trim();
      if (raw === "" || raw === "0") {
        continue;
      }
      try {
        const parsed = new Decimal(raw);
        if (parsed.lte(0)) {
          continue;
        }
        if (parsed.gt(new Decimal(line.remainingQty))) {
          setSubmitError(
            t("records.docConversions.errors.qtyExceedsRemaining", {
              remaining: line.remainingQty,
            }),
          );
          return;
        }
        linesToSend.push({
          sourceLineId: line.sourceLineId,
          qty: parsed.toString(),
        });
      } catch {
        setSubmitError(t("records.docConversions.errors.invalidQty"));
        return;
      }
    }

    if (linesToSend.length === 0) {
      setSubmitError(t("records.docConversions.errors.noLinesSelected"));
      return;
    }

    executeMutation.mutate(linesToSend);
  }

  const displayedError = submitError ?? previewError;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!executeMutation.isPending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-2xl" data-testid="convert-document-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{ruleLabel}</span>
          </DialogTitle>
          <DialogDescription>
            {preview
              ? t("records.docConversions.dialogDescTarget", {
                  target: preview.rule.targetModelApiName,
                })
              : t("records.docConversions.dialogDesc")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {previewLoading && (
            <p className="text-sm text-muted-foreground" data-testid="convert-preview-loading">
              {t("records.docConversions.loadingPreview")}
            </p>
          )}

          {displayedError && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {displayedError}
            </div>
          )}

          {!previewLoading && preview && isFullyConverted && (
            <div
              role="status"
              data-testid="convert-fully-converted-banner"
              className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2.5 text-sm"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{t("records.docConversions.fullyConverted")}</span>
            </div>
          )}

          {!previewLoading && preview && hasLines && (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-sm" data-testid="convert-preview-lines-table">
                <thead className="border-b border-border bg-muted/40">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("records.docConversions.columns.line")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("records.docConversions.columns.originalQty")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("records.docConversions.columns.alreadyConverted")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("records.docConversions.columns.remainingQty")}
                    </th>
                    <th className="px-3 py-2 text-start font-medium">
                      {t("records.docConversions.columns.convertQty")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {preview.lines.map((line) => {
                    const value = lineQtys[line.sourceLineId] ?? line.remainingQty;
                    const readOnlyQty = !preview.rule.allowPartial || line.isFullyConverted;
                    return (
                      <tr
                        key={line.sourceLineId}
                        data-testid={`convert-line-row-${line.sourceLineId}`}
                        className="border-b border-border last:border-b-0"
                      >
                        <td className="px-3 py-2 font-mono text-xs">{line.sourceLineId}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">{line.originalQty}</td>
                        <td className="px-3 py-2 font-mono tabular-nums">
                          {line.alreadyConvertedQty}
                        </td>
                        <td className="px-3 py-2 font-mono tabular-nums">{line.remainingQty}</td>
                        <td className="px-3 py-2">
                          <Input
                            type="text"
                            inputMode="decimal"
                            value={value}
                            disabled={readOnlyQty || executeMutation.isPending}
                            data-testid={`convert-line-qty-${line.sourceLineId}`}
                            aria-label={t("records.docConversions.columns.convertQty")}
                            className="h-8 w-28 font-mono tabular-nums"
                            onChange={(e) =>
                              setLineQtys((prev) => ({
                                ...prev,
                                [line.sourceLineId]: e.target.value,
                              }))
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!previewLoading && preview && !hasLines && (
            <p className="text-sm text-muted-foreground">
              {t("records.docConversions.headerOnlyHint", {
                target: preview.rule.targetModelApiName,
              })}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={executeMutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={previewLoading || !preview || isFullyConverted || executeMutation.isPending}
              data-testid="convert-confirm-btn"
            >
              {executeMutation.isPending
                ? t("records.docConversions.converting")
                : t("records.docConversions.confirmConvert")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
