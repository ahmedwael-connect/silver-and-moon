import type { DecorationTone, RowDecorationRule } from "@erp/shared";
import { cn } from "@/lib/utils";

const TONE_CLASSES: Record<DecorationTone, string> = {
  danger:
    "bg-red-50/80 text-red-900 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-900/60",
  warning:
    "bg-amber-50/80 text-amber-950 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-900/60",
  success:
    "bg-emerald-50/80 text-emerald-950 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-900/60",
  info: "bg-sky-50/80 text-sky-950 border-sky-200 dark:bg-sky-950/40 dark:text-sky-200 dark:border-sky-900/60",
  muted:
    "bg-muted/60 text-muted-foreground border-border/70 dark:bg-muted/40 dark:text-muted-foreground",
};

export const DECORATION_TONE_SWATCH_CLASS: Record<DecorationTone, string> = {
  danger: "bg-red-500 dark:bg-red-400",
  warning: "bg-amber-500 dark:bg-amber-400",
  success: "bg-emerald-500 dark:bg-emerald-400",
  info: "bg-sky-500 dark:bg-sky-400",
  muted: "bg-muted-foreground",
};

/**
 * Returns WCAG-accessible light/dark Tailwind classes for a matched row or card
 * decoration rule, including optional bold and strikethrough modifiers.
 */
export function getDecorationClassName(rule: RowDecorationRule | null | undefined): string {
  if (!rule) {
    return "";
  }
  return cn(
    TONE_CLASSES[rule.tone],
    rule.bold && "font-semibold",
    rule.strikethrough && "line-through",
  );
}
