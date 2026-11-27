import type { CatalogWizard, WizardField } from "@erp/shared";
import { Asterisk } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useMemo } from "react";
import { Controller, type Resolver, useForm } from "react-hook-form";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  wizardInitialValuesToFormValues,
  wizardToSyntheticModel,
} from "@/features/actions/WizardModal";
import { FIELD_WIDGETS } from "@/features/records/field-widgets";
import { buildFormSchema, type FormValues } from "@/features/records/form-schema";

export interface WizardPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string | null;
  submitLabel: string | null;
  fields: ReadonlyArray<WizardField>;
}

export function WizardPreviewModal({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  fields,
}: WizardPreviewModalProps): ReactElement {
  const { t } = useTranslation();

  const syntheticWizard = useMemo<CatalogWizard>(
    () => ({
      name: "preview_wizard",
      title: title.trim() || t("builder.wizards.previewUntitled"),
      description,
      submitLabel,
      fields: [...fields],
    }),
    [title, description, submitLabel, fields, t],
  );

  const syntheticModel = useMemo(() => wizardToSyntheticModel(syntheticWizard), [syntheticWizard]);

  const defaultValues = useMemo(
    () => wizardInitialValuesToFormValues(syntheticModel),
    [syntheticModel],
  );

  const formSchema = useMemo(
    () => buildFormSchema(syntheticModel, { initialValues: defaultValues, t }),
    [syntheticModel, defaultValues, t],
  );

  const formResolver = useCallback<Resolver<FormValues>>(
    async (values) => {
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

  const form = useForm<FormValues>({
    resolver: formResolver,
    defaultValues,
  });

  useEffect(() => {
    if (open) {
      form.reset(defaultValues);
    }
  }, [open, defaultValues, form]);

  const handlePreviewSubmit = form.handleSubmit(() => {
    toast.info(t("builder.wizards.previewSubmitToast"));
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="wizard-preview-modal">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{syntheticWizard.title}</DialogTitle>
            <Badge variant="secondary">{t("builder.wizards.previewBadge")}</Badge>
          </div>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        <form onSubmit={(e) => void handlePreviewSubmit(e)} className="space-y-4">
          {syntheticModel.fields.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("builder.wizards.previewEmpty")}</p>
          ) : (
            syntheticModel.fields.map((field) => {
              const Widget = FIELD_WIDGETS[field.type];
              const fieldError = form.formState.errors[field.apiName]?.message;
              const errorId = `${field.apiName}-preview-error`;
              const inputId = `preview-field-${field.apiName}`;

              return (
                <div key={field.apiName} className="space-y-1.5">
                  <Label htmlFor={inputId} className="flex items-center gap-1">
                    <span>{field.label}</span>
                    {field.required && (
                      <Asterisk className="h-3 w-3 text-destructive" aria-hidden="true" />
                    )}
                  </Label>

                  {field.type === "many_to_one" ? (
                    <Input
                      id={inputId}
                      disabled
                      value=""
                      placeholder={t("builder.wizards.previewRelationPlaceholder")}
                      data-testid={`preview-field-${field.apiName}`}
                    />
                  ) : (
                    <Controller
                      control={form.control}
                      name={field.apiName}
                      render={({ field: rhfField }) => (
                        <Widget
                          id={inputId}
                          field={field}
                          value={typeof rhfField.value === "string" ? rhfField.value : ""}
                          onChange={rhfField.onChange}
                          onBlur={rhfField.onBlur}
                          disabled={false}
                          hasError={Boolean(fieldError)}
                          ariaDescribedBy={fieldError ? errorId : undefined}
                          companyCode="preview"
                          companyId={null}
                          t={t}
                        />
                      )}
                    />
                  )}

                  {fieldError && (
                    <p id={errorId} className="text-xs text-destructive" role="alert">
                      {String(fieldError)}
                    </p>
                  )}
                </div>
              );
            })
          )}

          <DialogFooter className="gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.close")}
            </Button>
            <Button type="submit" data-testid="wizard-preview-submit-btn">
              {submitLabel?.trim() || t("common.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
