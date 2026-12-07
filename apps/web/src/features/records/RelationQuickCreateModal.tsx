import { type CatalogField, type CatalogModel, type DataRecord } from "@erp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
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
import { createRecord } from "@/lib/api/data";
import { ApiError } from "@/lib/errors";

export function canQuickCreateTarget(targetModel: CatalogModel | undefined): boolean {
  return Boolean(targetModel?.permissions.create);
}

export function buildQuickCreateDefaults(
  targetModel: CatalogModel,
  prefillText: string,
): Record<string, string> {
  const defaults: Record<string, string> = {};
  for (const f of targetModel.fields) {
    if (f.defaultValue !== undefined && f.defaultValue !== null) {
      defaults[f.apiName] = String(f.defaultValue);
    } else {
      defaults[f.apiName] = "";
    }
  }
  const trimmed = prefillText.trim();
  if (trimmed.length > 0) {
    const displayApi =
      targetModel.displayField ?? targetModel.fields.find((f) => f.type === "text")?.apiName;
    if (displayApi) {
      defaults[displayApi] = trimmed;
    }
  }
  return defaults;
}

export interface RelationQuickCreateModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyCode: string;
  companyId: string | null;
  targetApp: string;
  targetModel: CatalogModel;
  prefillText: string;
  onCreated: (record: DataRecord) => void;
}

export function RelationQuickCreateModal({
  open,
  onOpenChange,
  companyCode,
  companyId,
  targetApp,
  targetModel,
  prefillText,
  onCreated,
}: RelationQuickCreateModalProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const quickFields = useMemo<CatalogField[]>(() => {
    const displayApi =
      targetModel.displayField ?? targetModel.fields.find((f) => f.type === "text")?.apiName;
    return targetModel.fields.filter(
      (f) =>
        f.type !== "one_to_many" &&
        f.type !== "many_to_many" &&
        (f.required || f.apiName === displayApi),
    );
  }, [targetModel]);

  const [values, setValues] = useState<Record<string, string>>(() =>
    buildQuickCreateDefaults(targetModel, prefillText),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValues(buildQuickCreateDefaults(targetModel, prefillText));
      setErrorMsg(null);
    }
  }, [open, targetModel, prefillText]);

  const mutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      createRecord({
        companyId,
        app: targetApp,
        model: targetModel.apiName,
        payload,
      }),
    onSuccess: (res) => {
      toast.success(t("form.createdToast"));
      void queryClient.invalidateQueries({
        queryKey: ["data", companyCode, targetApp, targetModel.apiName],
      });
      onCreated(res.data);
      onOpenChange(false);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(t("form.errors.generic"));
      }
    },
  });

  function handleSubmit(): void {
    setErrorMsg(null);
    const payload: Record<string, unknown> = {};
    for (const f of quickFields) {
      const raw = values[f.apiName] ?? "";
      if (raw.trim().length === 0) {
        if (f.required) {
          setErrorMsg(t("form.errors.required"));
          return;
        }
        continue;
      }
      if (f.type === "number") {
        payload[f.apiName] = Number.parseInt(raw, 10);
      } else if (f.type === "boolean") {
        payload[f.apiName] = raw === "true";
      } else {
        payload[f.apiName] = raw;
      }
    }
    mutation.mutate(payload);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid={`quick-create-modal-${targetModel.apiName}`}>
        <DialogHeader>
          <DialogTitle>{t("form.quickCreateTitle", { model: targetModel.label })}</DialogTitle>
          <DialogDescription>
            {t("form.quickCreateDescription", { model: targetModel.label })}
          </DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-3 py-2">
          {quickFields.map((f) => {
            const inputId = `qc-${targetModel.apiName}-${f.apiName}`;
            const val = values[f.apiName] ?? "";
            return (
              <div key={f.apiName} className="space-y-1">
                <Label htmlFor={inputId}>{f.label}</Label>
                <Input
                  id={inputId}
                  data-testid={`quick-create-input-${f.apiName}`}
                  value={val}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [f.apiName]: e.target.value,
                    }))
                  }
                />
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            data-testid={`quick-create-submit-${targetModel.apiName}`}
            disabled={mutation.isPending}
            onClick={handleSubmit}
          >
            {mutation.isPending ? t("form.saving") : t("form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
