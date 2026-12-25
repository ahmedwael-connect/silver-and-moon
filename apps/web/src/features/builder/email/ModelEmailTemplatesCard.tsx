import type { EmailTemplateDto, FieldDto } from "@erp/shared";
import { Mail, Paperclip, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteEmailTemplate, listEmailTemplates } from "@/lib/api/email-templates";
import { ApiError } from "@/lib/errors";
import { EmailTemplateEditorDialog } from "./EmailTemplateEditorDialog";

interface ModelEmailTemplatesCardProps {
  modelId: string;
  modelLabel: string;
  fields: readonly FieldDto[];
}

export function ModelEmailTemplatesCard({
  modelId,
  modelLabel,
  fields,
}: ModelEmailTemplatesCardProps): ReactElement {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState<EmailTemplateDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<EmailTemplateDto | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const res = await listEmailTemplates(modelId, signal);
        setTemplates(res.data);
      } catch (err) {
        if (!signal?.aborted) {
          setError(err instanceof ApiError ? err.message : t("builder.emailTemplates.loadError"));
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [modelId, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleDelete = async (tpl: EmailTemplateDto): Promise<void> => {
    try {
      await deleteEmailTemplate(tpl.id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("builder.emailTemplates.deleteError"));
    }
  };

  return (
    <Card data-testid="model-email-templates-card">
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Mail className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{t("builder.emailTemplates.title")}</span>
          </CardTitle>
          <CardDescription>
            {t("builder.emailTemplates.description", { model: modelLabel })}
          </CardDescription>
        </div>
        <Button
          size="sm"
          data-testid="add-email-template-btn"
          onClick={() => {
            setEditing(null);
            setEditorOpen(true);
          }}
        >
          <Plus className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {t("builder.emailTemplates.add")}
        </Button>
      </CardHeader>

      <CardContent className="space-y-3">
        {error && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
        ) : templates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("builder.emailTemplates.empty")}</p>
        ) : (
          <div className="divide-y rounded-md border">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                data-testid={`email-template-row-${tpl.name}`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{tpl.label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{tpl.name}</span>
                    {!tpl.enabled && (
                      <Badge variant="outline">{t("builder.emailTemplates.disabled")}</Badge>
                    )}
                    {tpl.printTemplateName && (
                      <Badge variant="secondary" className="gap-1">
                        <Paperclip className="h-3 w-3" aria-hidden="true" />
                        <span>{tpl.printTemplateLabel ?? tpl.printTemplateName}</span>
                      </Badge>
                    )}
                  </div>
                  {tpl.subjectTemplate && (
                    <p className="truncate text-xs text-muted-foreground">{tpl.subjectTemplate}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={Boolean(tpl.packageManaged)}
                    onClick={() => {
                      setEditing(tpl);
                      setEditorOpen(true);
                    }}
                    aria-label={t("common.edit")}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={Boolean(tpl.packageManaged)}
                    onClick={() => void handleDelete(tpl)}
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <EmailTemplateEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        modelId={modelId}
        fields={fields}
        editing={editing}
        onSaved={() => void load()}
      />
    </Card>
  );
}
