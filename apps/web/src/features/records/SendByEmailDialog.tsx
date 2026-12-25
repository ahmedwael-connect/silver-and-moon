import type { AttachmentDto, EmailTemplateDto } from "@erp/shared";
import { FileText, Mail, Paperclip, Send } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactElement } from "react";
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
import { listAttachments } from "@/lib/api/attachments";
import {
  listRuntimeEmailTemplates,
  previewRecordEmail,
  sendRecordEmail,
} from "@/lib/api/email-templates";
import { ApiError } from "@/lib/errors";

interface SendByEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  onSent?: () => void;
}

export function SendByEmailDialog({
  open,
  onOpenChange,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  onSent,
}: SendByEmailDialogProps): ReactElement {
  const { t, i18n } = useTranslation();
  const lang: "en" | "ar" = i18n.language === "ar" ? "ar" : "en";

  const [templates, setTemplates] = useState<EmailTemplateDto[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<string>("");
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [linkedPdfName, setLinkedPdfName] = useState<string | null>(null);
  const [linkedPdfLabel, setLinkedPdfLabel] = useState<string | null>(null);
  const [attachPdf, setAttachPdf] = useState(true);
  const [recordAttachments, setRecordAttachments] = useState<AttachmentDto[]>([]);
  const [selectedAttachmentIds, setSelectedAttachmentIds] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPreviewMode(false);
    setSelectedAttachmentIds([]);
    const controller = new AbortController();

    void listRuntimeEmailTemplates({
      companyId,
      app: appApiName,
      model: modelApiName,
      signal: controller.signal,
    })
      .then((res) => {
        setTemplates(res.data);
        if (res.data.length > 0 && res.data[0]) {
          setSelectedTemplate(res.data[0].name);
        } else {
          setSelectedTemplate("");
          setLinkedPdfName(null);
          setLinkedPdfLabel(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setTemplates([]);
        }
      });

    void listAttachments(
      { companyId, app: appApiName, model: modelApiName, recordId },
      controller.signal,
    )
      .then((res) => setRecordAttachments(res.data))
      .catch(() => {
        if (!controller.signal.aborted) {
          setRecordAttachments([]);
        }
      });

    return () => controller.abort();
  }, [open, companyId, appApiName, modelApiName, recordId]);

  useEffect(() => {
    if (!open || !selectedTemplate) return;
    let active = true;
    setLoadingPreview(true);
    setError(null);

    void previewRecordEmail({
      companyId,
      app: appApiName,
      model: modelApiName,
      recordId,
      body: { templateName: selectedTemplate, lang },
    })
      .then((res) => {
        if (!active) return;
        setTo(res.to);
        setCc(res.cc);
        setReplyTo(res.replyTo);
        setSubject(res.subject);
        setBodyHtml(res.bodyHtml);
        if (res.printTemplate) {
          setLinkedPdfName(res.printTemplate.name);
          setLinkedPdfLabel(res.printTemplate.label);
          setAttachPdf(true);
        } else {
          setLinkedPdfName(null);
          setLinkedPdfLabel(null);
          setAttachPdf(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : t("records.email.previewError"));
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [open, selectedTemplate, companyId, appApiName, modelApiName, recordId, lang, t]);

  const toggleAttachment = (attId: string): void => {
    setSelectedAttachmentIds((prev) =>
      prev.includes(attId) ? prev.filter((id) => id !== attId) : [...prev, attId],
    );
  };

  const handleSend = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    setError(null);
    if (!to.trim() || !subject.trim()) {
      setError(t("records.email.requiredFields"));
      return;
    }

    setSending(true);
    try {
      await sendRecordEmail({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        body: {
          ...(selectedTemplate ? { templateName: selectedTemplate } : {}),
          to: to.trim(),
          ...(cc.trim() ? { cc: cc.trim() } : {}),
          ...(replyTo.trim() ? { replyTo: replyTo.trim() } : {}),
          subject: subject.trim(),
          bodyHtml,
          attachPrintTemplateName: linkedPdfName && attachPdf ? linkedPdfName : null,
          attachmentIds: selectedAttachmentIds,
          lang,
          logToChatter: true,
        },
      });
      toast.success(t("records.email.queuedToast"));
      onSent?.();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("records.email.sendError"));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[90vh] overflow-y-auto"
        data-testid="send-by-email-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>{t("records.email.dialogTitle")}</span>
          </DialogTitle>
          <DialogDescription>{t("records.email.dialogDescription")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSend(e)} className="space-y-4">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </div>
          )}

          {templates.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="send-email-tpl">{t("records.email.templateLabel")}</Label>
              <select
                id="send-email-tpl"
                data-testid="email-template-select"
                value={selectedTemplate}
                onChange={(e) => setSelectedTemplate(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">{t("records.email.blankEmail")}</option>
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.name}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="send-email-to">{t("records.email.to")}</Label>
              <Input
                id="send-email-to"
                data-testid="send-email-to-input"
                value={to}
                disabled={loadingPreview}
                onChange={(e) => setTo(e.target.value)}
                placeholder="customer@example.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="send-email-cc">{t("records.email.cc")}</Label>
              <Input
                id="send-email-cc"
                value={cc}
                disabled={loadingPreview}
                onChange={(e) => setCc(e.target.value)}
                placeholder="finance@company.com"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="send-email-subject">{t("records.email.subject")}</Label>
            <Input
              id="send-email-subject"
              data-testid="send-email-subject-input"
              value={subject}
              disabled={loadingPreview}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="send-email-body">{t("records.email.body")}</Label>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={!previewMode ? "secondary" : "ghost"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setPreviewMode(false)}
                >
                  {t("records.email.editTab")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewMode ? "secondary" : "ghost"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setPreviewMode(true)}
                >
                  {t("records.email.previewTab")}
                </Button>
              </div>
            </div>
            {previewMode ? (
              <iframe
                title={t("records.email.previewTab")}
                sandbox=""
                srcDoc={bodyHtml}
                className="h-44 w-full rounded-md border bg-white"
              />
            ) : (
              <textarea
                id="send-email-body"
                data-testid="send-email-body-input"
                rows={7}
                value={bodyHtml}
                disabled={loadingPreview}
                onChange={(e) => setBodyHtml(e.target.value)}
                className="flex min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            )}
          </div>

          {(linkedPdfName || recordAttachments.length > 0) && (
            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("records.email.attachments")}</span>
              </div>
              {linkedPdfName && (
                <label
                  className="flex items-center gap-2 text-sm"
                  data-testid="email-pdf-attachment-chip"
                >
                  <input
                    type="checkbox"
                    checked={attachPdf}
                    onChange={(e) => setAttachPdf(e.target.checked)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <FileText className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>{linkedPdfLabel ?? linkedPdfName}</span>
                  <Badge variant="secondary">
                    {t("records.email.pdfBadge", { defaultValue: "PDF" })}
                  </Badge>
                </label>
              )}
              {recordAttachments.map((att) => (
                <label key={att.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedAttachmentIds.includes(att.id)}
                    onChange={() => toggleAttachment(att.id)}
                    className="h-4 w-4 rounded border-input"
                  />
                  <span className="truncate">{att.filename}</span>
                </label>
              ))}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={sending || loadingPreview}
              data-testid="send-email-submit-btn"
            >
              <Send className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
              {sending ? t("records.email.sending") : t("records.email.sendButton")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
