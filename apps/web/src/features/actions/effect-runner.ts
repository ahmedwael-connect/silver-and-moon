import {
  evaluateExpression,
  type ExpressionResult,
  isSafeRelativeAppPath,
  type UiEffect,
} from "@erp/shared";

export function isSafeRelativePath(path: string): boolean {
  return isSafeRelativeAppPath(path);
}

function isVisibilityTruthy(value: ExpressionResult): boolean {
  if (value === null) return false;
  if (typeof value === "boolean") return value;
  if (value === "" || value === "0") return false;
  return true;
}

function coerceFormValues(values: Record<string, string>): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(values)) {
    if (raw === "") {
      record[key] = null;
    } else if (raw === "true") {
      record[key] = true;
    } else if (raw === "false") {
      record[key] = false;
    } else {
      record[key] = raw;
    }
  }
  return record;
}

export function evaluateActionVisibility(
  visibilityExpr: string | null | undefined,
  values: Record<string, string>,
): boolean {
  if (!visibilityExpr || visibilityExpr.trim().length === 0) {
    return true;
  }
  try {
    const result = evaluateExpression(visibilityExpr, coerceFormValues(values));
    return isVisibilityTruthy(result);
  } catch {
    // Partial typing or missing fields must never hide or break action buttons unexpectedly.
    return true;
  }
}

export interface EffectRunnerHandlers {
  navigate: (path: string) => void;
  toast: (message: string, variant?: "info" | "success" | "warning" | "error") => void;
  onRefresh?: () => void | Promise<void>;
  onHighlightField?: (field: string, message?: string) => void;
  onConfirm?: (title: string, message: string) => void;
  onOpenWizard?: (wizard: string, initialValues?: Record<string, unknown>) => void;
}

export async function executeUiEffects(
  effects: readonly UiEffect[],
  handlers: EffectRunnerHandlers,
): Promise<void> {
  for (const effect of effects) {
    switch (effect.type) {
      case "toast":
        handlers.toast(effect.message, effect.variant);
        break;
      case "navigate":
        if (isSafeRelativePath(effect.path)) {
          handlers.navigate(effect.path);
        }
        break;
      case "refresh":
        if (handlers.onRefresh) {
          await handlers.onRefresh();
        }
        break;
      case "highlightField":
        if (handlers.onHighlightField) {
          handlers.onHighlightField(effect.field, effect.message);
        }
        break;
      case "confirm":
        if (handlers.onConfirm) {
          handlers.onConfirm(effect.title, effect.message);
        }
        break;
      case "openWizard":
        if (handlers.onOpenWizard) {
          handlers.onOpenWizard(effect.wizard, effect.initialValues);
        }
        break;
    }
  }
}
