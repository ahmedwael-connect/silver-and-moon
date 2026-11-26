import { Check, Copy, Eye, EyeOff, Sparkles } from "lucide-react";
import { type ReactElement, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { generateSecurePassword } from "./password-generator";

export interface PasswordInputWithGeneratorProps {
  id?: string;
  label: string;
  value: string;
  email?: string;
  onChange: (value: string, wasGenerated: boolean) => void;
  wasGenerated: boolean;
  disabled?: boolean;
  error?: string;
  autoComplete?: string;
}

export function PasswordInputWithGenerator({
  id,
  label,
  value,
  email,
  onChange,
  wasGenerated,
  disabled = false,
  error,
  autoComplete = "new-password",
}: PasswordInputWithGeneratorProps): ReactElement {
  const { t } = useTranslation();
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);

  function handleGenerate(): void {
    const next = generateSecurePassword(email ? { email } : {});
    onChange(next, true);
    setRevealed(true);
    setCopied(false);
  }

  async function handleCopy(): Promise<void> {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard API may be unavailable in restricted contexts; value remains selectable.
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={inputId}>{label}</Label>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={handleGenerate}
            data-testid="generate-password-btn"
          >
            <Sparkles className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("settings.users.create.generatePassword")}</span>
          </Button>
          {value.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => void handleCopy()}
              data-testid="copy-password-btn"
            >
              {copied ? (
                <>
                  <Check className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("settings.users.create.copiedPassword")}</span>
                </>
              ) : (
                <>
                  <Copy className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("settings.users.create.copyPassword")}</span>
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      <div className="relative flex items-center">
        <Input
          id={inputId}
          type={revealed ? "text" : "password"}
          value={value}
          disabled={disabled}
          autoComplete={autoComplete}
          className="pe-10 font-mono"
          onChange={(e) => {
            onChange(e.target.value, false);
            setCopied(false);
          }}
          aria-invalid={error ? true : undefined}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          className="absolute end-1 h-7 w-7"
          aria-label={
            revealed
              ? t("settings.users.create.hidePassword")
              : t("settings.users.create.showPassword")
          }
          onClick={() => setRevealed((prev) => !prev)}
        >
          {revealed ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">{t("settings.users.create.passwordHelp")}</p>

      {wasGenerated && value.length > 0 && (
        <p
          role="status"
          className="rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-foreground"
        >
          {t("settings.users.create.generatedNotice")}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
