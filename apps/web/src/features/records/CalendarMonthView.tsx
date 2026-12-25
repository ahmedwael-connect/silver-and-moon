import {
  type CatalogField,
  type CatalogModel,
  type DataRecord,
  extractSelectOptions,
  type SelectOptionColor,
} from "@erp/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getDisplayField, getRecordDisplayLabel } from "@/features/records/display-field";
import {
  getSelectOptionColorClass,
  getSelectOptionDotClass,
} from "@/features/records/select-colors";
import {
  bucketRecordsByCalendarDay,
  buildCalendarMonthGrid,
  buildCalendarWeekGrid,
  CALENDAR_GRANULARITIES,
  type CalendarGranularity,
  formatCalendarDayIso,
  getCurrentUtcYearMonth,
  MAX_CALENDAR_PILLS_PER_DAY,
  shiftCalendarDate,
  shiftCalendarMonth,
} from "@/features/records/views-helpers";
import { createRecord } from "@/lib/api/data";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

export interface CalendarMonthViewProps {
  model: CatalogModel;
  records: readonly DataRecord[];
  dateFields: readonly CatalogField[];
  activeDateField: CatalogField;
  year: number;
  month: number; // 1-12
  companyCode: string;
  companyId?: string | null;
  appApiName: string;
  onMonthChange: (year: number, month: number) => void;
  onDateFieldChange: (fieldApiName: string) => void;
}

interface PillColorMeta {
  dotClass: string;
  pillClass: string;
  statusLabel: string | null;
}

function getStatusSelectField(model: CatalogModel): CatalogField | null {
  const configuredColorField = model.viewConfig?.calendar?.colorField;
  if (configuredColorField) {
    const cf = model.fields.find((f) => f.apiName === configuredColorField && f.type === "select");
    if (cf) {
      return cf;
    }
  }
  if (model.workflow?.fieldApiName) {
    const wf = model.fields.find(
      (f) => f.apiName === model.workflow?.fieldApiName && f.type === "select",
    );
    if (wf) {
      return wf;
    }
  }
  return model.fields.find((f) => f.type === "select") ?? null;
}

function getCalendarRecordLabel(
  record: DataRecord,
  model: CatalogModel,
  titleField: CatalogField | null,
): string {
  if (titleField) {
    const raw = record[titleField.apiName];
    if (raw !== null && raw !== undefined && String(raw).trim().length > 0) {
      return String(raw);
    }
  }
  return getRecordDisplayLabel(record, model);
}

function resolveRecordPillMeta(
  record: DataRecord,
  statusField: CatalogField | null,
  statusOptionsMap: Map<string, { label: string; color?: SelectOptionColor }>,
): PillColorMeta {
  if (statusField) {
    const raw = record[statusField.apiName];
    if (typeof raw === "string" && raw.length > 0) {
      const opt = statusOptionsMap.get(raw);
      if (opt) {
        return {
          dotClass: getSelectOptionDotClass(opt.color),
          pillClass: getSelectOptionColorClass(opt.color, "badge"),
          statusLabel: opt.label,
        };
      }
    }
  }
  return {
    dotClass: "bg-primary",
    pillClass: "border-primary/25 bg-primary/10 text-primary",
    statusLabel: null,
  };
}

function parseIsoYearMonth(isoDate: string): { year: number; month: number } {
  const y = Number(isoDate.slice(0, 4));
  const m = Number(isoDate.slice(5, 7));
  if (Number.isInteger(y) && Number.isInteger(m) && m >= 1 && m <= 12) {
    return { year: y, month: m };
  }
  return getCurrentUtcYearMonth();
}

export function CalendarMonthView({
  model,
  records,
  dateFields,
  activeDateField,
  year,
  month,
  companyCode,
  companyId = null,
  appApiName,
  onMonthChange,
  onDateFieldChange,
}: CalendarMonthViewProps): ReactElement {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const locale = i18n.language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-US";

  const todayIso = useMemo(() => formatCalendarDayIso(new Date()), []);
  const defaultAnchor = useMemo(() => {
    const monthPrefix = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    return todayIso.startsWith(monthPrefix) ? todayIso : `${monthPrefix}-01`;
  }, [year, month, todayIso]);

  const [granularity, setGranularity] = useState<CalendarGranularity>("month");
  const [anchorDate, setAnchorDate] = useState<string>(defaultAnchor);
  const [agendaDayIso, setAgendaDayIso] = useState<string | null>(null);
  const [quickCreateDayIso, setQuickCreateDayIso] = useState<string | null>(null);
  const [quickCreateTitle, setQuickCreateTitle] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const displayField = useMemo(() => getDisplayField(model), [model]);
  const titleField = useMemo(() => {
    const apiName = model.viewConfig?.calendar?.titleField;
    if (!apiName) return null;
    return model.fields.find((f) => f.apiName === apiName) ?? null;
  }, [model.viewConfig?.calendar?.titleField, model.fields]);
  const statusField = useMemo(() => getStatusSelectField(model), [model]);
  const statusOptionsMap = useMemo(() => {
    if (!statusField) {
      return new Map<string, { label: string; color?: SelectOptionColor }>();
    }
    return new Map(
      extractSelectOptions(statusField.config).map((o) => [
        o.value,
        { label: o.label, ...(o.color ? { color: o.color } : {}) },
      ]),
    );
  }, [statusField]);

  const heading = useMemo(() => {
    if (granularity === "month") {
      return new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(year, month - 1, 1)));
    }
    if (granularity === "day") {
      const y = Number(anchorDate.slice(0, 4));
      const m = Number(anchorDate.slice(5, 7));
      const d = Number(anchorDate.slice(8, 10));
      return new Intl.DateTimeFormat(locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(Date.UTC(y, m - 1, d)));
    }
    const weekCells = buildCalendarWeekGrid(anchorDate);
    const first = weekCells[0]?.isoDate ?? anchorDate;
    const last = weekCells[weekCells.length - 1]?.isoDate ?? anchorDate;
    const fmt = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
    const firstDate = new Date(`${first}T00:00:00.000Z`);
    const lastDate = new Date(`${last}T00:00:00.000Z`);
    return `${fmt.format(firstDate)} – ${fmt.format(lastDate)}`;
  }, [granularity, locale, year, month, anchorDate]);

  const weekdayHeaders = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
    // 2024-01-07 is a Sunday in UTC
    return Array.from({ length: 7 }, (_, idx) => fmt.format(new Date(Date.UTC(2024, 0, 7 + idx))));
  }, [locale]);

  const gridCells = useMemo(() => buildCalendarMonthGrid(year, month), [year, month]);
  const weekCells = useMemo(() => buildCalendarWeekGrid(anchorDate), [anchorDate]);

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

  function handleNavigate(direction: -1 | 1): void {
    if (granularity === "month") {
      const shifted = shiftCalendarMonth(year, month, direction);
      onMonthChange(shifted.year, shifted.month);
      return;
    }
    const deltaDays = granularity === "week" ? 7 * direction : direction;
    const nextIso = shiftCalendarDate(anchorDate, deltaDays);
    setAnchorDate(nextIso);
    const nextYm = parseIsoYearMonth(nextIso);
    if (nextYm.year !== year || nextYm.month !== month) {
      onMonthChange(nextYm.year, nextYm.month);
    }
  }

  function handleToday(): void {
    const currentUtc = getCurrentUtcYearMonth();
    setAnchorDate(todayIso);
    onMonthChange(currentUtc.year, currentUtc.month);
  }

  function handleGranularityChange(next: CalendarGranularity): void {
    if (next !== "month") {
      const monthPrefix = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
      if (!anchorDate.startsWith(monthPrefix)) {
        setAnchorDate(todayIso.startsWith(monthPrefix) ? todayIso : `${monthPrefix}-01`);
      }
    }
    setGranularity(next);
  }

  async function handleQuickCreateSubmit(): Promise<void> {
    if (!quickCreateDayIso) {
      return;
    }
    const trimmed = quickCreateTitle.trim();
    if (displayField && displayField.required && trimmed.length === 0) {
      return;
    }
    setIsCreating(true);
    try {
      const dateValue =
        activeDateField.type === "datetime"
          ? `${quickCreateDayIso}T09:00:00.000Z`
          : quickCreateDayIso;
      const payload: Record<string, unknown> = {
        [activeDateField.apiName]: dateValue,
      };
      if (displayField && trimmed.length > 0) {
        payload[displayField.apiName] = trimmed;
      }
      await createRecord({
        companyId,
        app: appApiName,
        model: model.apiName,
        payload,
      });
      await queryClient.invalidateQueries({
        queryKey: ["data", companyCode, appApiName, model.apiName, "list"],
      });
      setQuickCreateTitle("");
      setQuickCreateDayIso(null);
      toast.success(t("views.quickAddSuccess"));
    } catch (err) {
      toast.error(getErrorMessage(t, err));
    } finally {
      setIsCreating(false);
    }
  }

  const agendaRecords = agendaDayIso ? (recordsByDay.get(agendaDayIso) ?? []) : [];
  const dayViewRecords = recordsByDay.get(anchorDate) ?? [];

  return (
    <div className="space-y-3" data-testid="calendar-view">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={granularity === "month" ? t("views.prevMonth") : t("views.prevPeriod")}
            data-testid="calendar-prev-month"
            onClick={() => handleNavigate(-1)}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="calendar-today"
            onClick={handleToday}
          >
            {t("views.today")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={granularity === "month" ? t("views.nextMonth") : t("views.nextPeriod")}
            data-testid="calendar-next-month"
            onClick={() => handleNavigate(1)}
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          </Button>
          <h2
            className="ms-2 text-base font-semibold text-foreground"
            data-testid="calendar-month-heading"
          >
            {heading}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t("views.calendarGranularity")}
            data-testid="calendar-granularity-switcher"
            className="inline-flex items-center rounded-md border border-input bg-background p-0.5"
          >
            {CALENDAR_GRANULARITIES.map((mode) => {
              const labelKey =
                mode === "month"
                  ? "views.calendarMonth"
                  : mode === "week"
                    ? "views.calendarWeek"
                    : "views.calendarDay";
              return (
                <Button
                  key={mode}
                  type="button"
                  variant={granularity === mode ? "secondary" : "ghost"}
                  size="sm"
                  data-testid={`calendar-mode-${mode}`}
                  aria-pressed={granularity === mode}
                  onClick={() => handleGranularityChange(mode)}
                  className="h-7 px-2.5 text-xs"
                >
                  {t(labelKey)}
                </Button>
              );
            })}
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
      </div>

      {granularity === "month" && (
        <div
          role="grid"
          aria-label={heading}
          data-testid="calendar-grid"
          className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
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
                        "group min-h-24 border-e border-b border-border p-1.5 [&:nth-child(7n)]:border-e-0",
                        weekIdx === weekRows.length - 1 && "border-b-0",
                        !cell.inCurrentMonth && "bg-muted/25",
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-1">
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
                        {model.permissions.create && (
                          <button
                            type="button"
                            data-testid={`calendar-add-${cell.isoDate}`}
                            aria-label={t("views.quickCreateOnDay", { date: cell.isoDate })}
                            onClick={() => {
                              setQuickCreateDayIso(cell.isoDate);
                              setQuickCreateTitle("");
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring group-hover:opacity-100"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="space-y-1">
                        {visiblePills.map((rec) => {
                          const label = getCalendarRecordLabel(rec, model, titleField);
                          const pillMeta = resolveRecordPillMeta(
                            rec,
                            statusField,
                            statusOptionsMap,
                          );
                          return (
                            <Link
                              key={rec.id}
                              to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`}
                              data-testid={`calendar-pill-${rec.id}`}
                              title={label}
                              className={cn(
                                "flex items-center gap-1.5 truncate rounded border px-1.5 py-0.5 text-start text-xs font-medium transition-opacity hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-ring",
                                pillMeta.pillClass,
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 shrink-0 rounded-full",
                                  pillMeta.dotClass,
                                )}
                                aria-hidden="true"
                              />
                              <span className="truncate">{label}</span>
                            </Link>
                          );
                        })}
                        {overflowCount > 0 && (
                          <button
                            type="button"
                            data-testid={`calendar-more-${cell.isoDate}`}
                            onClick={() => setAgendaDayIso(cell.isoDate)}
                            className="block w-full rounded px-1 py-0.5 text-start text-[11px] font-medium text-primary hover:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-ring"
                          >
                            {t("views.moreCount", { count: overflowCount })}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {granularity === "week" && (
        <div
          role="grid"
          aria-label={heading}
          data-testid="calendar-week-grid"
          className="grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card shadow-xs sm:grid-cols-7"
        >
          {weekCells.map((cell, idx) => {
            const dayRecords = recordsByDay.get(cell.isoDate) ?? [];
            const isToday = cell.isoDate === todayIso;
            return (
              <div
                key={cell.isoDate}
                role="gridcell"
                data-testid={`calendar-day-${cell.isoDate}`}
                className="flex min-h-48 flex-col border-b border-border p-2 last:border-b-0 sm:border-e sm:border-b-0 sm:last:border-e-0"
              >
                <div className="mb-2 flex items-center justify-between gap-1 border-b border-border/60 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {weekdayHeaders[idx]}
                    </span>
                    <span
                      className={cn(
                        "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums",
                        isToday ? "bg-primary text-primary-foreground" : "text-foreground",
                      )}
                    >
                      {cell.dayOfMonth}
                    </span>
                  </div>
                  {model.permissions.create && (
                    <button
                      type="button"
                      data-testid={`calendar-add-${cell.isoDate}`}
                      aria-label={t("views.quickCreateOnDay", { date: cell.isoDate })}
                      onClick={() => {
                        setQuickCreateDayIso(cell.isoDate);
                        setQuickCreateTitle("");
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-1.5">
                  {dayRecords.map((rec) => {
                    const label = getCalendarRecordLabel(rec, model, titleField);
                    const pillMeta = resolveRecordPillMeta(rec, statusField, statusOptionsMap);
                    return (
                      <Link
                        key={rec.id}
                        to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`}
                        data-testid={`calendar-pill-${rec.id}`}
                        className={cn(
                          "flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-start text-xs font-medium transition-opacity hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-ring",
                          pillMeta.pillClass,
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn("h-1.5 w-1.5 shrink-0 rounded-full", pillMeta.dotClass)}
                            aria-hidden="true"
                          />
                          <span className="truncate">{label}</span>
                        </div>
                        {pillMeta.statusLabel && (
                          <span className="text-[10px] opacity-80">{pillMeta.statusLabel}</span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {granularity === "day" && (
        <div
          data-testid="calendar-day-view"
          className="rounded-xl border border-border bg-card p-4 shadow-xs"
        >
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <span className="text-sm font-medium text-muted-foreground tabular-nums">
              {anchorDate}
            </span>
            {model.permissions.create && (
              <Button
                type="button"
                size="sm"
                data-testid={`calendar-add-${anchorDate}`}
                onClick={() => {
                  setQuickCreateDayIso(anchorDate);
                  setQuickCreateTitle("");
                }}
                className="h-8 gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("views.quickAdd")}</span>
              </Button>
            )}
          </div>

          {dayViewRecords.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("views.dayAgendaEmpty")}
            </p>
          ) : (
            <div className="space-y-2">
              {dayViewRecords.map((rec) => {
                const label = getCalendarRecordLabel(rec, model, titleField);
                const pillMeta = resolveRecordPillMeta(rec, statusField, statusOptionsMap);
                return (
                  <Link
                    key={rec.id}
                    to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`}
                    data-testid={`calendar-pill-${rec.id}`}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm font-medium transition-opacity hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-ring",
                      pillMeta.pillClass,
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn("h-2 w-2 shrink-0 rounded-full", pillMeta.dotClass)}
                        aria-hidden="true"
                      />
                      <span className="truncate">{label}</span>
                    </div>
                    {pillMeta.statusLabel && (
                      <span className="shrink-0 text-xs opacity-80">{pillMeta.statusLabel}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      <Dialog
        open={agendaDayIso !== null}
        onOpenChange={(open) => {
          if (!open) setAgendaDayIso(null);
        }}
      >
        <DialogContent data-testid="calendar-agenda-dialog">
          <DialogHeader>
            <DialogTitle>{t("views.dayAgendaTitle", { date: agendaDayIso ?? "" })}</DialogTitle>
            <DialogDescription className="sr-only">
              {t("views.dayAgendaTitle", { date: agendaDayIso ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-72 space-y-1.5 overflow-y-auto py-1">
            {agendaRecords.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("views.dayAgendaEmpty")}</p>
            ) : (
              agendaRecords.map((rec) => {
                const label = getCalendarRecordLabel(rec, model, titleField);
                const pillMeta = resolveRecordPillMeta(rec, statusField, statusOptionsMap);
                return (
                  <Link
                    key={rec.id}
                    to={`/c/${companyCode}/apps/${appApiName}/${model.apiName}/${rec.id}`}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-sm font-medium transition-opacity hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-ring",
                      pillMeta.pillClass,
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn("h-2 w-2 shrink-0 rounded-full", pillMeta.dotClass)}
                        aria-hidden="true"
                      />
                      <span className="truncate">{label}</span>
                    </span>
                    {pillMeta.statusLabel && (
                      <span className="shrink-0 text-xs opacity-80">{pillMeta.statusLabel}</span>
                    )}
                  </Link>
                );
              })
            )}
          </div>
          <DialogFooter>
            {model.permissions.create && agendaDayIso && (
              <Button
                type="button"
                size="sm"
                data-testid="calendar-agenda-add-btn"
                onClick={() => {
                  const target = agendaDayIso;
                  setAgendaDayIso(null);
                  setQuickCreateDayIso(target);
                  setQuickCreateTitle("");
                }}
                className="gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("views.quickAdd")}</span>
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={() => setAgendaDayIso(null)}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={quickCreateDayIso !== null}
        onOpenChange={(open) => {
          if (!open) setQuickCreateDayIso(null);
        }}
      >
        <DialogContent data-testid="calendar-quick-create-dialog">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleQuickCreateSubmit();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{t("views.quickCreateTitle")}</DialogTitle>
              <DialogDescription>
                {t("views.quickCreateDescription", { date: quickCreateDayIso ?? "" })}
              </DialogDescription>
            </DialogHeader>
            <input
              type="text"
              autoFocus
              data-testid="calendar-quick-create-input"
              aria-label={t("views.quickAddTitleLabel")}
              placeholder={t("views.quickAddPlaceholder")}
              value={quickCreateTitle}
              onChange={(e) => setQuickCreateTitle(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isCreating}
                onClick={() => setQuickCreateDayIso(null)}
              >
                {t("views.quickAddCancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isCreating}
                data-testid="calendar-quick-create-submit"
              >
                {t("views.quickAddSave")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
