const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

interface CalendarParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

function parseCalendarDate(value: string): CalendarParts {
  const match = CALENDAR_DATE_REGEX.exec(value);
  if (!match) {
    throw new Error(`Invalid calendar date "${value}" (expected YYYY-MM-DD)`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${value}"`);
  }
  return { year, month, day };
}

function formatUtcDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in UTC without local timezone drift.
 */
export function calendarTodayUtc(nowIso?: string): string {
  if (nowIso !== undefined) {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(nowIso);
    if (match && CALENDAR_DATE_REGEX.test(match[1] ?? "")) {
      const parsed = new Date(nowIso);
      if (!Number.isNaN(parsed.getTime())) {
        return formatUtcDate(parsed);
      }
      parseCalendarDate(match[1] ?? "");
      return match[1] ?? "";
    }
    const parsed = new Date(nowIso);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid ISO timestamp "${nowIso}"`);
    }
    return formatUtcDate(parsed);
  }
  return formatUtcDate(new Date());
}

/**
 * Adds an integer number of calendar days to a `YYYY-MM-DD` string in pure UTC.
 */
export function calendarAddDays(dateStr: string, days: number): string {
  if (!Number.isInteger(days)) {
    throw new Error(`days must be an integer (got ${String(days)})`);
  }
  const { year, month, day } = parseCalendarDate(dateStr);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return formatUtcDate(result);
}

/**
 * Adds an integer number of calendar months to a `YYYY-MM-DD` string in pure UTC,
 * clamping the day to the last day of the target month (e.g. Jan 31 + 1m -> Feb 28/29).
 */
export function calendarAddMonths(dateStr: string, months: number): string {
  if (!Number.isInteger(months)) {
    throw new Error(`months must be an integer (got ${String(months)})`);
  }
  const { year, month, day } = parseCalendarDate(dateStr);
  const totalMonths = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = ((totalMonths % 12) + 12) % 12;
  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  const result = new Date(Date.UTC(targetYear, targetMonthIndex, clampedDay));
  return formatUtcDate(result);
}

/**
 * Returns the exact integer number of calendar days between `a` and `b` (`a - b`).
 */
export function calendarDiffDays(a: string, b: string): number {
  const partsA = parseCalendarDate(a);
  const partsB = parseCalendarDate(b);
  const utcA = Date.UTC(partsA.year, partsA.month - 1, partsA.day);
  const utcB = Date.UTC(partsB.year, partsB.month - 1, partsB.day);
  return Math.round((utcA - utcB) / MS_PER_DAY);
}
