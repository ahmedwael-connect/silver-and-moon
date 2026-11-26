const DECIMAL_STRING_REGEX = /^([+-])?(\d+)(?:\.(\d+))?$/;
const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function resolveIntlLocale(language?: string): string {
  return language?.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-US";
}

/**
 * Formats a decimal string with thousands separators on the integer portion
 * while keeping exact fractional digits and never converting to a JavaScript float.
 */
export function formatDecimalString(raw: string): string {
  const trimmed = raw.trim();
  const match = DECIMAL_STRING_REGEX.exec(trimmed);
  if (!match) {
    return raw;
  }

  const rawSign = match[1];
  const rawInt = match[2] ?? "0";
  const rawFrac = match[3];

  const strippedInt = rawInt.replace(/^0+(?=\d)/, "");
  const isAllZero = strippedInt === "0" && (rawFrac === undefined || /^0+$/.test(rawFrac));
  const sign = rawSign === "-" && !isAllZero ? "-" : "";

  const groupedInt = strippedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (rawFrac !== undefined && rawFrac.length > 0) {
    return `${sign}${groupedInt}.${rawFrac}`;
  }
  return `${sign}${groupedInt}`;
}

/**
 * Formats an integer number with thousands separators.
 */
export function formatIntegerNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Formats a calendar date string (YYYY-MM-DD) without timezone conversion,
 * preventing off-by-one-day shifts in any browser timezone.
 */
export function formatCalendarDate(yyyyMmDd: string, language?: string): string {
  const match = CALENDAR_DATE_REGEX.exec(yyyyMmDd.trim());
  if (!match) {
    return yyyyMmDd;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return yyyyMmDd;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return yyyyMmDd;
  }

  return new Intl.DateTimeFormat(resolveIntlLocale(language), {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(utcDate);
}

export interface FormattedDateTime {
  localText: string;
  utcTooltip: string;
}

/**
 * Formats a UTC ISO datetime string in the browser's local timezone (or an explicit
 * test timezone) and returns the canonical UTC ISO string for the tooltip.
 */
export function formatDateTime(
  isoUtc: string,
  timeZone?: string,
  language?: string,
): FormattedDateTime {
  const parsed = new Date(isoUtc);
  if (Number.isNaN(parsed.getTime())) {
    return { localText: isoUtc, utcTooltip: isoUtc };
  }

  const utcTooltip = parsed.toISOString();
  const localText = new Intl.DateTimeFormat(resolveIntlLocale(language), {
    ...(timeZone ? { timeZone } : {}),
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);

  return { localText, utcTooltip };
}

/**
 * Shortens a UUID or record ID to its first 8 characters for fallback display.
 */
export function shortenId(id: string): string {
  const trimmed = id.trim();
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}
