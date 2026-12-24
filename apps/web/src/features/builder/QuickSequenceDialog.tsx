import {
  API_NAME_PATTERN,
  formatSequenceValue,
  SEQUENCE_RESET_PERIODS,
  type SequenceDto,
  type SequenceResetPeriod,
} from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type ReactElement, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { slugifyApiName } from "@/features/builder/slugify";
import { createSequence } from "@/lib/api/sequences";
import { getErrorMessage } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";

export interface QuickSequenceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appId: string;
  onCreated: (sequence: SequenceDto) => void;
  suggestedLabel?: string;
}

export function QuickSequenceDialog({
  open,
  onOpenChange,
  appId,
  onCreated,
  suggestedLabel = "",
}: QuickSequenceDialogProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [label, setLabel] = useState("");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [prefix, setPrefix] = useState("SO-{YYYY}-");
  const [padding, setPadding] = useState(4);
  const [startValue, setStartValue] = useState(1);
  const [resetPeriod, setResetPeriod] = useState<SequenceResetPeriod>("yearly");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      const initialLabel = suggestedLabel.trim();
      setLabel(initialLabel);
      setName(initialLabel ? slugifyApiName(initialLabel, "field") : "");
      setNameTouched(false);
      setPrefix("SO-{YYYY}-");
      setPadding(4);
      setStartValue(1);
      setResetPeriod("yearly");
      setErrorMsg(null);
    }
  }, [open, suggestedLabel]);

  const preview = useMemo(() => {
    const safePadding = Number.isInteger(padding) && padding >= 1 ? Math.min(padding, 12) : 4;
    const safeStart = Number.isInteger(startValue) && startValue >= 0 ? startValue : 1;
    return formatSequenceValue({ prefix, suffix: "", padding: safePadding }, safeStart);
  }, [prefix, padding, startValue]);

  const mutation = useMutation({
    mutationFn: () =>
      createSequence({
        appId,
        name: name.trim(),
        label: label.trim() || name.trim(),
        prefix,
        suffix: "",
        padding: Math.max(1, Math.min(12, Math.trunc(padding) || 4)),
        step: 1,
        startValue: Math.max(0, Math.trunc(startValue) || 1),
        resetPeriod,
        enabled: true,
      }),
    onSuccess: (seq) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.meta.sequences({ appId }) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.meta.sequences({ appId, enabled: true, limit: 100 }),
      });
      onCreated(seq);
      onOpenChange(false);
    },
    onError: (err) => {
      setErrorMsg(getErrorMessage(t, err));
    },
  });

  const handleSubmit = (e: FormEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setErrorMsg(null);

    const trimmedName = name.trim();
    if (!API_NAME_PATTERN.test(trimmedName)) {
      setErrorMsg(t("builder.quickSequence.invalidName"));
      return;
    }
    if (padding < 1 || padding > 12) {
      setErrorMsg(t("builder.quickSequence.invalidPadding"));
      return;
    }
    if (startValue < 0) {
      setErrorMsg(t("builder.quickSequence.invalidStartValue"));
      return;
    }
    mutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="quick-sequence-dialog" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("builder.quickSequence.title")}</DialogTitle>
          <DialogDescription>{t("builder.quickSequence.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3">
          {errorMsg && (
            <div
              role="alert"
              data-testid="quick-sequence-error"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              {errorMsg}
            </div>
          )}

          <div className="space-y-1">
            <Label htmlFor="quick-seq-label">{t("builder.quickSequence.label")}</Label>
            <Input
              id="quick-seq-label"
              data-testid="quick-seq-label"
              value={label}
              onChange={(e) => {
                const next = e.target.value;
                setLabel(next);
                if (!nameTouched) {
                  setName(slugifyApiName(next, "field"));
                }
              }}
              placeholder={t("builder.quickSequence.labelPlaceholder")}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="quick-seq-name">{t("builder.quickSequence.name")}</Label>
            <Input
              id="quick-seq-name"
              data-testid="quick-seq-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setNameTouched(true);
              }}
              placeholder="sales_order_seq"
              className="font-mono"
              dir="ltr"
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="quick-seq-prefix">{t("builder.quickSequence.prefix")}</Label>
            <Input
              id="quick-seq-prefix"
              data-testid="quick-seq-prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="SO-{YYYY}-"
              className="font-mono"
              dir="ltr"
            />
            <p className="text-[11px] text-muted-foreground">
              {t("builder.quickSequence.prefixHint")}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="quick-seq-padding">{t("builder.quickSequence.padding")}</Label>
              <Input
                id="quick-seq-padding"
                data-testid="quick-seq-padding"
                type="number"
                min={1}
                max={12}
                value={String(padding)}
                onChange={(e) => setPadding(Number(e.target.value))}
                dir="ltr"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="quick-seq-next-value">{t("builder.quickSequence.nextValue")}</Label>
              <Input
                id="quick-seq-next-value"
                data-testid="quick-seq-next-value"
                type="number"
                min={0}
                value={String(startValue)}
                onChange={(e) => setStartValue(Number(e.target.value))}
                dir="ltr"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="quick-seq-reset">{t("builder.quickSequence.resetPolicy")}</Label>
              <select
                id="quick-seq-reset"
                data-testid="quick-seq-reset"
                value={resetPeriod}
                onChange={(e) => setResetPeriod(e.target.value as SequenceResetPeriod)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {SEQUENCE_RESET_PERIODS.map((rp) => (
                  <option key={rp} value={rp}>
                    {t(`builder.quickSequence.resetPeriods.${rp}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
            <p className="text-[11px] font-medium text-muted-foreground">
              {t("builder.quickSequence.previewLabel")}
            </p>
            <p
              data-testid="quick-seq-preview"
              dir="ltr"
              className="mt-0.5 font-mono text-base font-semibold text-foreground"
            >
              {preview}
            </p>
          </div>

          <DialogFooter className="gap-2 pt-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={mutation.isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" data-testid="quick-seq-submit" disabled={mutation.isPending}>
              {mutation.isPending ? t("common.saving") : t("builder.quickSequence.createAndSelect")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
