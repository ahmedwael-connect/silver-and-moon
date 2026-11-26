export interface FormattedTimestamp {
  relative: string;
  exact: string;
}

const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const dtf = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "medium",
});

export function formatAdminTimestamp(
  iso: string | null,
  nowMs: number = Date.now(),
): FormattedTimestamp | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const exact = dtf.format(date);
  const diffSec = Math.round((date.getTime() - nowMs) / 1000);
  const absSec = Math.abs(diffSec);

  let relative: string;
  if (absSec < 60) {
    relative = rtf.format(diffSec, "second");
  } else if (absSec < 3600) {
    relative = rtf.format(Math.round(diffSec / 60), "minute");
  } else if (absSec < 86_400) {
    relative = rtf.format(Math.round(diffSec / 3600), "hour");
  } else if (absSec < 2_592_000) {
    relative = rtf.format(Math.round(diffSec / 86_400), "day");
  } else if (absSec < 31_536_000) {
    relative = rtf.format(Math.round(diffSec / 2_592_000), "month");
  } else {
    relative = rtf.format(Math.round(diffSec / 31_536_000), "year");
  }

  return { relative, exact };
}
