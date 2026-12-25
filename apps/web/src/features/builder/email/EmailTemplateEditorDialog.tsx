import { type EmailTemplateDto, type FieldDto, type PrintTemplateDto } from "@erp/shared";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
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
import { createEmailTemplate, updateEmailTemplate } from "@/lib/api/email-templates";
import { listPrintTemplates } from "@/lib/api/print-templates";
import { ApiError } from "@/lib/errors";

interface EmailTemplateEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId: string;
  fields: readonly FieldDto[];
  editing: EmailTemplateDto | null;
  onSaved: () => void;
}

const DEFAULT_BODY_HTML =
  "<p>Hello,</p>\n<p>Please find your document attached.</p>\n<p>Best regards,<br/>{{company.name}}</p>";

export function EmailTemplateEditorDialog({
  open,
  onOpenChange,
  modelId,
  fields,
  editing,
  onSaved,
}: EmailTemplateEditorDialogProps): ReactElement {
  const { t } = useTranslation();

  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [toExpr, setToExpr] = useState("");
  const [ccExpr, setCcExpr] = useState("");
  const [replyToExpr, setReplyToExpr] = useState("");
  const [subjectTemplate, setSubjectTemplate] = useState("");
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_BODY_HTML);
  const [printTemplateId, setPrintTemplateId] = useState<string>("");
  const [enabled, setEnabled] = useState(true);
  const [printTemplates, setPrintTemplates] = useState<PrintTemplateDto[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setLabel(editing.label);
      setToExpr(editing.toExpr);
      setCcExpr(editing.ccExpr);
      setReplyToExpr(editing.replyToExpr);
      setSubjectTemplate(editing.subjectTemplate);
      setBodyHtml(editing.bodyHtml);
      setPrintTemplateId(editing.printTemplateId ?? "");
      setEnabled(editing.enabled);
    } else {
      setName("");
      setLabel("");
      setToExpr("");
      setCcExpr("");
      setReplyToExpr("");
      setSubjectTemplate("");
      setBodyHtml(DEFAULT_BODY_HTML);
      setPrintTemplateId("");
      setEnabled(true);
    }

    const controller = new AbortController();
    void listPrintTemplates(modelId, controller.signal)
      .then((res) => setPrintTemplates(res.data))
      .catch(() => {
        if (!controller.signal.aborted) {
          setPrintTemplates([]);
        }
      });
    return () => controller.abort();
  }, [open, editing, modelId]);

  const handleSubmit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    const trimmedLabel = label.trim();
    const trimmedName = name.trim();
    if (!trimmedLabel || (!editing && !trimmedName)) {
      setError(t("builder.emailTemplates.validationRequired"));
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await updateEmailTemplate(editing.id, {
          label: trimmedLabel,
          toExpr,
          ccExpr,
          replyToExpr,
          subjectTemplate,
          bodyHtml,
          printTemplateId: printTemplateId ? printTemplateId : null,
          enabled,
          revision: editing.revision,
        });
      } else {
        await createEmailTemplate({
          modelId,
          name: trimmedName,
          label: trimmedLabel,
          toExpr,
          ccExpr,
          replyToExpr,
          subjectTemplate,
          bodyHtml,
          printTemplateId: printTemplateId ? printTemplateId : null,
          enabled,
        });
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("builder.emailTemplates.saveError"));
    } finally {
      setSaving(false);
    }
  };

  const quickFields = fields.slice(0, 6);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[90vh] overflow-y-auto"
        data-testid="email-template-editor-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t("builder.emailTemplates.editTitle")
              : t("builder.emailTemplates.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.emailTemplates.editorDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="et-label">{t("builder.emailTemplates.label")}</Label>
              <Input
                id="et-label"
                data-testid="email-template-label-input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={t("builder.emailTemplates.labelPlaceholder")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-name">{t("builder.emailTemplates.name")}</Label>
              <Input
                id="et-name"
                data-testid="email-template-name-input"
                value={name}
                disabled={Boolean(editing)}
                onChange={(e) => setName(e.target.value)}
                placeholder="send_invoice"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="et-to">{t("builder.emailTemplates.toExpr")}</Label>
              <Input
                id="et-to"
                data-testid="email-template-to-input"
                value={toExpr}
                onChange={(e) => setToExpr(e.target.value)}
                placeholder="{{record.customer_email}}"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-cc">{t("builder.emailTemplates.ccExpr")}</Label>
              <Input
                id="et-cc"
                value={ccExpr}
                onChange={(e) => setCcExpr(e.target.value)}
                placeholder="finance@company.com"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="et-reply">{t("builder.emailTemplates.replyToExpr")}</Label>
              <Input
                id="et-reply"
                value={replyToExpr}
                onChange={(e) => setReplyToExpr(e.target.value)}
                placeholder="billing@company.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-print">{t("builder.emailTemplates.linkedPrintTemplate")}</Label>
              <select
                id="et-print"
                data-testid="email-template-print-select"
                value={printTemplateId}
                onChange={(e) => setPrintTemplateId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("builder.emailTemplates.noPrintAttachment")}</option>
                {printTemplates.map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {pt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="et-subject">{t("builder.emailTemplates.subjectTemplate")}</Label>
            <Input
              id="et-subject"
              data-testid="email-template-subject-input"
              value={subjectTemplate}
              onChange={(e) => setSubjectTemplate(e.target.value)}
              placeholder="{{company.name}} — {{record.number}}"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="et-body">{t("builder.emailTemplates.bodyHtml")}</Label>
              <div className="flex flex-wrap gap-1">
                {quickFields.map((f) => (
                  <Button
                    key={f.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs font-mono"
                    onClick={() => setBodyHtml((prev) => `${prev}{{record.${f.apiName}}}`)}
                  >
                    {f.apiName}
                  </Button>
                ))}
              </div>
            </div>
            <textarea
              id="et-body"
              data-testid="email-template-body-input"
              rows={7}
              value={bodyHtml}
              onChange={(e) => setBodyHtml(e.target.value)}
              className="flex min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-input"
            />
            <span>{t("builder.emailTemplates.enabled")}</span>
          </label>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saving} data-testid="email-template-save-btn">
              {saving ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
