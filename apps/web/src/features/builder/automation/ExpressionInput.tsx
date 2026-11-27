import { AlertCircle, CheckCircle2, ChevronDown, ChevronRight } from "lucide-react";
import { type ReactElement, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { validateExpressionLive } from "./automation-helpers";

export interface ExpressionFieldChip {
  apiName: string;
  label: string;
}

export interface ExpressionInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  fields?: ReadonlyArray<ExpressionFieldChip>;
  placeholder?: string;
  allowEmpty?: boolean;
  externalError?: string | null;
  dataTestId?: string;
}

export function ExpressionInput({
  id,
  value,
  onChange,
  fields = [],
  placeholder,
  allowEmpty = false,
  externalError = null,
  dataTestId,
}: ExpressionInputProps): ReactElement {
  const { t } = useTranslation();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);

  const trimmed = value.trim();
  const showValidation = trimmed.length > 0 || !allowEmpty;

  const liveResult = useMemo(() => {
    if (!showValidation) {
      return null;
    }
    return validateExpressionLive(value);
  }, [showValidation, value]);

  const insertFieldToken = (apiName: string): void => {
    const el = textareaRef.current;
    if (!el) {
      const separator = value.length > 0 && !/\s$/.test(value) ? " " : "";
      onChange(`${value}${separator}${apiName}`);
      return;
    }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const before = value.slice(0, start);
    const after = value.slice(end);
    const needsLeadingSpace = before.length > 0 && !/[\s(+\-*/<>=!&|?:,]$/.test(before);
    const inserted = `${needsLeadingSpace ? " " : ""}${apiName}`;
    const nextValue = `${before}${inserted}${after}`;
    onChange(nextValue);

    const nextCursor = before.length + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {liveResult?.ok === true && (
            <Badge
              variant="secondary"
              className="gap-1 text-xs"
              data-testid={dataTestId ? `${dataTestId}-valid` : undefined}
            >
              <CheckCircle2 className="h-3 w-3 text-emerald-600" aria-hidden="true" />
              <span>{t("builder.expression.validBadge")}</span>
            </Badge>
          )}
          {liveResult?.ok === false && (
            <Badge
              variant="outline"
              className="gap-1 border-destructive/50 bg-destructive/10 text-xs text-destructive"
              data-testid={dataTestId ? `${dataTestId}-invalid` : undefined}
            >
              <AlertCircle className="h-3 w-3" aria-hidden="true" />
              <span>{t("builder.expression.invalidBadge")}</span>
            </Badge>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => setCheatsheetOpen((prev) => !prev)}
          aria-expanded={cheatsheetOpen}
        >
          {cheatsheetOpen ? (
            <ChevronDown className="me-1 h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="me-1 h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{t("builder.expression.cheatsheetToggle")}</span>
        </Button>
      </div>

      <textarea
        ref={textareaRef}
        id={id}
        dir="ltr"
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        data-testid={dataTestId}
        className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm text-foreground shadow-xs placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />

      {liveResult?.ok === false && (
        <p className="text-xs text-destructive" role="alert">
          {liveResult.error}
        </p>
      )}
      {liveResult?.ok !== false && externalError && (
        <p className="text-xs text-destructive" role="alert">
          {externalError}
        </p>
      )}

      {fields.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{t("builder.expression.insertFieldHint")}</p>
          <div className="flex flex-wrap gap-1.5">
            {fields.map((f) => (
              <button
                key={f.apiName}
                type="button"
                title={f.label}
                dir="ltr"
                onClick={() => insertFieldToken(f.apiName)}
                className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs text-foreground transition-colors hover:bg-accent"
              >
                {f.apiName}
              </button>
            ))}
          </div>
        </div>
      )}

      {cheatsheetOpen && (
        <div
          dir="ltr"
          className="space-y-1 rounded-md border border-border bg-muted/40 p-2.5 text-xs text-muted-foreground"
        >
          <p className="font-medium text-foreground">{t("builder.expression.cheatsheetTitle")}</p>
          <p className="font-mono">{t("builder.expression.cheatsheetOperators")}</p>
          <p className="font-mono">{t("builder.expression.cheatsheetFunctions")}</p>
          <p className="font-mono">{t("builder.expression.cheatsheetLiterals")}</p>
        </div>
      )}
    </div>
  );
}
