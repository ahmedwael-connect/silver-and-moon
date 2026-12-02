import type { CatalogField, CatalogModel, DataRecord } from "@erp/shared";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactElement, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { getRecordDisplayLabel } from "@/features/records/display-field";
import {
  bucketRecordsByCalendarDay,
  buildCalendarMonthGrid,
  getCurrentUtcYearMonth,
  MAX_CALENDAR_PILLS_PER_DAY,
  shiftCalendarMonth,
} from "@/features/records/views-helpers";
import { cn } from "@/lib/utils";

export interface CalendarMonthViewProps {
  model: CatalogModel;
  records: readonly DataRecord[];
  dateFields: readonly CatalogField[];
  activeDateField: CatalogField;
  year: number;
  month: number; // 1-12
  companyCode: string;
  appApiName: string;
  onMonthChange: (year: number, month: number) => void;
  onDateFieldChange: (fieldApiName: string) => void;
}

export function CalendarMonthView({
  model,
  records,
  dateFields,
  activeDateField,
  year,
  month,
  companyCode,
  appApiName,
  onMonthChange,
  onDateFieldChange,
}: CalendarMonthViewProps): ReactElement {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-US";

  const monthHeading = useMemo(() => {
    return new Intl.DateTimeFormat(locale, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month - 1, 1)));
  }, [locale, year, month]);

  const weekdayHeaders = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    // 2024-01-07 is a Sunday in UTC
    return Array.from({ length: 7 }, (_, idx) => fmt.format(new Date(Date.UTC(2024, 0, 7 + idx))));
  }, [locale]);

  const gridCells = useMemo(() => buildCalendarMonthGrid(year, month), [year, month]);

  const weekRows = useMemo(() => {
    const rows: (typeof gridCells)[] = [];
    for (let i = 0; i < gridCells.length; i += 7) {
      rows.push(gridCells.slice(i, i + 7));
    }
    return rows;
  }, [gridCells]);

  const recordsByDay = useMemo(
    () => bucketRecordsByCalendarDay(records, activeDateField),
    [records, activeDateField],
  );

  const todayIso = useMemo(() => {
    const now = new Date();
    const y = String(now.getUTCFullYear()).padStart(4, "0");
    const m = String(now.getUTCMonth() + 1).padStart(2, "0");
    const d = String(now.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }, []);

  const prevMonth = shiftCalendarMonth(year, month, -1);
  const nextMonth = shiftCalendarMonth(year, month, 1);
  const currentUtc = getCurrentUtcYearMonth();

  return (
    <div className="space-y-3" data-testid="calendar-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t("views.prevMonth")}
            data-testid="calendar-prev-month"
            onClick={() => onMonthChange(prevMonth.year, prevMonth.month)}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="calendar-today"
            onClick={() => onMonthChange(currentUtc.year, currentUtc.month)}
          >
            {t("views.today")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t("views.nextMonth")}
            data-testid="calendar-next-month"
            onClick={() => onMonthChange(nextMonth.year, nextMonth.month)}
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <h2
            className="ms-2 text-base font-semibold text-foreground"
            data-testid="calendar-month-heading"
          >
            {monthHeading}
          </h2>
        </div>

        {dateFields.length > 1 && (
          <div className="flex items-center gap-2">
            <label
              htmlFor="calendar-date-field-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("views.dateFieldLabel")}
            </label>
            <select
              id="calendar-date-field-select"
              data-testid="calendar-date-field-select"
              value={activeDateField.apiName}
              onChange={(e) => onDateFieldChange(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {dateFields.map((df) => (
                <option key={df.apiName} value={df.apiName}>
                  {df.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div
        role="grid"
        aria-label={monthHeading}
        data-testid="calendar-grid"
        className="overflow-hidden rounded-md border border-border bg-card"
      >
        <div role="row" className="grid grid-cols-7 border-b border-border bg-muted/50">
          {weekdayHeaders.map((dayName, idx) => (
            <div
              key={idx}
              role="columnheader"
              className="px-2 py-2 text-center text-xs font-medium text-muted-foreground"
            >
              {dayName}
            </div>
          ))}
        </div>

        <div>
          {weekRows.map((week, weekIdx) => (
            <div key={weekIdx} role="row" className="grid grid-cols-7">
              {week.map((cell) => {
                const dayRecords = recordsByDay.get(cell.isoDate) ?? [];
                const visiblePills = dayRecords.slice(0, MAX_CALENDAR_PILLS_PER_DAY);
                const overflowCount = dayRecords.length - visiblePills.length;
                const isToday = cell.isoDate === todayIso;

                return (
                  <div
                    key={cell.isoDate}
                    role="gridcell"
                    data-testid={`calendar-day-${cell.isoDate}`}
                    className={cn(
                      "min-h-24 border-e border-b border-border p-1.5 [&:nth-child(7n)]:border-e-0",
                      weekIdx === weekRows.length - 1 && "border-b-0",
                      !cell.inCurrentMonth && "bg-muted/25",
                    )}
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <span
                        className={cn(
                          "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums",
                          isToday
                            ? "bg-primary text-primary-foreground"
                            : cell.inCurrentMonth
                              ? "text-foreground"
                              : "text-muted-foreground",
                        )}
                      >
                        {cell.dayOfMonth}
                      </span>
                    </div>

                    <div className="space-y-1">
                      {visiblePills.map((rec) => {
                        const label = getRecordDisplayLabel(rec, model);
                        return (
                          <Link
                            key={rec.id}
                            to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`}
                            data-testid={`calendar-pill-${rec.id}`}
                            title={label}
                            className="block truncate rounded bg-primary/10 px-1.5 py-0.5 text-start text-xs font-medium text-primary hover:bg-primary/20 focus:outline-none focus:ring-2 focus:ring-ring"
                          >
                            {label}
                          </Link>
                        );
                      })}
                      {overflowCount > 0 && (
                        <span
                          data-testid={`calendar-more-${cell.isoDate}`}
                          className="block px-1 text-start text-[11px] font-medium text-muted-foreground"
                        >
                          {t("views.moreCount", { count: overflowCount })}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
