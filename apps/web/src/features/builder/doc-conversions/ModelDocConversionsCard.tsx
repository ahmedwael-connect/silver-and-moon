import type {
  CreateDocConversionInput,
  DocConversionDto,
  FieldDto,
  MetaOverviewResponseDto,
  UpdateDocConversionInput,
} from "@erp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactElement, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createDocConversion,
  deleteDocConversion,
  listDocConversions,
  updateDocConversion,
} from "@/lib/api/doc-conversions";
import { queryKeys } from "@/lib/query-keys";
import { DocConversionEditorDialog } from "./DocConversionEditorDialog";

export interface ModelDocConversionsCardProps {
  modelId: string;
  fields: FieldDto[];
  apps: MetaOverviewResponseDto["apps"];
}

export function ModelDocConversionsCard({
  modelId,
  fields,
  apps,
}: ModelDocConversionsCardProps): ReactElement {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DocConversionDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const rulesQuery = useQuery({
    queryKey: queryKeys.meta.docConversions(modelId),
    queryFn: ({ signal }) => listDocConversions(modelId, signal),
    enabled: modelId.length > 0,
  });

  const invalidateRules = (): void => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.meta.docConversions(modelId) });
    void queryClient.invalidateQueries({ queryKey: ["data"] });
  };

  const createMutation = useMutation({
    mutationFn: (input: CreateDocConversionInput) => createDocConversion(input),
    onSuccess: () => {
      toast.success(t("builder.docConversions.createdToast"));
      setDialogOpen(false);
      setEditing(null);
      setFormError(null);
      invalidateRules();
    },
    onError: (err) => {
      setFormError(
        err instanceof Error ? err.message : t("builder.docConversions.errors.saveFailed"),
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateDocConversionInput }) =>
      updateDocConversion(id, input),
    onSuccess: () => {
      toast.success(t("builder.docConversions.updatedToast"));
      setDialogOpen(false);
      setEditing(null);
      setFormError(null);
      invalidateRules();
    },
    onError: (err) => {
      setFormError(
        err instanceof Error ? err.message : t("builder.docConversions.errors.saveFailed"),
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteDocConversion(id),
    onSuccess: () => {
      toast.success(t("builder.docConversions.deletedToast"));
      invalidateRules();
    },
    onError: (err) => {
      toast.error(
        err instanceof Error ? err.message : t("builder.docConversions.errors.deleteFailed"),
      );
    },
  });

  const rules = rulesQuery.data ?? [];

  return (
    <Card data-testid="model-doc-conversions-card">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-base">
            <ArrowRightLeft className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>{t("builder.docConversions.title")}</span>
          </CardTitle>
          <CardDescription>{t("builder.docConversions.description")}</CardDescription>
        </div>
        <Button
          type="button"
          size="sm"
          data-testid="add-doc-conversion-btn"
          onClick={() => {
            setEditing(null);
            setFormError(null);
            setDialogOpen(true);
          }}
        >
          <Plus className="me-1 h-4 w-4" aria-hidden="true" />
          <span>{t("builder.docConversions.addRule")}</span>
        </Button>
      </CardHeader>

      <CardContent>
        {rulesQuery.isPending && (
          <p className="text-sm text-muted-foreground">{t("builder.docConversions.loading")}</p>
        )}

        {rulesQuery.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t("builder.docConversions.errors.loadFailed")}
          </p>
        )}

        {!rulesQuery.isPending && !rulesQuery.isError && rules.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("builder.docConversions.empty")}</p>
        )}

        {rules.length > 0 && (
          <ul className="space-y-2" data-testid="doc-conversions-list">
            {rules.map((rule) => (
              <li
                key={rule.id}
                data-testid={`doc-conversion-row-${rule.name}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/20 px-3 py-2.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{rule.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{rule.name}</span>
                    <Badge variant={rule.enabled ? "secondary" : "outline"}>
                      {rule.enabled
                        ? t("builder.docConversions.statusEnabled")
                        : t("builder.docConversions.statusDisabled")}
                    </Badge>
                    {rule.allowPartial && (
                      <Badge variant="outline">{t("builder.docConversions.badgePartial")}</Badge>
                    )}
                    {rule.allowMultiple && (
                      <Badge variant="outline">{t("builder.docConversions.badgeMultiple")}</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("builder.docConversions.targetSummary", {
                      target: `${rule.targetModelApiName}`,
                      count: rule.headerMappings.length,
                    })}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`edit-doc-conversion-${rule.name}`}
                    onClick={() => {
                      setEditing(rule);
                      setFormError(null);
                      setDialogOpen(true);
                    }}
                  >
                    <Pencil className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.docConversions.edit")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    disabled={deleteMutation.isPending}
                    data-testid={`delete-doc-conversion-${rule.name}`}
                    onClick={() => deleteMutation.mutate(rule.id)}
                  >
                    <Trash2 className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.docConversions.delete")}</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <DocConversionEditorDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        sourceModelId={modelId}
        sourceFields={fields}
        apps={apps}
        editing={editing}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        errorMessage={formError}
        onCreate={(input) => createMutation.mutate(input)}
        onUpdate={(id, input) => updateMutation.mutate({ id, input })}
      />
    </Card>
  );
}
