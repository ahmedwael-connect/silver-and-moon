export interface FormattedTimestamp {
  relative: string;
  exact: string;
}

const formatters = {
  en: {
    rtf: new Intl.RelativeTimeFormat("en", { numeric: "auto" }),
    dtf: new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "medium" }),
  },
  ar: {
    rtf: new Intl.RelativeTimeFormat("ar-EG-u-nu-latn", { numeric: "auto" }),
    dtf: new Intl.DateTimeFormat("ar-EG-u-nu-latn", {
      dateStyle: "medium",
      timeStyle: "medium",
    }),
  },
};

export function formatAdminTimestamp(
  iso: string | null,
  nowMs: number = Date.now(),
  language?: string,
): FormattedTimestamp | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  const { rtf, dtf } = language?.startsWith("ar") ? formatters.ar : formatters.en;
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
