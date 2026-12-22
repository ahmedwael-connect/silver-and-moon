import type { SelectOptionColor } from "@erp/shared";

/**
 * Maps semantic select option colors to Tailwind classes that pass WCAG AA
 * contrast in both light and dark modes.
 */
export const SELECT_COLOR_BADGE_CLASSES: Record<SelectOptionColor, string> = {
  default: "border-primary/30 bg-primary/10 text-primary",
  secondary: "border-border bg-secondary text-secondary-foreground",
  success:
    "border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-950/50 dark:text-emerald-200",
  warning:
    "border-amber-600/30 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200",
  info: "border-sky-600/30 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-950/50 dark:text-sky-200",
  destructive:
    "border-red-600/30 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-200",
};

export const SELECT_COLOR_PILL_ACTIVE_CLASSES: Record<SelectOptionColor, string> = {
  default: "border-primary bg-primary text-primary-foreground",
  secondary: "border-secondary-foreground/30 bg-secondary text-secondary-foreground",
  success: "border-emerald-700 bg-emerald-700 text-white dark:bg-emerald-600",
  warning: "border-amber-600 bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950",
  info: "border-sky-700 bg-sky-700 text-white dark:bg-sky-600",
  destructive: "border-red-700 bg-red-700 text-white dark:bg-red-600",
};

export const SELECT_COLOR_DOT_CLASSES: Record<SelectOptionColor, string> = {
  default: "bg-primary",
  secondary: "bg-muted-foreground",
  success: "bg-emerald-600 dark:bg-emerald-400",
  warning: "bg-amber-500 dark:bg-amber-400",
  info: "bg-sky-600 dark:bg-sky-400",
  destructive: "bg-red-600 dark:bg-red-400",
};

export function getSelectOptionColorClass(
  color: SelectOptionColor | undefined,
  kind: "badge" | "pillActive" = "badge",
): string {
  const key = color ?? "secondary";
  return kind === "pillActive"
    ? SELECT_COLOR_PILL_ACTIVE_CLASSES[key]
    : SELECT_COLOR_BADGE_CLASSES[key];
}

export function getSelectOptionDotClass(color: SelectOptionColor | undefined): string {
  return SELECT_COLOR_DOT_CLASSES[color ?? "default"];
}

export function getCurrencySymbol(code: string | undefined, fallback: string): string {
  if (!code) return fallback;
  const upper = code.trim().toUpperCase();
  const known: Record<string, string> = {
    USD: "$",
    EUR: "€",
    GBP: "£",
    EGP: "E£",
    SAR: "SAR",
    AED: "AED",
    JPY: "¥",
    CNY: "¥",
    INR: "₹",
  };
  return known[upper] ?? upper;
}
