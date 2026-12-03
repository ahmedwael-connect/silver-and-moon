import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

export const JOB_STATUSES = ["pending", "running", "completed", "failed", "cancelled"] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export const JobStatusSchema = z.enum(JOB_STATUSES);

export const JOB_KINDS = ["script", "scheduled_script", "email", "webhook"] as const;

export type JobKind = (typeof JOB_KINDS)[number];

export const JobKindSchema = z.enum(JOB_KINDS);

interface CronFieldSpec {
  readonly isWildcard: boolean;
  readonly values: ReadonlySet<number>;
}

interface ParsedCron {
  readonly minute: CronFieldSpec;
  readonly hour: CronFieldSpec;
  readonly dayOfMonth: CronFieldSpec;
  readonly month: CronFieldSpec;
  readonly dayOfWeek: CronFieldSpec;
}

const CRON_FIELD_RANGES: ReadonlyArray<{ name: string; min: number; max: number }> = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "dayOfMonth", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "dayOfWeek", min: 0, max: 6 },
];

const parsePositiveInt = (raw: string): number | null => {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
};

const parseCronField = (
  token: string,
  fieldName: string,
  min: number,
  max: number,
): { ok: true; spec: CronFieldSpec } | { ok: false; error: string } => {
  if (token.length === 0) {
    return { ok: false, error: `Empty ${fieldName} field` };
  }
  const trimmed = token.trim();
  if (trimmed === "*") {
    const values = new Set<number>();
    for (let i = min; i <= max; i += 1) values.add(i);
    return { ok: true, spec: { isWildcard: true, values } };
  }

  const values = new Set<number>();
  const parts = trimmed.split(",");
  for (const part of parts) {
    if (part.length === 0) {
      return { ok: false, error: `Invalid ${fieldName} list segment in "${token}"` };
    }

    const slashParts = part.split("/");
    if (slashParts.length > 2) {
      return { ok: false, error: `Invalid ${fieldName} step syntax "${part}"` };
    }

    const rangePart = slashParts[0] ?? "";
    const stepPart = slashParts[1];
    let step = 1;
    if (stepPart !== undefined) {
      const parsedStep = parsePositiveInt(stepPart);
      if (parsedStep === null || parsedStep < 1) {
        return { ok: false, error: `Invalid ${fieldName} step "${stepPart}"` };
      }
      step = parsedStep;
    }

    let rangeStart: number;
    let rangeEnd: number;

    if (rangePart === "*") {
      rangeStart = min;
      rangeEnd = max;
    } else if (rangePart.includes("-")) {
      const bounds = rangePart.split("-");
      if (bounds.length !== 2) {
        return { ok: false, error: `Invalid ${fieldName} range "${rangePart}"` };
      }
      const startVal = parsePositiveInt(bounds[0] ?? "");
      const endVal = parsePositiveInt(bounds[1] ?? "");
      if (
        startVal === null ||
        endVal === null ||
        startVal < min ||
        endVal > max ||
        startVal > endVal
      ) {
        return {
          ok: false,
          error: `${fieldName} range "${rangePart}" out of bounds (${min}-${max})`,
        };
      }
      rangeStart = startVal;
      rangeEnd = endVal;
    } else {
      if (stepPart !== undefined) {
        return {
          ok: false,
          error: `Step "${part}" in ${fieldName} requires "*" or a range`,
        };
      }
      const single = parsePositiveInt(rangePart);
      if (single === null || single < min || single > max) {
        return {
          ok: false,
          error: `${fieldName} value "${rangePart}" out of bounds (${min}-${max})`,
        };
      }
      rangeStart = single;
      rangeEnd = single;
    }

    for (let v = rangeStart; v <= rangeEnd; v += step) {
      values.add(v);
    }
  }

  if (values.size === 0) {
    return { ok: false, error: `No valid values in ${fieldName} field "${token}"` };
  }

  return { ok: true, spec: { isWildcard: false, values } };
};

const parseCronExpression = (
  expr: string,
): { ok: true; parsed: ParsedCron } | { ok: false; error: string } => {
  const fields = expr.trim().split(/\s+/);
  if (fields.length !== 5) {
    return {
      ok: false,
      error: `Cron expression must have exactly 5 fields (minute hour dayOfMonth month dayOfWeek), got ${fields.length}`,
    };
  }

  const specs: CronFieldSpec[] = [];
  for (let i = 0; i < 5; i += 1) {
    const range = CRON_FIELD_RANGES[i];
    const token = fields[i];
    if (!range || token === undefined) {
      return { ok: false, error: "Invalid cron expression" };
    }
    const res = parseCronField(token, range.name, range.min, range.max);
    if (!res.ok) return res;
    specs.push(res.spec);
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = specs;
  if (!minute || !hour || !dayOfMonth || !month || !dayOfWeek) {
    return { ok: false, error: "Invalid cron expression" };
  }

  return {
    ok: true,
    parsed: { minute, hour, dayOfMonth, month, dayOfWeek },
  };
};

export const validateCronExpression = (
  expr: string,
): { ok: true } | { ok: false; error: string } => {
  const res = parseCronExpression(expr);
  return res.ok ? { ok: true } : { ok: false, error: res.error };
};

const matchesCronDay = (
  parsed: ParsedCron,
  utcDayOfMonth: number,
  utcDayOfWeek: number,
): boolean => {
  const domMatch = parsed.dayOfMonth.values.has(utcDayOfMonth);
  const dowMatch = parsed.dayOfWeek.values.has(utcDayOfWeek);
  if (!parsed.dayOfMonth.isWildcard && !parsed.dayOfWeek.isWildcard) {
    return domMatch || dowMatch;
  }
  return domMatch && dowMatch;
};

const daysInUtcMonth = (year: number, month1Based: number): number =>
  new Date(Date.UTC(year, month1Based, 0)).getUTCDate();

/**
 * Computes the next UTC run time strictly after `afterDateUtc` at 1-minute granularity.
 * Searches up to 4 years ahead to safely handle leap years while rejecting impossible dates (e.g. Feb 30).
 */
export const getNextCronRun = (expr: string, afterDateUtc: Date = new Date()): Date => {
  const res = parseCronExpression(expr);
  if (!res.ok) {
    throw new Error(`Invalid cron expression "${expr}": ${res.error}`);
  }
  const { parsed } = res;

  // Start at the next whole UTC minute strictly after afterDateUtc
  const cursor = new Date(
    Date.UTC(
      afterDateUtc.getUTCFullYear(),
      afterDateUtc.getUTCMonth(),
      afterDateUtc.getUTCDate(),
      afterDateUtc.getUTCHours(),
      afterDateUtc.getUTCMinutes() + 1,
      0,
      0,
    ),
  );

  const maxYear = cursor.getUTCFullYear() + 4;

  while (cursor.getUTCFullYear() <= maxYear) {
    const month = cursor.getUTCMonth() + 1;
    if (!parsed.month.values.has(month)) {
      cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const dom = cursor.getUTCDate();
    const dow = cursor.getUTCDay();
    if (!matchesCronDay(parsed, dom, dow)) {
      const dim = daysInUtcMonth(cursor.getUTCFullYear(), month);
      if (dom < dim) {
        cursor.setUTCDate(dom + 1);
      } else {
        cursor.setUTCMonth(cursor.getUTCMonth() + 1, 1);
      }
      cursor.setUTCHours(0, 0, 0, 0);
      continue;
    }

    const hour = cursor.getUTCHours();
    if (!parsed.hour.values.has(hour)) {
      cursor.setUTCHours(hour + 1, 0, 0, 0);
      continue;
    }

    const minute = cursor.getUTCMinutes();
    if (!parsed.minute.values.has(minute)) {
      cursor.setUTCMinutes(minute + 1, 0, 0);
      continue;
    }

    return cursor;
  }

  throw new Error(`No matching UTC run time found within 4 years for cron "${expr}"`);
};

export const ScheduledJobDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  scriptId: z.string().min(1),
  scriptName: z.string().optional(),
  name: ApiNameSchema,
  label: z.string().min(1),
  cronExpr: z.string().min(1),
  companyId: z.string().uuid().nullable(),
  payload: z.record(z.string(), z.unknown()),
  maxAttempts: z.number().int().min(1),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  lastRunAt: z.string().nullable(),
  nextRunAt: z.string(),
  revision: z.number().int().min(1),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ScheduledJobDto = z.infer<typeof ScheduledJobDtoSchema>;

export const CreateScheduledJobInputSchema = z.object({
  appId: z.string().min(1),
  scriptId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  cronExpr: z
    .string()
    .trim()
    .min(1)
    .refine((val) => validateCronExpression(val).ok, {
      message: "Invalid 5-field UTC cron expression",
    }),
  companyId: z.string().uuid().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  maxAttempts: z.number().int().min(1).max(20).default(3),
  enabled: z.boolean().default(true),
});

export type CreateScheduledJobInput = z.infer<typeof CreateScheduledJobInputSchema>;

export const UpdateScheduledJobInputSchema = z.object({
  baseRevision: z.number().int().min(1),
  scriptId: z.string().min(1).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  cronExpr: z
    .string()
    .trim()
    .min(1)
    .refine((val) => validateCronExpression(val).ok, {
      message: "Invalid 5-field UTC cron expression",
    })
    .optional(),
  companyId: z.string().uuid().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  maxAttempts: z.number().int().min(1).max(20).optional(),
  enabled: z.boolean().optional(),
});

export type UpdateScheduledJobInput = z.infer<typeof UpdateScheduledJobInputSchema>;

export const ScheduledJobListResponseSchema = z.object({
  data: z.array(ScheduledJobDtoSchema),
});

export type ScheduledJobListResponse = z.infer<typeof ScheduledJobListResponseSchema>;

export const JobDtoSchema = z.object({
  id: z.string().uuid(),
  kind: JobKindSchema,
  appId: z.string().min(1),
  scriptId: z.string().min(1).nullable(),
  scriptName: z.string().nullable().optional(),
  scheduledJobId: z.string().min(1).nullable(),
  companyId: z.string().uuid().nullable(),
  actorId: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  dedupeKey: z.string().nullable(),
  status: JobStatusSchema,
  attempts: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  runAt: z.string(),
  lockedAt: z.string().nullable(),
  lockedBy: z.string().nullable(),
  completedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  result: z.unknown().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type JobDto = z.infer<typeof JobDtoSchema>;

export const JobListResponseSchema = z.object({
  data: z.array(JobDtoSchema),
  page: z.object({
    limit: z.number().int().min(1),
    offset: z.number().int().min(0),
    hasMore: z.boolean(),
    total: z.number().int().min(0).optional(),
  }),
});

export type JobListResponse = z.infer<typeof JobListResponseSchema>;
