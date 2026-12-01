import { ERROR_CODES, getNextCronRun, JOB_STATUSES, validateCronExpression } from "@erp/shared";
import { describe, expect, it } from "vitest";
import { SCRIPT_STARTER_TEMPLATES } from "@/features/builder/scripts/script-editor-helpers";
import {
  canCancelJob,
  canRetryJob,
  formatJobDuration,
  JOB_STATUS_BADGE_VARIANT,
  validateScheduleFormInput,
} from "@/features/settings/jobs-helpers";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function collectPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{[^}]+\}\}/g);
  return matches ? [...matches].sort() : [];
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = v;
    } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    }
  }
  return out;
}

describe("M7.5d Web Unit Gate (V73-V76)", () => {
  it("V73: validateCronExpression & getNextCronRun work in UTC under TZ=Pacific/Auckland", () => {
    expect(validateCronExpression("0 12 * * 1-5")).toEqual({ ok: true });
    expect(validateCronExpression("99 * * * *").ok).toBe(false);

    const next = getNextCronRun("30 14 * * *", new Date("2026-06-15T14:29:00.000Z"));
    expect(next.toISOString()).toBe("2026-06-15T14:30:00.000Z");

    const rolled = getNextCronRun("30 14 * * *", new Date("2026-06-15T14:30:00.000Z"));
    expect(rolled.toISOString()).toBe("2026-06-16T14:30:00.000Z");
  });

  it("V74: jobs-helpers formatJobDuration, canRetryJob, canCancelJob, and JOB_STATUS_BADGE_VARIANT", () => {
    for (const status of JOB_STATUSES) {
      expect(JOB_STATUS_BADGE_VARIANT[status]).toBeDefined();
    }

    expect(canRetryJob("failed")).toBe(true);
    expect(canRetryJob("cancelled")).toBe(true);
    expect(canRetryJob("pending")).toBe(false);
    expect(canRetryJob("running")).toBe(false);
    expect(canRetryJob("completed")).toBe(false);

    expect(canCancelJob("pending")).toBe(true);
    expect(canCancelJob("running")).toBe(false);
    expect(canCancelJob("completed")).toBe(false);
    expect(canCancelJob("failed")).toBe(false);

    expect(formatJobDuration("2026-06-15T10:00:00.000Z", null)).toBeNull();
    expect(formatJobDuration("2026-06-15T10:00:00.000Z", "2026-06-15T10:00:00.450Z")).toBe("450ms");
    expect(formatJobDuration("2026-06-15T10:00:00.000Z", "2026-06-15T10:00:02.500Z")).toBe("2.5s");
  });

  it("V75: SCRIPT_STARTER_TEMPLATES includes scheduled and validateScheduleFormInput validates cron/script/payload", () => {
    expect(SCRIPT_STARTER_TEMPLATES.scheduled).toContain("ctx.payload");

    const badCron = validateScheduleFormInput({
      isEdit: false,
      appId: "app_1",
      scriptId: "scr_1",
      name: "nightly_job",
      label: "Nightly",
      cronExpr: "bad cron",
      maxAttempts: 3,
      payloadRaw: "{}",
    });
    expect(badCron).toEqual({
      ok: false,
      field: "cronExpr",
      errorKey: "builder.schedules.errors.invalidCron",
    });

    const badPayload = validateScheduleFormInput({
      isEdit: false,
      appId: "app_1",
      scriptId: "scr_1",
      name: "nightly_job",
      label: "Nightly",
      cronExpr: "0 * * * *",
      maxAttempts: 3,
      payloadRaw: "[1, 2]",
    });
    expect(badPayload).toEqual({
      ok: false,
      field: "payload",
      errorKey: "builder.schedules.errors.payloadObject",
    });

    const valid = validateScheduleFormInput({
      isEdit: false,
      appId: "app_1",
      scriptId: "scr_1",
      name: "nightly_job",
      label: "Nightly",
      cronExpr: "0 * * * *",
      maxAttempts: 3,
      payloadRaw: '{"mode":"full"}',
    });
    expect(valid).toEqual({ ok: true, payload: { mode: "full" } });
  });

  it("V76: en.json and ar.json include all M7.5d keys & errors.* codes with 100% placeholder parity", () => {
    const flatEn = flattenKeys(en as unknown as Record<string, unknown>);
    const flatAr = flattenKeys(ar as unknown as Record<string, unknown>);

    for (const code of ERROR_CODES) {
      expect(flatEn[`errors.${code}`]).toBeTruthy();
      expect(flatAr[`errors.${code}`]).toBeTruthy();
    }

    const enKeys = Object.keys(flatEn).sort();
    const arKeys = Object.keys(flatAr).sort();
    expect(arKeys).toEqual(enKeys);

    for (const key of enKeys) {
      expect(collectPlaceholders(flatAr[key] ?? "")).toEqual(
        collectPlaceholders(flatEn[key] ?? ""),
      );
    }
  });
});
