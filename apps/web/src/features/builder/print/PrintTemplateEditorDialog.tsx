import {
  type FieldDto,
  PRINT_DIRECTIONS,
  PRINT_ORIENTATIONS,
  PRINT_PAPER_SIZES,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
  type PrintTemplateDto,
} from "@erp/shared";
import { type ReactElement, useEffect, useMemo, useRef, useState } from "react";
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
import {
  buildLivePreviewHtml,
  buildPrintTemplateChips,
  buildStarterPrintHtml,
} from "./print-helpers.js";

export interface PrintTemplateFormValues {
  name: string;
  label: string;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  direction: PrintDirection;
  htmlBody: string;
  css: string;
  headerHtml: string;
  footerHtml: string;
  showPageNumbers: boolean;
  enabled: boolean;
}

interface PrintTemplateEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelLabel: string;
  fields: readonly FieldDto[];
  initialTemplate: PrintTemplateDto | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (values: PrintTemplateFormValues) => void;
}

export function PrintTemplateEditorDialog({
  open,
  onOpenChange,
  modelLabel,
  fields,
  initialTemplate,
  isSubmitting,
  errorMessage,
  onSubmit,
}: PrintTemplateEditorDialogProps): ReactElement {
  const { t, i18n } = useTranslation();
  const isEditing = initialTemplate !== null;
  const htmlTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [name, setName] = useState("");
  const [label, setLabel] = useState("");
  const [paperSize, setPaperSize] = useState<PrintPaperSize>("A4");
  const [orientation, setOrientation] = useState<PrintOrientation>("portrait");
  const [direction, setDirection] = useState<PrintDirection>("auto");
  const [htmlBody, setHtmlBody] = useState("");
  const [css, setCss] = useState("");
  const [headerHtml, setHeaderHtml] = useState("");
  const [footerHtml, setFooterHtml] = useState("");
  const [showPageNumbers, setShowPageNumbers] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [previewLang, setPreviewLang] = useState<"en" | "ar">(i18n.language === "ar" ? "ar" : "en");

  useEffect(() => {
    if (!open) return;
    if (initialTemplate) {
      setName(initialTemplate.name);
      setLabel(initialTemplate.label);
      setPaperSize(initialTemplate.paperSize);
      setOrientation(initialTemplate.orientation);
      setDirection(initialTemplate.direction);
      setHtmlBody(initialTemplate.htmlBody);
      setCss(initialTemplate.css);
      setHeaderHtml(initialTemplate.headerHtml ?? "");
      setFooterHtml(initialTemplate.footerHtml ?? "");
      setShowPageNumbers(initialTemplate.showPageNumbers ?? false);
      setEnabled(initialTemplate.enabled);
    } else {
      setName("");
      setLabel("");
      setPaperSize("A4");
      setOrientation("portrait");
      setDirection("auto");
      setHtmlBody(buildStarterPrintHtml(modelLabel, fields));
      setCss(
        ".print-header { margin-bottom: 16px; border-bottom: 2px solid #111827; padding-bottom: 8px; }",
      );
      setHeaderHtml("");
      setFooterHtml("");
      setShowPageNumbers(false);
      setEnabled(true);
    }
  }, [open, initialTemplate, modelLabel, fields]);

  const chips = useMemo(() => buildPrintTemplateChips(fields), [fields]);

  const previewHtml = useMemo(
    () =>
      buildLivePreviewHtml({
        title: label || modelLabel,
        htmlBody,
        css,
        headerHtml,
        footerHtml,
        showPageNumbers,
        paperSize,
        orientation,
        direction,
        lang: previewLang,
        fields,
      }),
    [
      label,
      modelLabel,
      htmlBody,
      css,
      headerHtml,
      footerHtml,
      showPageNumbers,
      paperSize,
      orientation,
      direction,
      previewLang,
      fields,
    ],
  );

  const insertToken = (token: string): void => {
    const el = htmlTextareaRef.current;
    if (!el) {
      setHtmlBody((prev) => `${prev}${token}`);
      return;
    }
    const start = el.selectionStart ?? htmlBody.length;
    const end = el.selectionEnd ?? htmlBody.length;
    const next = `${htmlBody.slice(0, start)}${token}${htmlBody.slice(end)}`;
    setHtmlBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      label: label.trim(),
      paperSize,
      orientation,
      direction,
      htmlBody,
      css,
      headerHtml,
      footerHtml,
      showPageNumbers,
      enabled,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90vh] max-w-5xl overflow-y-auto"
        data-testid="print-template-editor-dialog"
      >
        <DialogHeader>
          <DialogTitle>
            {isEditing
              ? t("builder.printTemplates.editTitle")
              : t("builder.printTemplates.createTitle")}
          </DialogTitle>
          <DialogDescription>{t("builder.printTemplates.dialogDesc")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pt-name">{t("builder.printTemplates.nameLabel")}</Label>
              <Input
                id="pt-name"
                dir="ltr"
                value={name}
                disabled={isEditing || isSubmitting}
                required
                placeholder="standard_invoice"
                data-testid="pt-name-input"
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pt-label">{t("builder.printTemplates.labelLabel")}</Label>
              <Input
                id="pt-label"
                value={label}
                disabled={isSubmitting}
                required
                placeholder={t("builder.printTemplates.labelPlaceholder")}
                data-testid="pt-label-input"
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="pt-paper">{t("builder.printTemplates.paperSizeLabel")}</Label>
              <select
                id="pt-paper"
                value={paperSize}
                disabled={isSubmitting}
                data-testid="pt-paper-select"
                onChange={(e) => setPaperSize(e.target.value as PrintPaperSize)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {PRINT_PAPER_SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pt-orientation">{t("builder.printTemplates.orientationLabel")}</Label>
              <select
                id="pt-orientation"
                value={orientation}
                disabled={isSubmitting}
                data-testid="pt-orientation-select"
                onChange={(e) => setOrientation(e.target.value as PrintOrientation)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {PRINT_ORIENTATIONS.map((o) => (
                  <option key={o} value={o}>
                    {t(`builder.printTemplates.orientations.${o}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pt-direction">{t("builder.printTemplates.directionLabel")}</Label>
              <select
                id="pt-direction"
                value={direction}
                disabled={isSubmitting}
                data-testid="pt-direction-select"
                onChange={(e) => setDirection(e.target.value as PrintDirection)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              >
                {PRINT_DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {t(`builder.printTemplates.directions.${d}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              {t("builder.printTemplates.chipsLabel")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {chips.map((chip) => (
                <Button
                  key={chip.token}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 font-mono text-xs"
                  data-testid={`pt-chip-${chip.label}`}
                  onClick={() => insertToken(chip.token)}
                >
                  {chip.token}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("builder.printTemplates.snippetsLabel")}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="print-snippet-o2m"
                onClick={() =>
                  insertToken(
                    `\n<table>\n  <thead><tr><th>#</th><th>Item</th><th>Total</th></tr></thead>\n  <tbody>\n    {{#each record.lines}}\n    <tr><td>{{rowIndex}}</td><td>{{product_id.name}}</td><td>{{money total "EGP"}}</td></tr>\n    {{/each}}\n  </tbody>\n</table>\n`,
                  )
                }
              >
                {t("builder.printTemplates.snippetO2m")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="print-snippet-qr"
                onClick={() => insertToken(`{{qr record.id}}`)}
              >
                {t("builder.printTemplates.snippetQr")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="print-snippet-barcode"
                onClick={() => insertToken(`{{barcode record.name}}`)}
              >
                {t("builder.printTemplates.snippetBarcode")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="print-snippet-zatca"
                onClick={() =>
                  insertToken(
                    `{{zatcaQr company.name "300000000000003" record.created_at record.total record.tax_amount}}`,
                  )
                }
              >
                {t("builder.printTemplates.snippetZatca")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-7 px-2 text-xs"
                data-testid="print-snippet-money"
                onClick={() => insertToken(`{{money record.total "EGP"}}`)}
              >
                {t("builder.printTemplates.snippetMoney")}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="pt-html">{t("builder.printTemplates.htmlBodyLabel")}</Label>
                <textarea
                  ref={htmlTextareaRef}
                  id="pt-html"
                  dir="ltr"
                  rows={10}
                  required
                  value={htmlBody}
                  disabled={isSubmitting}
                  data-testid="pt-html-input"
                  onChange={(e) => setHtmlBody(e.target.value)}
                  className="w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs shadow-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pt-css">{t("builder.printTemplates.cssLabel")}</Label>
                <textarea
                  id="pt-css"
                  dir="ltr"
                  rows={4}
                  value={css}
                  disabled={isSubmitting}
                  data-testid="pt-css-input"
                  onChange={(e) => setCss(e.target.value)}
                  className="w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs shadow-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="pt-header-html">
                    {t("builder.printTemplates.headerHtmlLabel")}
                  </Label>
                  <textarea
                    id="pt-header-html"
                    dir="ltr"
                    rows={2}
                    value={headerHtml}
                    disabled={isSubmitting}
                    data-testid="pt-header-html-input"
                    placeholder="<span>{{company.name}}</span>"
                    onChange={(e) => setHeaderHtml(e.target.value)}
                    className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs shadow-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pt-footer-html">
                    {t("builder.printTemplates.footerHtmlLabel")}
                  </Label>
                  <textarea
                    id="pt-footer-html"
                    dir="ltr"
                    rows={2}
                    value={footerHtml}
                    disabled={isSubmitting}
                    data-testid="pt-footer-html-input"
                    placeholder="<span>{{company.code}}</span>"
                    onChange={(e) => setFooterHtml(e.target.value)}
                    className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs shadow-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={isSubmitting}
                    data-testid="pt-enabled-checkbox"
                    onChange={(e) => setEnabled(e.target.checked)}
                  />
                  <span>{t("builder.printTemplates.enabledLabel")}</span>
                </label>

                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={showPageNumbers}
                    disabled={isSubmitting}
                    data-testid="print-show-page-numbers"
                    onChange={(e) => setShowPageNumbers(e.target.checked)}
                  />
                  <span>{t("builder.printTemplates.showPageNumbersLabel")}</span>
                </label>
              </div>
            </div>

            <div className="flex flex-col space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  {t("builder.printTemplates.livePreviewLabel")}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={previewLang === "en" ? "default" : "outline"}
                    className="h-7 px-2 text-xs"
                    data-testid="pt-preview-lang-en"
                    onClick={() => setPreviewLang("en")}
                  >
                    {t("builder.printTemplates.previewLangEn")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={previewLang === "ar" ? "default" : "outline"}
                    className="h-7 px-2 text-xs"
                    data-testid="pt-preview-lang-ar"
                    onClick={() => setPreviewLang("ar")}
                  >
                    {t("builder.printTemplates.previewLangAr")}
                  </Button>
                </div>
              </div>
              <iframe
                sandbox=""
                srcDoc={previewHtml}
                title={t("builder.printTemplates.livePreviewTitle")}
                data-testid="pt-live-preview-iframe"
                className="min-h-[320px] w-full flex-1 rounded-md border border-border bg-white"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting} data-testid="pt-save-btn">
              {isSubmitting ? t("common.saving") : t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
