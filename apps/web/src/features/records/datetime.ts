const LOCAL_DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function getLocalComponents(d: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    hour: d.getHours(),
    minute: d.getMinutes(),
    second: d.getSeconds(),
  };
}

function matchesComponents(
  d: Date,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): boolean {
  return (
    d.getFullYear() === year &&
    d.getMonth() + 1 === month &&
    d.getDate() === day &&
    d.getHours() === hour &&
    d.getMinutes() === minute &&
    d.getSeconds() === second
  );
}

/**
 * Converts a UTC ISO 8601 string into `YYYY-MM-DDTHH:mm:ss` in the browser's local timezone
 * for `<input type="datetime-local" step="1">`, dropping milliseconds.
 */
export function utcIsoToLocalInput(isoUtc: string): string {
  if (!isoUtc) {
    return "";
  }
  const d = new Date(isoUtc);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  const c = getLocalComponents(d);
  return `${c.year}-${pad2(c.month)}-${pad2(c.day)}T${pad2(c.hour)}:${pad2(c.minute)}:${pad2(c.second)}`;
}

export type LocalDatetimeResult =
  { ok: true; value: string } | { ok: false; code: "INVALID_DATETIME" | "NONEXISTENT_LOCAL_TIME" };

/**
 * Converts a local `YYYY-MM-DDTHH:mm[:ss]` value into a UTC ISO string.
 * - Detects DST spring-forward nonexistent local times via round-trip component check.
 * - Resolves ambiguous DST fall-back repeated hours deterministically to the FIRST occurrence
 *   (earlier UTC instant) by checking one hour prior.
 */
export function localInputToUtcIso(localStr: string): LocalDatetimeResult {
  const trimmed = localStr.trim();
  const match = LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (!match) {
    return { ok: false, code: "INVALID_DATETIME" };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return { ok: false, code: "INVALID_DATETIME" };
  }

  // Check calendar validity in UTC first (catches e.g. Feb 30 before local Date rollover)
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() + 1 !== month ||
    utcCheck.getUTCDate() !== day
  ) {
    return { ok: false, code: "INVALID_DATETIME" };
  }

  const candidate = new Date(year, month - 1, day, hour, minute, second, 0);
  if (!matchesComponents(candidate, year, month, day, hour, minute, second)) {
    return { ok: false, code: "NONEXISTENT_LOCAL_TIME" };
  }

  // Ambiguous DST fall-back check: if 1 hour earlier yields the exact same local wall-clock time,
  // choose that earlier UTC instant (first occurrence).
  const oneHourEarlier = new Date(candidate.getTime() - 3_600_000);
  if (matchesComponents(oneHourEarlier, year, month, day, hour, minute, second)) {
    return { ok: true, value: oneHourEarlier.toISOString() };
  }

  return { ok: true, value: candidate.toISOString() };
}
