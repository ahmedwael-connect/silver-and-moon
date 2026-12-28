import {
  buildPrintDesignPreset,
  compilePrintDesignToHtmlCss,
  type FieldDto,
  PRINT_DESIGN_PRESETS,
  PRINT_DIRECTIONS,
  PRINT_ORIENTATIONS,
  PRINT_PAPER_SIZES,
  type PrintDesignDocument,
  type PrintDesignPresetField,
  type PrintDesignPresetId,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
  type PrintTemplateDto,
} from "@erp/shared";
import { Code2, LayoutTemplate } from "lucide-react";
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
import { VisualPrintDesigner } from "./VisualPrintDesigner.js";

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
  designJson: PrintDesignDocument | null;
  enabled: boolean;
}

interface PrintTemplateEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  modelId?: string;
  modelLabel: string;
  fields: readonly FieldDto[];
  appApiName?: string;
  modelApiName?: string;
  companyId?: string | null;
  childFieldsByRelation?: Record<string, readonly PrintDesignPresetField[]>;
  initialTemplate: PrintTemplateDto | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (values: PrintTemplateFormValues) => void;
}

export function PrintTemplateEditorDialog({
  open,
  onOpenChange,
  modelId,
  modelLabel,
  fields,
  appApiName,
  modelApiName,
  companyId = null,
  childFieldsByRelation,
  initialTemplate,
  isSubmitting,
  errorMessage,
  onSubmit,
}: PrintTemplateEditorDialogProps): ReactElement {
  const { t, i18n } = useTranslation();
  const isEditing = initialTemplate !== null;
  const htmlTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [mode, setMode] = useState<"visual" | "code">("visual");
  const [design, setDesign] = useState<PrintDesignDocument | null>(null);
  const [detachedFromVisual, setDetachedFromVisual] = useState(false);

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

  const presetFields = useMemo<PrintDesignPresetField[]>(
    () => fields.map((f) => ({ apiName: f.apiName, label: f.label, type: f.type })),
    [fields],
  );

  useEffect(() => {
    if (!open) return;
    setDetachedFromVisual(false);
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
      if (initialTemplate.designJson) {
        setDesign(initialTemplate.designJson);
        setMode("visual");
      } else {
        setDesign(null);
        setMode("code");
      }
    } else {
      const starterDesign = buildPrintDesignPreset("tax_invoice", modelLabel, presetFields);
      let compiledHtml: string;
      let compiledCss: string;
      try {
        const out = compilePrintDesignToHtmlCss(starterDesign);
        compiledHtml = out.htmlBody;
        compiledCss = out.css;
      } catch {
        compiledHtml = buildStarterPrintHtml(modelLabel, fields);
        compiledCss =
          ".print-header { margin-bottom: 16px; border-bottom: 2px solid #111827; padding-bottom: 8px; }";
      }
      setName("");
      setLabel("");
      setPaperSize("A4");
      setOrientation("portrait");
      setDirection("auto");
      setDesign(starterDesign);
      setMode("visual");
      setHtmlBody(compiledHtml);
      setCss(compiledCss);
      setHeaderHtml("");
      setFooterHtml("");
      setShowPageNumbers(false);
      setEnabled(true);
    }
  }, [open, initialTemplate, modelLabel, fields, presetFields]);

  const applyDesignUpdate = (nextDesign: PrintDesignDocument): void => {
    setDesign(nextDesign);
    setDetachedFromVisual(false);
    try {
      const compiled = compilePrintDesignToHtmlCss(nextDesign);
      setHtmlBody(compiled.htmlBody);
      setCss(compiled.css);
    } catch {
      // Keep last valid compiled output while user edits invalid field
    }
  };

  const applyStarterPresetInVisualTab = (presetId: PrintDesignPresetId): void => {
    const next = buildPrintDesignPreset(presetId, modelLabel, presetFields);
    applyDesignUpdate(next);
  };

  const handleManualHtmlChange = (nextHtml: string): void => {
    setHtmlBody(nextHtml);
    if (design !== null) {
      setDesign(null);
      setDetachedFromVisual(true);
    }
  };

  const handleManualCssChange = (nextCss: string): void => {
    setCss(nextCss);
    if (design !== null) {
      setDesign(null);
      setDetachedFromVisual(true);
    }
  };

  const chips = useMemo(() => buildPrintTemplateChips(fields), [fields]);

  const codePreviewHtml = useMemo(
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
      handleManualHtmlChange(`${htmlBody}${token}`);
      return;
    }
    const start = el.selectionStart ?? htmlBody.length;
    const end = el.selectionEnd ?? htmlBody.length;
    const next = `${htmlBody.slice(0, start)}${token}${htmlBody.slice(end)}`;
    handleManualHtmlChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    let finalHtml = htmlBody;
    let finalCss = css;
    if (design !== null && mode === "visual") {
      try {
        const compiled = compilePrintDesignToHtmlCss(design);
        finalHtml = compiled.htmlBody;
        finalCss = compiled.css;
      } catch {
        // Fallback to existing state
      }
    }
    onSubmit({
      name: name.trim(),
      label: label.trim(),
      paperSize,
      orientation,
      direction,
      htmlBody: finalHtml,
      css: finalCss,
      headerHtml,
      footerHtml,
      showPageNumbers,
      designJson: design,
      enabled,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[92vh] w-full max-w-7xl flex-col gap-0 overflow-hidden p-0 sm:max-w-[96vw]"
        data-testid="print-template-editor-dialog"
      >
        <DialogHeader className="shrink-0 border-b border-border px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <DialogTitle>
                {isEditing
                  ? t("builder.printTemplates.editTitle")
                  : t("builder.printTemplates.createTitle")}
              </DialogTitle>
              <DialogDescription>{t("builder.printTemplates.dialogDesc")}</DialogDescription>
            </div>
            <div
              className="flex items-center gap-1 rounded-md border border-border bg-muted/40 p-1"
              role="tablist"
            >
              <Button
                type="button"
                role="tab"
                aria-selected={mode === "visual"}
                variant={mode === "visual" ? "default" : "ghost"}
                size="sm"
                className="h-7 px-3 text-xs"
                data-testid="pt-mode-visual"
                onClick={() => setMode("visual")}
              >
                <LayoutTemplate className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.printDesigner.modeVisual")}</span>
              </Button>
              <Button
                type="button"
                role="tab"
                aria-selected={mode === "code"}
                variant={mode === "code" ? "default" : "ghost"}
                size="sm"
                className="h-7 px-3 text-xs"
                data-testid="pt-mode-code"
                onClick={() => setMode("code")}
              >
                <Code2 className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.printDesigner.modeCode")}</span>
              </Button>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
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
                <Label htmlFor="pt-orientation">
                  {t("builder.printTemplates.orientationLabel")}
                </Label>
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

            {mode === "visual" ? (
              design ? (
                <VisualPrintDesigner
                  design={design}
                  onChange={applyDesignUpdate}
                  {...(modelId ? { modelId } : {})}
                  modelLabel={modelLabel}
                  fields={fields}
                  {...(appApiName ? { appApiName } : {})}
                  {...(modelApiName ? { modelApiName } : {})}
                  companyId={companyId}
                  {...(childFieldsByRelation ? { childFieldsByRelation } : {})}
                  paperSize={paperSize}
                  orientation={orientation}
                  direction={direction}
                  title={label || modelLabel}
                  headerHtml={headerHtml}
                  footerHtml={footerHtml}
                  showPageNumbers={showPageNumbers}
                  previewLang={previewLang}
                  onPreviewLangChange={setPreviewLang}
                />
              ) : (
                <div
                  className="space-y-3 rounded-md border border-dashed border-border bg-muted/20 p-6 text-center"
                  data-testid="pt-visual-empty-legacy"
                >
                  <p className="text-sm font-medium">
                    {t("builder.printDesigner.legacyVisualTitle")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("builder.printDesigner.legacyVisualDesc")}
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {PRINT_DESIGN_PRESETS.map((presetId) => (
                      <Button
                        key={presetId}
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={`pd-legacy-preset-${presetId}`}
                        onClick={() => applyStarterPresetInVisualTab(presetId)}
                      >
                        {t(`builder.printDesigner.presets.${presetId}`)}
                      </Button>
                    ))}
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-4">
                {detachedFromVisual && (
                  <div
                    role="status"
                    data-testid="pt-detached-banner"
                    className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                  >
                    {t("builder.printDesigner.detachedBanner")}
                  </div>
                )}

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
                        onChange={(e) => handleManualHtmlChange(e.target.value)}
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
                        onChange={(e) => handleManualCssChange(e.target.value)}
                        className="w-full rounded-md border border-input bg-background p-2.5 font-mono text-xs shadow-xs"
                      />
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
                      srcDoc={codePreviewHtml}
                      title={t("builder.printTemplates.livePreviewTitle")}
                      data-testid="pt-live-preview-iframe"
                      className="min-h-[320px] w-full flex-1 rounded-md border border-border bg-white"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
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

          <DialogFooter className="shrink-0 border-t border-border bg-background px-6 py-3">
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
