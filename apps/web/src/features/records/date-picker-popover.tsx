import type { TFunction } from "i18next";
import { Calendar, ChevronLeft, ChevronRight, X } from "lucide-react";
import { type ReactElement, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { localInputToUtcIso } from "./datetime";

interface DatePopoverProps {
  id: string;
  fieldApiName: string;
  value: string;
  onChange: (nextValue: string) => void;
  onBlur: () => void;
  disabled: boolean;
  hasError: boolean;
  ariaDescribedBy?: string;
  mode: "date" | "datetime";
  t: TFunction;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatDateTimeLocal(date: Date): string {
  return `${formatDateYmd(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

function parseYmd(raw: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month: month - 1, day };
}

function getMonthGrid(year: number, month: number): Array<number | null> {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < firstDay; i += 1) {
    cells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push(d);
  }
  return cells;
}

const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export function DatePickerPopoverField({
  id,
  fieldApiName,
  value,
  onChange,
  onBlur,
  disabled,
  hasError,
  ariaDescribedBy,
  mode,
  t,
}: DatePopoverProps): ReactElement {
  const { i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const parsed = parseYmd(value);
  const now = new Date();
  const [viewYear, setViewYear] = useState(parsed?.year ?? now.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsed?.month ?? now.getMonth());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (ev: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const utcResult = mode === "datetime" && value ? localInputToUtcIso(value) : null;
  const utcTooltip = utcResult?.ok ? utcResult.value : undefined;

  const grid = getMonthGrid(viewYear, viewMonth);
  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleDateString(i18n.language, {
    month: "long",
    year: "numeric",
  });

  const selectDay = (day: number): void => {
    const selectedDate = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`;
    if (mode === "datetime") {
      const timePart = value.includes("T") ? value.slice(11) : "09:00:00";
      onChange(`${selectedDate}T${timePart}`);
    } else {
      onChange(selectedDate);
      setOpen(false);
    }
    onBlur();
  };

  const handleToday = (): void => {
    const today = new Date();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    onChange(mode === "datetime" ? formatDateTimeLocal(today) : formatDateYmd(today));
    if (mode === "date") {
      setOpen(false);
    }
    onBlur();
  };

  const handleClear = (): void => {
    onChange("");
    setOpen(false);
    onBlur();
  };

  const shiftMonth = (delta: number): void => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          type={mode === "datetime" ? "datetime-local" : "date"}
          step={mode === "datetime" ? "1" : undefined}
          title={utcTooltip}
          data-testid={`widget-${fieldApiName}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          disabled={disabled}
          aria-invalid={hasError}
          aria-describedby={ariaDescribedBy}
          className={cn(hasError && "border-destructive")}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          disabled={disabled}
          aria-label={t("widgets.date.openCalendar")}
          aria-expanded={open}
          data-testid={`date-popover-trigger-${fieldApiName}`}
          onClick={() => {
            const p = parseYmd(value);
            if (p) {
              setViewYear(p.year);
              setViewMonth(p.month);
            }
            setOpen((prev) => !prev);
          }}
          className="h-9 w-9 shrink-0"
        >
          <Calendar className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      {open && !disabled && (
        <div
          role="dialog"
          aria-label={t("widgets.date.calendarDialog")}
          data-testid={`date-popover-${fieldApiName}`}
          className="absolute end-0 z-30 mt-1.5 w-72 rounded-lg border border-border bg-card p-3 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("widgets.date.prevMonth")}
              onClick={() => shiftMonth(-1)}
              className="h-7 w-7"
            >
              <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
            <span className="text-sm font-medium text-foreground">{monthLabel}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("widgets.date.nextMonth")}
              onClick={() => shiftMonth(1)}
              className="h-7 w-7"
            >
              <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
            </Button>
          </div>

          <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground">
            {WEEKDAY_KEYS.map((wk) => (
              <span key={wk}>{t(`widgets.date.weekdays.${wk}`)}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {grid.map((day, idx) => {
              if (day === null) {
                return <span key={`empty-${idx}`} className="h-8 w-8" />;
              }
              const isSelected =
                parsed !== null &&
                parsed.year === viewYear &&
                parsed.month === viewMonth &&
                parsed.day === day;
              const isToday =
                now.getFullYear() === viewYear &&
                now.getMonth() === viewMonth &&
                now.getDate() === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-md text-xs tabular-nums transition-colors hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring",
                    isSelected &&
                      "bg-primary font-semibold text-primary-foreground hover:bg-primary/90",
                    !isSelected && isToday && "border border-primary/50 font-medium text-primary",
                  )}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={`date-popover-today-${fieldApiName}`}
              onClick={handleToday}
              className="h-7 px-2 text-xs"
            >
              {t("widgets.date.today")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={`date-popover-clear-${fieldApiName}`}
              onClick={handleClear}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-destructive"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              {t("widgets.date.clear")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
