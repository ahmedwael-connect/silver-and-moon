import type { CatalogModel, CatalogWizard, DataRecord } from "@erp/shared";
import { Asterisk } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo, useState } from "react";
import { Controller, type Resolver, useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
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
import { Label } from "@/components/ui/label";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import {
  buildFormSchema,
  type FormValues,
  formValuesToCreatePayload,
  recordToFormValues,
} from "@/features/records/form-schema";
import { submitWizard } from "@/lib/api/actions";
import { ApiError } from "@/lib/errors";
import { executeUiEffects } from "./effect-runner";

export function wizardToSyntheticModel(wizard: CatalogWizard): CatalogModel {
  return {
    apiName: wizard.name,
    label: wizard.title,
    scope: "shared",
    revision: 1,
    permissions: {
      read: true,
      create: true,
      update: true,
      delete: true,
    },
    fields: wizard.fields.map((f, index) => ({
      apiName: f.apiName,
      label: f.label,
      type: f.type,
      required: f.required,
      unique: false,
      position: index,
      config: f.config,
    })),
  };
}

export function wizardInitialValuesToFormValues(
  model: CatalogModel,
  initialValues?: Record<string, unknown>,
): FormValues {
  return recordToFormValues(model, (initialValues ?? null) as DataRecord | null);
}

function showToast(message: string, variant?: "info" | "success" | "warning" | "error"): void {
  switch (variant) {
    case "success":
      toast.success(message);
      break;
    case "warning":
      toast.warning(message);
      break;
    case "error":
      toast.error(message);
      break;
    case "info":
      toast.info(message);
      break;
    default:
      toast(message);
      break;
  }
}

export interface WizardModalProps {
  open: boolean;
  wizard: CatalogWizard | null;
  initialValues?: Record<string, unknown>;
  companyCode: string;
  companyId: string | null;
  appApiName: string;
  modelApiName?: string | null;
  recordId?: string | null;
  catalogApps?: ReadonlyArray<{ apiName: string; models: CatalogModel[] }>;
  onClose: () => void;
  onRefresh?: () => void | Promise<void>;
  onHighlightField?: (field: string, message?: string) => void;
  onOpenWizard?: (wizard: string, initialValues?: Record<string, unknown>) => void;
}

export function WizardModal({
  open,
  wizard,
  initialValues,
  companyCode,
  companyId,
  appApiName,
  modelApiName = null,
  recordId = null,
  catalogApps = [],
  onClose,
  onRefresh,
  onHighlightField,
  onOpenWizard,
}: WizardModalProps): ReactElement | null {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    values: FormValues;
  } | null>(null);

  const syntheticModel = useMemo(() => (wizard ? wizardToSyntheticModel(wizard) : null), [wizard]);

  const defaultValues = useMemo(
    () => (syntheticModel ? wizardInitialValuesToFormValues(syntheticModel, initialValues) : {}),
    [syntheticModel, initialValues],
  );

  const formSchema = useMemo(
    () =>
      syntheticModel ? buildFormSchema(syntheticModel, { initialValues: defaultValues, t }) : null,
    [syntheticModel, defaultValues, t],
  );

  const formResolver = useCallback<Resolver<FormValues>>(
    async (values) => {
      if (!formSchema) {
        return { values, errors: {} };
      }
      const parsed = formSchema.safeParse(values);
      if (parsed.success) {
        return { values: parsed.data, errors: {} };
      }
      const fieldErrors: Record<string, { type: string; message: string }> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = { type: "validation", message: issue.message };
        }
      }
      return { values: {}, errors: fieldErrors };
    },
    [formSchema],
  );

  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: formResolver,
    defaultValues,
    mode: "onBlur",
  });

  useEffect(() => {
    if (open && wizard) {
      reset(defaultValues);
      setPendingConfirm(null);
    }
  }, [open, wizard, defaultValues, reset]);

  const resolveTargetModel = useCallback(
    (appName: string, modelName: string): CatalogModel | undefined => {
      return catalogApps
        .find((a) => a.apiName === appName)
        ?.models.find((m) => m.apiName === modelName);
    },
    [catalogApps],
  );

  if (!wizard || !syntheticModel) {
    return null;
  }

  async function submitValues(values: FormValues, confirmed: boolean): Promise<void> {
    if (!wizard || !syntheticModel) return;
    setSubmitting(true);
    try {
      const payload = formValuesToCreatePayload(syntheticModel, values);
      const response = await submitWizard({
        companyId,
        app: appApiName,
        wizardName: wizard.name,
        input: {
          values: payload,
          model: modelApiName,
          recordId,
          confirmed,
        },
      });

      let hasConfirm = false;
      let hasOpenWizard = false;
      await executeUiEffects(response.uiEffects, {
        navigate: (path) => {
          navigate(path);
        },
        toast: showToast,
        ...(onRefresh ? { onRefresh } : {}),
        ...(onHighlightField ? { onHighlightField } : {}),
        onConfirm: (title, message) => {
          hasConfirm = true;
          setPendingConfirm({ title, message, values });
        },
        onOpenWizard: (nextWizard, nextInitial) => {
          hasOpenWizard = true;
          if (onOpenWizard) {
            onOpenWizard(nextWizard, nextInitial);
          }
        },
      });

      if (!hasConfirm && !hasOpenWizard) {
        onClose();
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_FAILED" && err.details) {
        for (const detail of err.details) {
          if (detail.field) {
            setError(detail.field, { type: "server", message: detail.message });
          }
        }
      } else {
        const message =
          err instanceof ApiError
            ? t(`errors.${err.code}`, { defaultValue: err.message })
            : t("errors.UNKNOWN");
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !submitting) {
            onClose();
          }
        }}
      >
        <DialogContent data-testid="wizard-modal" className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{wizard.title}</DialogTitle>
            {wizard.description && <DialogDescription>{wizard.description}</DialogDescription>}
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmit((values) => submitValues(values, false))(e);
            }}
            className="space-y-4"
          >
            {syntheticModel.fields.map((field) => {
              const inputId = `wizard-field-${field.apiName}`;
              const errorId = `wizard-error-${field.apiName}`;
              const fieldErr = errors[field.apiName];
              const errMessage =
                typeof fieldErr?.message === "string" ? fieldErr.message : undefined;
              const Widget = FIELD_WIDGETS[field.type];

              return (
                <div key={field.apiName} className="space-y-1.5">
                  <Label htmlFor={inputId} className="flex items-center gap-1">
                    <span>{field.label}</span>
                    {field.required && (
                      <>
                        <Asterisk className="h-3 w-3 text-destructive" aria-hidden="true" />
                        <span className="sr-only">{t("form.requiredMarker")}</span>
                      </>
                    )}
                  </Label>
                  <Controller
                    name={field.apiName}
                    control={control}
                    render={({ field: rhfField }) => (
                      <Widget
                        id={inputId}
                        field={field}
                        value={rhfField.value ?? ""}
                        onChange={(nextVal) => rhfField.onChange(nextVal)}
                        onBlur={rhfField.onBlur}
                        disabled={submitting}
                        hasError={errMessage !== undefined}
                        ariaDescribedBy={errMessage !== undefined ? errorId : undefined}
                        companyCode={companyCode}
                        companyId={companyId}
                        resolveTargetModel={resolveTargetModel}
                        initialRecord={null}
                        t={t}
                      />
                    )}
                  />
                  {errMessage && (
                    <p
                      id={errorId}
                      data-testid={`wizard-field-error-${field.apiName}`}
                      className="text-xs text-destructive"
                    >
                      {errMessage}
                    </p>
                  )}
                </div>
              );
            })}

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                data-testid="wizard-cancel-btn"
                disabled={submitting}
                onClick={onClose}
              >
                {t("wizards.cancel")}
              </Button>
              <Button type="submit" data-testid="wizard-submit-btn" disabled={submitting}>
                {submitting ? t("wizards.submitting") : (wizard.submitLabel ?? t("wizards.submit"))}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pendingConfirm !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setPendingConfirm(null);
          }
        }}
      >
        <DialogContent data-testid="wizard-confirm-dialog">
          <DialogHeader>
            <DialogTitle>{pendingConfirm?.title ?? t("wizards.confirmDefaultTitle")}</DialogTitle>
            <DialogDescription>{pendingConfirm?.message ?? ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              data-testid="wizard-confirm-cancel-btn"
              onClick={() => setPendingConfirm(null)}
            >
              {t("wizards.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="wizard-confirm-submit-btn"
              disabled={submitting}
              onClick={() => {
                if (!pendingConfirm) return;
                const vals = pendingConfirm.values;
                setPendingConfirm(null);
                void submitValues(vals, true);
              }}
            >
              {t("wizards.confirmButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
