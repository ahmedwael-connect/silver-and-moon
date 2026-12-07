import { type CatalogField, sanitizeRichTextHtml } from "@erp/shared";
import type { TFunction } from "i18next";
import { Bold, Heading2, Italic, Link2, List } from "lucide-react";
import { type ReactElement, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getFieldStyleClasses } from "./form-layout-helpers";

export interface RichTextEditorWidgetProps {
  id: string;
  field: CatalogField;
  value: string;
  onChange: (nextValue: string) => void;
  onBlur: () => void;
  disabled: boolean;
  hasError: boolean;
  ariaDescribedBy?: string;
  t: TFunction;
}

export function RichTextEditorWidget({
  id,
  field,
  value,
  onChange,
  onBlur,
  disabled,
  hasError,
  ariaDescribedBy,
  t,
}: RichTextEditorWidgetProps): ReactElement {
  const [previewMode, setPreviewMode] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const { displayStyle, fontSizeClass } = getFieldStyleClasses(field);

  const heightClasses =
    displayStyle.height === "compact"
      ? "min-h-20"
      : displayStyle.height === "tall"
        ? "min-h-52"
        : "min-h-32";

  const sanitizedPreview = sanitizeRichTextHtml(value);

  function wrapSelection(before: string, after: string, fallbackText: string): void {
    const el = textareaRef.current;
    if (!el) {
      onChange(`${value}${before}${fallbackText}${after}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || fallbackText;
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
  }

  if (disabled) {
    return (
      <div
        id={id}
        data-testid={`richtext-preview-${field.apiName}`}
        className={cn(
          "rounded-md border border-input bg-muted/30 p-3 text-sm text-foreground [&_a]:text-primary [&_a]:underline [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:ps-5",
          heightClasses,
          fontSizeClass,
        )}
        dangerouslySetInnerHTML={{ __html: sanitizedPreview }}
      />
    );
  }

  return (
    <div
      data-testid={`widget-${field.apiName}`}
      className={cn(
        "rounded-md border border-input bg-background",
        hasError && "border-destructive",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-2 py-1.5">
        <div
          role="toolbar"
          aria-label={t("widgets.richtext.toolbar")}
          className="flex flex-wrap items-center gap-1"
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("widgets.richtext.bold")}
            disabled={previewMode}
            onClick={() => wrapSelection("<strong>", "</strong>", t("widgets.richtext.sampleBold"))}
            className="h-7 px-2"
          >
            <Bold className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("widgets.richtext.italic")}
            disabled={previewMode}
            onClick={() => wrapSelection("<em>", "</em>", t("widgets.richtext.sampleItalic"))}
            className="h-7 px-2"
          >
            <Italic className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("widgets.richtext.heading")}
            disabled={previewMode}
            onClick={() => wrapSelection("<h2>", "</h2>", t("widgets.richtext.sampleHeading"))}
            className="h-7 px-2"
          >
            <Heading2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("widgets.richtext.list")}
            disabled={previewMode}
            onClick={() =>
              wrapSelection("<ul><li>", "</li></ul>", t("widgets.richtext.sampleListItem"))
            }
            className="h-7 px-2"
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("widgets.richtext.link")}
            disabled={previewMode}
            onClick={() =>
              wrapSelection(
                '<a href="https://example.com">',
                "</a>",
                t("widgets.richtext.sampleLink"),
              )
            }
            className="h-7 px-2"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>

        <div
          className="flex items-center gap-1"
          role="tablist"
          aria-label={t("widgets.richtext.mode")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={!previewMode}
            data-testid={`richtext-tab-edit-${field.apiName}`}
            onClick={() => setPreviewMode(false)}
            className={cn(
              "rounded px-2 py-1 text-xs font-medium",
              !previewMode
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            {t("widgets.richtext.editTab")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={previewMode}
            data-testid={`richtext-tab-preview-${field.apiName}`}
            onClick={() => setPreviewMode(true)}
            className={cn(
              "rounded px-2 py-1 text-xs font-medium",
              previewMode
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            {t("widgets.richtext.previewTab")}
          </button>
        </div>
      </div>

      {previewMode ? (
        <div
          data-testid={`richtext-preview-${field.apiName}`}
          className={cn(
            "p-3 text-sm text-foreground [&_a]:text-primary [&_a]:underline [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:ps-5",
            heightClasses,
            fontSizeClass,
          )}
          dangerouslySetInnerHTML={{ __html: sanitizedPreview }}
        />
      ) : (
        <textarea
          ref={textareaRef}
          id={id}
          data-testid={`richtext-input-${field.apiName}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          className={cn(
            "w-full resize-y bg-transparent p-3 text-sm text-foreground focus:outline-none",
            heightClasses,
            fontSizeClass,
          )}
        />
      )}
    </div>
  );
}
