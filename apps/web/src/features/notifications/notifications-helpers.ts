import {
  isSafeRelativeAppPath,
  SendTestEmailInputSchema,
  type NotificationVariant,
  type SendTestEmailInput,
} from "@erp/shared";

export function formatUnreadBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) {
    return null;
  }
  if (count > 99) {
    return "99+";
  }
  return String(Math.floor(count));
}

export function getSafeNotificationLink(linkPath: string | null | undefined): string | null {
  if (typeof linkPath !== "string" || linkPath.length === 0) {
    return null;
  }
  return isSafeRelativeAppPath(linkPath) ? linkPath : null;
}

export const NOTIFICATION_VARIANT_DOT_CLASSES: Record<NotificationVariant, string> = {
  info: "bg-sky-500",
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  error: "bg-destructive",
};

export function validateTestEmailForm(input: {
  to: string;
  subject?: string;
  text?: string;
}): { ok: true; data: SendTestEmailInput } | { ok: false; field: "to" | "subject" | "text" } {
  const normalized: Record<string, string> = { to: input.to.trim() };
  if (input.subject !== undefined && input.subject.trim().length > 0) {
    normalized.subject = input.subject.trim();
  }
  if (input.text !== undefined && input.text.trim().length > 0) {
    normalized.text = input.text.trim();
  }
  const parsed = SendTestEmailInputSchema.safeParse(normalized);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  const firstPath = parsed.error.issues[0]?.path[0];
  if (firstPath === "subject" || firstPath === "text") {
    return { ok: false, field: firstPath };
  }
  return { ok: false, field: "to" };
}
