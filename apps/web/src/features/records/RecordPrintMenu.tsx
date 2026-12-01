import type { CatalogPrintTemplate } from "@erp/shared";
import { Download, Eye, Printer } from "lucide-react";
import { type ReactElement, useState } from "react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadRecordPdf, fetchRecordPrintHtml } from "@/lib/api/print-templates";
import { ApiError } from "@/lib/errors";

interface RecordPrintMenuProps {
  templates: readonly CatalogPrintTemplate[];
  companyId: string | null;
  appApiName: string;
  modelApiName: string;
  recordId: string;
  disabled?: boolean;
}

export function RecordPrintMenu({
  templates,
  companyId,
  appApiName,
  modelApiName,
  recordId,
  disabled = false,
}: RecordPrintMenuProps): ReactElement | null {
  const { t, i18n } = useTranslation();
  const lang: "en" | "ar" = i18n.language === "ar" ? "ar" : "en";

  const [busyTemplate, setBusyTemplate] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewTitle, setPreviewTitle] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");

  if (templates.length === 0) {
    return null;
  }

  const handleDownloadPdf = async (tpl: CatalogPrintTemplate): Promise<void> => {
    setBusyTemplate(tpl.name);
    try {
      await downloadRecordPdf({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        templateName: tpl.name,
        lang,
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("common.unexpectedError");
      toast.error(msg);
    } finally {
      setBusyTemplate(null);
    }
  };

  const handlePreviewHtml = async (tpl: CatalogPrintTemplate): Promise<void> => {
    setBusyTemplate(tpl.name);
    try {
      const html = await fetchRecordPrintHtml({
        companyId,
        app: appApiName,
        model: modelApiName,
        recordId,
        templateName: tpl.name,
        lang,
      });
      setPreviewTitle(tpl.label);
      setPreviewHtml(html);
      setPreviewOpen(true);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? t(`errors.${err.code}`, { defaultValue: err.message })
          : t("common.unexpectedError");
      toast.error(msg);
    } finally {
      setBusyTemplate(null);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || busyTemplate !== null}
            data-testid="record-print-menu-btn"
          >
            <Printer className="me-1.5 h-4 w-4" aria-hidden="true" />
            <span>{t("records.print.menuButton")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60" data-testid="record-print-menu-content">
          {templates.map((tpl, index) => (
            <div key={tpl.name}>
              {index > 0 && <DropdownMenuSeparator />}
              <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                {tpl.label}
              </div>
              <DropdownMenuItem
                data-testid={`print-download-pdf-${tpl.name}`}
                onClick={() => void handleDownloadPdf(tpl)}
              >
                <Download className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("records.print.downloadPdf")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                data-testid={`print-preview-html-${tpl.name}`}
                onClick={() => void handlePreviewHtml(tpl)}
              >
                <Eye className="me-2 h-4 w-4" aria-hidden="true" />
                <span>{t("records.print.previewHtml")}</span>
              </DropdownMenuItem>
            </div>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl" data-testid="record-print-preview-dialog">
          <DialogHeader>
            <DialogTitle>
              {t("records.print.previewDialogTitle", { label: previewTitle })}
            </DialogTitle>
            <DialogDescription>{t("records.print.previewDialogDesc")}</DialogDescription>
          </DialogHeader>
          <iframe
            sandbox=""
            srcDoc={previewHtml}
            title={previewTitle || t("records.print.previewDialogTitle", { label: "" })}
            data-testid="record-print-preview-iframe"
            className="h-[65vh] w-full rounded-md border border-border bg-white"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPreviewOpen(false)}>
              {t("common.close")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
