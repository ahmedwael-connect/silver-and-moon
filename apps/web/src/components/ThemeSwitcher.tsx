import { Monitor, Moon, Sun } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { applyTheme, getStoredTheme, setStoredTheme, type ThemeMode } from "@/lib/theme";

export function ThemeSwitcher(): ReactElement {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ThemeMode>(() => getStoredTheme());

  useEffect(() => {
    applyTheme(mode);
    if (
      mode !== "system" ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = (): void => {
      applyTheme("system");
    };
    mq.addEventListener("change", listener);
    return () => {
      mq.removeEventListener("change", listener);
    };
  }, [mode]);

  const selectMode = (next: ThemeMode): void => {
    setStoredTheme(next);
    setMode(next);
    applyTheme(next);
  };

  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="theme-switcher"
          aria-label={t("theme.label")}
          title={t("theme.label")}
          className="shrink-0 gap-1.5"
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sr-only">{t(`theme.${mode}`)}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem data-testid="theme-option-light" onSelect={() => selectMode("light")}>
          <Sun className="me-2 h-4 w-4" aria-hidden="true" />
          <span>{t("theme.light")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="theme-option-dark" onSelect={() => selectMode("dark")}>
          <Moon className="me-2 h-4 w-4" aria-hidden="true" />
          <span>{t("theme.dark")}</span>
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="theme-option-system" onSelect={() => selectMode("system")}>
          <Monitor className="me-2 h-4 w-4" aria-hidden="true" />
          <span>{t("theme.system")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
