import { ApiNameSchema, type JobStatus, validateCronExpression } from "@erp/shared";

export const JOB_STATUS_BADGE_VARIANT: Record<JobStatus, "default" | "secondary" | "outline"> = {
  pending: "secondary",
  running: "default",
  completed: "outline",
  failed: "outline",
  cancelled: "secondary",
};

export function canRetryJob(status: JobStatus): boolean {
  return status === "failed" || status === "cancelled";
}

export function canCancelJob(status: JobStatus): boolean {
  return status === "pending";
}

export function formatJobAttempts(attempts: number, maxAttempts: number): string {
  return `${attempts} / ${maxAttempts}`;
}

export function formatJobDuration(createdAt: string, completedAt: string | null): string | null {
  if (!completedAt) return null;
  const startMs = Date.parse(createdAt);
  const endMs = Date.parse(completedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return null;
  }
  const diffMs = endMs - startMs;
  if (diffMs < 1000) {
    return `${diffMs}ms`;
  }
  return `${(diffMs / 1000).toFixed(1)}s`;
}

export interface ScheduleFormValidationResult {
  ok: true;
  payload: Record<string, unknown>;
}

export interface ScheduleFormValidationError {
  ok: false;
  field: "appId" | "scriptId" | "name" | "label" | "cronExpr" | "maxAttempts" | "payload";
  errorKey: string;
}

export function validateScheduleFormInput(input: {
  isEdit: boolean;
  appId: string;
  scriptId: string;
  name: string;
  label: string;
  cronExpr: string;
  maxAttempts: number;
  payloadRaw: string;
}): ScheduleFormValidationResult | ScheduleFormValidationError {
  if (!input.isEdit && !input.appId.trim()) {
    return { ok: false, field: "appId", errorKey: "builder.schedules.errors.appRequired" };
  }
  if (!input.scriptId.trim()) {
    return { ok: false, field: "scriptId", errorKey: "builder.schedules.errors.scriptRequired" };
  }
  if (!input.isEdit && !ApiNameSchema.safeParse(input.name.trim()).success) {
    return { ok: false, field: "name", errorKey: "builder.schedules.errors.invalidName" };
  }
  if (!input.label.trim()) {
    return { ok: false, field: "label", errorKey: "builder.schedules.errors.labelRequired" };
  }
  if (!validateCronExpression(input.cronExpr.trim()).ok) {
    return { ok: false, field: "cronExpr", errorKey: "builder.schedules.errors.invalidCron" };
  }
  if (!Number.isInteger(input.maxAttempts) || input.maxAttempts < 1 || input.maxAttempts > 20) {
    return {
      ok: false,
      field: "maxAttempts",
      errorKey: "builder.schedules.errors.invalidAttempts",
    };
  }

  const trimmedPayload = input.payloadRaw.trim();
  if (!trimmedPayload) {
    return { ok: true, payload: {} };
  }
  try {
    const parsed: unknown = JSON.parse(trimmedPayload);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return { ok: false, field: "payload", errorKey: "builder.schedules.errors.payloadObject" };
    }
    return { ok: true, payload: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, field: "payload", errorKey: "builder.schedules.errors.payloadJson" };
  }
}
