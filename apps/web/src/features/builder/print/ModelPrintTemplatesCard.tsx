import type { FieldDto, PrintDesignPresetField, PrintTemplateDto } from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Printer, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ErrorState } from "@/components/state/ErrorState";
import { PageLoading } from "@/components/state/PageLoading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearCatalogEtagCache } from "@/lib/api/catalog";
import {
  createPrintTemplate,
  deletePrintTemplate,
  listPrintTemplates,
  updatePrintTemplate,
} from "@/lib/api/print-templates";
import { ApiError } from "@/lib/errors";
import { queryKeys } from "@/lib/query-keys";
import {
  PrintTemplateEditorDialog,
  type PrintTemplateFormValues,
} from "./PrintTemplateEditorDialog.js";

interface ModelPrintTemplatesCardProps {
  modelId: string;
  modelLabel: string;
  fields: readonly FieldDto[];
  appApiName?: string;
  modelApiName?: string;
  companyId?: string | null;
  childFieldsByRelation?: Record<string, readonly PrintDesignPresetField[]>;
}

export function ModelPrintTemplatesCard({
  modelId,
  modelLabel,
  fields,
  appApiName,
  modelApiName,
  companyId = null,
  childFieldsByRelation,
}: ModelPrintTemplatesCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<PrintTemplateDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const templatesQuery = useQuery({
    queryKey: queryKeys.meta.printTemplates(modelId),
    queryFn: ({ signal }) => listPrintTemplates(modelId, signal),
  });

  const invalidateTemplates = async (): Promise<void> => {
    clearCatalogEtagCache();
    await queryClient.invalidateQueries({ queryKey: queryKeys.meta.printTemplates(modelId) });
    await queryClient.invalidateQueries({ queryKey: ["catalog"] });
  };

  const createMutation = useMutation({
    mutationFn: (values: PrintTemplateFormValues) =>
      createPrintTemplate({
        modelId,
        name: values.name,
        label: values.label,
        paperSize: values.paperSize,
        orientation: values.orientation,
        direction: values.direction,
        htmlBody: values.htmlBody,
        css: values.css,
        headerHtml: values.headerHtml,
        footerHtml: values.footerHtml,
        showPageNumbers: values.showPageNumbers,
        designJson: values.designJson,
        enabled: values.enabled,
      }),
    onSuccess: async () => {
      await invalidateTemplates();
      toast.success(t("builder.printTemplates.createdToast"));
      setDialogOpen(false);
      setFormError(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setFormError(t("common.unexpectedError"));
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: (vars: { template: PrintTemplateDto; values: PrintTemplateFormValues }) =>
      updatePrintTemplate(vars.template.id, {
        label: vars.values.label,
        paperSize: vars.values.paperSize,
        orientation: vars.values.orientation,
        direction: vars.values.direction,
        htmlBody: vars.values.htmlBody,
        css: vars.values.css,
        headerHtml: vars.values.headerHtml,
        footerHtml: vars.values.footerHtml,
        showPageNumbers: vars.values.showPageNumbers,
        designJson: vars.values.designJson,
        enabled: vars.values.enabled,
        revision: vars.template.revision,
      }),
    onSuccess: async () => {
      await invalidateTemplates();
      toast.success(t("builder.printTemplates.updatedToast"));
      setDialogOpen(false);
      setEditingTemplate(null);
      setFormError(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setFormError(t(`errors.${err.code}`, { defaultValue: err.message }));
      } else {
        setFormError(t("common.unexpectedError"));
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (templateId: string) => deletePrintTemplate(templateId),
    onSuccess: async () => {
      await invalidateTemplates();
      toast.success(t("builder.printTemplates.deletedToast"));
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("common.unexpectedError");
      toast.error(msg);
    },
  });

  const templates = templatesQuery.data?.data ?? [];

  const handleSubmit = (values: PrintTemplateFormValues): void => {
    setFormError(null);
    if (editingTemplate) {
      updateMutation.mutate({ template: editingTemplate, values });
    } else {
      createMutation.mutate(values);
    }
  };

  return (
    <Card data-testid="model-print-templates-card">
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{t("builder.printTemplates.cardTitle")}</span>
          </CardTitle>
          <CardDescription>{t("builder.printTemplates.cardDesc")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="add-print-template-btn"
          onClick={() => {
            setEditingTemplate(null);
            setFormError(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="me-1.5 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.printTemplates.addBtn")}</span>
        </Button>
      </CardHeader>

      <CardContent>
        {templatesQuery.isPending && <PageLoading />}
        {templatesQuery.isError && (
          <ErrorState error={templatesQuery.error} onRetry={() => void templatesQuery.refetch()} />
        )}
        {templatesQuery.data && templates.length === 0 && (
          <p className="text-sm text-muted-foreground" data-testid="print-templates-empty">
            {t("builder.printTemplates.empty")}
          </p>
        )}
        {templates.length > 0 && (
          <ul className="space-y-2">
            {templates.map((tpl) => (
              <li
                key={tpl.id}
                data-testid={`print-template-row-${tpl.name}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{tpl.label}</span>
                  <Badge variant="outline" className="font-mono text-xs">
                    {tpl.name}
                  </Badge>
                  <Badge variant="secondary" className="text-xs">
                    {t("builder.printTemplates.paperBadge", {
                      size: tpl.paperSize,
                      orientation: tpl.orientation,
                    })}
                  </Badge>
                  {tpl.designJson && (
                    <Badge variant="outline" className="text-xs">
                      {t("builder.printDesigner.visualBadge")}
                    </Badge>
                  )}
                  {!tpl.enabled && (
                    <Badge variant="outline" className="text-xs text-muted-foreground">
                      {t("builder.printTemplates.disabledBadge")}
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`edit-print-template-${tpl.name}`}
                    onClick={() => {
                      setEditingTemplate(tpl);
                      setFormError(null);
                      setDialogOpen(true);
                    }}
                  >
                    <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={deleteMutation.isPending}
                    data-testid={`delete-print-template-${tpl.name}`}
                    onClick={() => deleteMutation.mutate(tpl.id)}
                  >
                    <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("common.delete")}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <PrintTemplateEditorDialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          setDialogOpen(nextOpen);
          if (!nextOpen) {
            setEditingTemplate(null);
            setFormError(null);
          }
        }}
        modelId={modelId}
        modelLabel={modelLabel}
        fields={fields}
        {...(appApiName ? { appApiName } : {})}
        {...(modelApiName ? { modelApiName } : {})}
        companyId={companyId}
        {...(childFieldsByRelation ? { childFieldsByRelation } : {})}
        initialTemplate={editingTemplate}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        errorMessage={formError}
        onSubmit={handleSubmit}
      />
    </Card>
  );
}
