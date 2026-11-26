import { Languages } from "lucide-react";
import type { ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { type SupportedLanguage } from "@/lib/i18n";

export function LanguageSwitcher(): ReactElement {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language.startsWith("ar");
  const nextLanguage: SupportedLanguage = isArabic ? "en" : "ar";

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-testid="language-switcher"
      title={isArabic ? t("language.switchToEnglish") : t("language.switchToArabic")}
      onClick={() => {
        void i18n.changeLanguage(nextLanguage);
      }}
      className="gap-1.5 shrink-0"
    >
      <Languages className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{isArabic ? t("language.en") : t("language.ar")}</span>
    </Button>
  );
}
