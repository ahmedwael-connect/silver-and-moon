import { useMutation } from "@tanstack/react-query";
import { RotateCcw } from "lucide-react";
import { type FormEvent, type ReactElement, useEffect, useState } from "react";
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
import { Label } from "@/components/ui/label";
import { reverseLedgerRecord } from "@/lib/api/ledger";

export interface ReverseEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  onReversed: (reversalRecordId: string) => void;
}

function todayUtcDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ReverseEntryDialog({
  open,
  onOpenChange,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  onReversed,
}: ReverseEntryDialogProps): ReactElement {
  const { t } = useTranslation();
  const [reversalDate, setReversalDate] = useState<string>(todayUtcDateString);
  const [reason, setReason] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReversalDate(todayUtcDateString());
      setReason("");
      setErrorMessage(null);
    }
  }, [open]);

  const reverseMutation = useMutation({
    mutationFn: () => {
      const trimmedReason = reason.trim();
      return reverseLedgerRecord({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        body: {
          ...(reversalDate ? { reversalDate } : {}),
          ...(trimmedReason ? { reason: trimmedReason } : {}),
        },
      });
    },
    onSuccess: (result) => {
      toast.success(t("records.ledger.reverseSuccessToast"));
      onOpenChange(false);
      onReversed(result.reversal.reversalRecordId);
    },
    onError: (err) => {
      setErrorMessage(err instanceof Error ? err.message : t("records.ledger.reverseError"));
    },
  });

  function handleSubmit(event: FormEvent): void {
    event.preventDefault();
    setErrorMessage(null);
    reverseMutation.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!reverseMutation.isPending) {
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="reverse-entry-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("records.ledger.reverseDialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("records.ledger.reverseDialogDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="reverse-entry-date">{t("records.ledger.reversalDateLabel")}</Label>
            <Input
              id="reverse-entry-date"
              type="date"
              value={reversalDate}
              disabled={reverseMutation.isPending}
              data-testid="reverse-entry-date-input"
              onChange={(e) => setReversalDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reverse-entry-reason">{t("records.ledger.reasonLabel")}</Label>
            <textarea
              id="reverse-entry-reason"
              rows={3}
              maxLength={500}
              value={reason}
              disabled={reverseMutation.isPending}
              data-testid="reverse-entry-reason-input"
              placeholder={t("records.ledger.reasonPlaceholder")}
              onChange={(e) => setReason(e.target.value)}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reverseMutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={reverseMutation.isPending}
              data-testid="reverse-entry-submit-btn"
            >
              {reverseMutation.isPending
                ? t("records.ledger.reversing")
                : t("records.ledger.confirmReverse")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
