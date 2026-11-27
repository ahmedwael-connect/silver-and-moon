import {
  ApiNameSchema,
  SEQUENCE_RESET_PERIODS,
  type SequenceDto,
  type SequenceResetPeriod,
  formatSequenceValue,
} from "@erp/shared";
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
import { formatOptionLabel } from "@/features/builder/automation/automation-helpers";
import { createSequence, updateSequence } from "@/lib/api/sequences";
import { ApiError } from "@/lib/errors";

export interface SequenceEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sequence: SequenceDto | null;
  apps: ReadonlyArray<{ id: string; apiName: string; label: string }>;
  defaultAppId?: string;
  onSaved: () => void;
}

export function SequenceEditorDialog({
  open,
  onOpenChange,
  sequence,
  apps,
  defaultAppId,
  onSaved,
}: SequenceEditorDialogProps): ReactElement {
  const { t } = useTranslation();
  const isEdit = sequence !== null;

  const [appId, setAppId] = useState("");
  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [padding, setPadding] = useState("4");
  const [step, setStep] = useState("1");
  const [startValue, setStartValue] = useState("1");
  const [resetPeriod, setResetPeriod] = useState<SequenceResetPeriod>("none");
  const [enabled, setEnabled] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (sequence) {
      setAppId(sequence.appId);
      setName(sequence.name);
      setLabel(sequence.label);
      setPrefix(sequence.prefix);
      setSuffix(sequence.suffix);
      setPadding(String(sequence.padding));
      setStep(String(sequence.step));
      setStartValue(String(sequence.startValue));
      setResetPeriod(sequence.resetPeriod);
      setEnabled(sequence.enabled);
    } else {
      setAppId(defaultAppId || apps[0]?.id || "");
      setName("");
      setLabel("");
      setPrefix("");
      setSuffix("");
      setPadding("4");
      setStep("1");
      setStartValue("1");
      setResetPeriod("none");
      setEnabled(true);
    }
  }, [open, sequence, apps, defaultAppId]);

  const parsedPadding = Math.min(12, Math.max(1, Number.parseInt(padding, 10) || 4));
  const parsedStart = Math.max(0, Number.parseInt(startValue, 10) || 0);
  const livePreview = formatSequenceValue({ prefix, suffix, padding: parsedPadding }, parsedStart);

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isEdit) {
      if (!appId) {
        setErrorMsg(t("builder.sequences.validation.appRequired"));
        return;
      }
      const nameCheck = ApiNameSchema.safeParse(name.trim());
      if (!nameCheck.success) {
        setErrorMsg(t("builder.sequences.validation.invalidName"));
        return;
      }
    }

    if (!label.trim()) {
      setErrorMsg(t("builder.sequences.validation.labelRequired"));
      return;
    }

    const padNum = Number.parseInt(padding, 10);
    const stepNum = Number.parseInt(step, 10);
    const startNum = Number.parseInt(startValue, 10);
    if (!Number.isInteger(padNum) || padNum < 1 || padNum > 12) {
      setErrorMsg(t("builder.sequences.validation.invalidPadding"));
      return;
    }
    if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > 1000) {
      setErrorMsg(t("builder.sequences.validation.invalidStep"));
      return;
    }
    if (!Number.isInteger(startNum) || startNum < 0) {
      setErrorMsg(t("builder.sequences.validation.invalidStart"));
      return;
    }

    setSaving(true);
    try {
      if (isEdit && sequence) {
        await updateSequence(sequence.id, {
          baseRevision: sequence.revision,
          label: label.trim(),
          prefix,
          suffix,
          padding: padNum,
          step: stepNum,
          startValue: startNum,
          resetPeriod,
          enabled,
        });
        toast.success(t("builder.sequences.updatedToast"));
      } else {
        await createSequence({
          appId,
          name: name.trim(),
          label: label.trim(),
          prefix,
          suffix,
          padding: padNum,
          step: stepNum,
          startValue: startNum,
          resetPeriod,
          enabled,
        });
        toast.success(t("builder.sequences.createdToast"));
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : t("common.unexpectedError"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? t("builder.sequences.editTitle") : t("builder.sequences.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.sequences.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMsg}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="seq-app">{t("builder.sequences.fields.app")}</Label>
              <select
                id="seq-app"
                value={appId}
                disabled={isEdit}
                onChange={(e) => setAppId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {formatOptionLabel(a.label, a.apiName)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="seq-name">{t("builder.sequences.fields.name")}</Label>
              <Input
                id="seq-name"
                dir="ltr"
                className="font-mono"
                value={name}
                disabled={isEdit}
                onChange={(e) => setName(e.target.value)}
                placeholder="invoice_seq"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="seq-label">{t("builder.sequences.fields.label")}</Label>
            <Input
              id="seq-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t("builder.sequences.labelPlaceholder")}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="seq-prefix">{t("builder.sequences.fields.prefix")}</Label>
              <Input
                id="seq-prefix"
                dir="ltr"
                className="font-mono"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value)}
                placeholder="INV-{YYYY}-"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seq-suffix">{t("builder.sequences.fields.suffix")}</Label>
              <Input
                id="seq-suffix"
                dir="ltr"
                className="font-mono"
                value={suffix}
                onChange={(e) => setSuffix(e.target.value)}
                placeholder=""
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="seq-padding">{t("builder.sequences.fields.padding")}</Label>
              <Input
                id="seq-padding"
                type="number"
                min={1}
                max={12}
                value={padding}
                onChange={(e) => setPadding(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seq-step">{t("builder.sequences.fields.step")}</Label>
              <Input
                id="seq-step"
                type="number"
                min={1}
                max={1000}
                value={step}
                onChange={(e) => setStep(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seq-start">{t("builder.sequences.fields.startValue")}</Label>
              <Input
                id="seq-start"
                type="number"
                min={0}
                value={startValue}
                onChange={(e) => setStartValue(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="seq-reset">{t("builder.sequences.fields.resetPeriod")}</Label>
              <select
                id="seq-reset"
                value={resetPeriod}
                onChange={(e) => setResetPeriod(e.target.value as SequenceResetPeriod)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {SEQUENCE_RESET_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {t(`builder.sequences.resetPeriods.${p}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                <span>{t("builder.sequences.fields.enabled")}</span>
              </label>
            </div>
          </div>

          <div className="rounded-md border bg-muted/40 px-3 py-2">
            <div className="text-xs font-medium text-muted-foreground">
              {t("builder.sequences.previewLabel")}
            </div>
            <div
              dir="ltr"
              data-testid="sequence-live-preview"
              className="mt-1 font-mono text-sm font-semibold"
            >
              {livePreview}
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {t("builder.sequences.tokensHint")}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saving} data-testid="save-sequence-btn">
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
