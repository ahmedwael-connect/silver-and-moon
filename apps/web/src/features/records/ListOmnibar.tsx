import {
  type CatalogModel,
  type SavedViewDto,
  UI_SYSTEM_COLUMN_NAMES,
  type UiFilterOperator,
  type UiSystemColumnName,
} from "@erp/shared";
import {
  AlertCircle,
  Bookmark,
  BookmarkPlus,
  Columns3,
  Filter,
  Pin,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type ReactElement,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ApiError, getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import {
  getMonthStartUtcDateString,
  getTodayUtcDateString,
  type ListDensity,
} from "@/lib/workbench-prefs";
import { getOrderedUserFields } from "./column-preferences";
import { getOperatorDisplayLabel } from "./FilterBar";
import { FILTER_VALUE_EDITORS } from "./filter-editors";
import { formatCalendarDate, formatDateTime, formatDecimalString, shortenId } from "./format";
import {
  getAllowedUiOperatorsForTarget,
  type UiFilterCondition,
  type UiFilterState,
  validateAndNormalizeConditionValue,
} from "./list-state";

export interface ListOmnibarProps {
  model: CatalogModel;
  companyCode: string;
  companyId: string | null;
  userId: string;
  isAdmin: boolean;
  q: string;
  filter: UiFilterState;
  inlineFilterError: ApiError | null;
  views: readonly SavedViewDto[];
  activeViewId: string | null;
  pinnedViewIds: ReadonlySet<string>;
  visibleColumnIds: readonly string[];
  density: ListDensity;
  groupByFields?: readonly string[];
  onGroupByFieldsChange?: (next: string[]) => void;
  searchInputRef?: RefObject<HTMLInputElement | null>;
  onQuickSearchChange: (nextQ: string) => void;
  onFilterChange: (nextFilter: UiFilterState | ((prev: UiFilterState) => UiFilterState)) => void;
  onClearAllFilters: () => void;
  onSelectView: (view: SavedViewDto | null) => void;
  onOpenSaveDialog: () => void;
  onSetDefaultView: (view: SavedViewDto) => void;
  onDeleteView: (view: SavedViewDto) => void;
  onTogglePinView: (view: SavedViewDto) => void;
  onToggleColumn: (columnId: string) => void;
  onResetColumns: () => void;
  onDensityChange: (density: ListDensity) => void;
  resolveTargetModel?: (appApiName: string, modelApiName: string) => CatalogModel | undefined;
}

function getSystemColumnLabel(sys: UiSystemColumnName, t: (key: string) => string): string {
  switch (sys) {
    case "createdAt":
      return t("list.sysCreatedAt");
    case "updatedAt":
      return t("list.sysUpdatedAt");
    case "createdBy":
      return t("list.sysCreatedBy");
    case "updatedBy":
      return t("list.sysUpdatedBy");
  }
}

export function ListOmnibar({
  model,
  companyCode,
  companyId,
  userId,
  isAdmin,
  q,
  filter,
  inlineFilterError,
  views,
  activeViewId,
  pinnedViewIds,
  visibleColumnIds,
  density,
  groupByFields,
  onGroupByFieldsChange,
  searchInputRef,
  onQuickSearchChange,
  onFilterChange,
  onClearAllFilters,
  onSelectView,
  onOpenSaveDialog,
  onSetDefaultView,
  onDeleteView,
  onTogglePinView,
  onToggleColumn,
  onResetColumns,
  onDensityChange,
  resolveTargetModel,
}: ListOmnibarProps): ReactElement {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState(q);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const omnibarContainerRef = useRef<HTMLDivElement>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [matchMode, setMatchMode] = useState<"all" | "any">(filter.match);
  const [relationLabels, setRelationLabels] = useState<Record<string, string>>({});

  const orderedUserFields = getOrderedUserFields(model);
  const defaultField = orderedUserFields[0]?.apiName ?? "createdAt";
  const defaultTarget = getAllowedUiOperatorsForTarget(model, defaultField);

  const [draftField, setDraftField] = useState<string>(defaultField);
  const [draftOp, setDraftOp] = useState<UiFilterOperator>(defaultTarget?.allowedOps[0] ?? "eq");
  const [draftValue, setDraftValue] = useState<unknown>("");

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  useEffect(() => {
    setMatchMode(filter.match);
  }, [filter.match]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onOutside = (ev: MouseEvent): void => {
      if (omnibarContainerRef.current && !omnibarContainerRef.current.contains(ev.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        setPopoverOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [popoverOpen]);

  const activeView = views.find((v) => v.id === activeViewId) ?? null;
  const activeTarget = getAllowedUiOperatorsForTarget(model, draftField);
  const visibleSet = new Set(visibleColumnIds);
  const onlyOneVisible = visibleColumnIds.length <= 1;

  const canManageView = (view: SavedViewDto): boolean => {
    if (view.scope === "personal") {
      return view.ownerUserId === userId || isAdmin;
    }
    return isAdmin;
  };

  function handleFieldSelectChange(nextFieldName: string): void {
    setDraftField(nextFieldName);
    const target = getAllowedUiOperatorsForTarget(model, nextFieldName);
    if (target) {
      setDraftOp(target.allowedOps[0] ?? "eq");
      if (target.fieldType === "date") {
        setDraftValue(getTodayUtcDateString());
      } else if (target.fieldType === "datetime") {
        setDraftValue(new Date().toISOString());
      } else if (target.fieldType === "boolean") {
        setDraftValue(true);
      } else {
        setDraftValue("");
      }
    }
  }

  function handleAddCondition(e: FormEvent): void {
    e.preventDefault();
    if (!activeTarget) return;
    const check = validateAndNormalizeConditionValue(activeTarget.fieldType, draftOp, draftValue);
    if (!check.valid) return;
    const nextCond: UiFilterCondition =
      check.value !== undefined
        ? { field: draftField, op: draftOp, value: check.value }
        : { field: draftField, op: draftOp };
    onFilterChange((prev) => ({
      match: matchMode,
      conditions: [...prev.conditions, nextCond],
    }));
  }

  function handlePreset(preset: "mine" | "today" | "month"): void {
    if (preset === "mine") {
      onFilterChange((prev) => ({
        match: "all",
        conditions: [
          ...prev.conditions.filter((c) => c.field !== "createdBy"),
          { field: "createdBy", op: "eq", value: userId },
        ],
      }));
    } else if (preset === "today") {
      const todayIso = `${getTodayUtcDateString()}T00:00:00.000Z`;
      onFilterChange((prev) => ({
        match: "all",
        conditions: [
          ...prev.conditions.filter((c) => c.field !== "createdAt"),
          { field: "createdAt", op: "gte", value: todayIso },
        ],
      }));
    } else {
      const monthIso = `${getMonthStartUtcDateString()}T00:00:00.000Z`;
      onFilterChange((prev) => ({
        match: "all",
        conditions: [
          ...prev.conditions.filter((c) => c.field !== "createdAt"),
          { field: "createdAt", op: "gte", value: monthIso },
        ],
      }));
    }
    setPopoverOpen(false);
  }

  function handleRemoveChip(index: number): void {
    onFilterChange((prev) => ({
      match: prev.match,
      conditions: prev.conditions.filter((_, i) => i !== index),
    }));
  }

  function formatChipSummary(cond: UiFilterCondition): string {
    const target = getAllowedUiOperatorsForTarget(model, cond.field);
    const fieldLabel = target?.field
      ? target.field.label
      : getSystemColumnLabel(cond.field as UiSystemColumnName, t);
    const fieldType = target?.fieldType ?? "text";
    const opLabel = getOperatorDisplayLabel(fieldType, cond.op, t);

    if (cond.op === "is_empty" || cond.op === "is_not_empty") {
      return `${fieldLabel} ${opLabel}`;
    }

    let valText = String(cond.value ?? "");
    if (fieldType === "decimal") {
      valText = formatDecimalString(valText);
    } else if (fieldType === "date") {
      valText = formatCalendarDate(valText);
    } else if (fieldType === "datetime") {
      valText = formatDateTime(valText).localText;
    } else if (fieldType === "boolean") {
      valText = cond.value === true ? t("list.booleanTrue") : t("list.booleanFalse");
    } else if (fieldType === "many_to_one") {
      valText = relationLabels[valText] ?? shortenId(valText);
    }
    return `${fieldLabel} ${opLabel} ${valText}`;
  }

  const ValueEditorComponent = activeTarget
    ? FILTER_VALUE_EDITORS[activeTarget.fieldType]
    : FILTER_VALUE_EDITORS.text;
  const needsValueInput = draftOp !== "is_empty" && draftOp !== "is_not_empty";
  const hasActiveCriteria = filter.conditions.length > 0 || q.length > 0 || activeView !== null;

  return (
    <div className="space-y-2.5" data-testid="filter-bar">
      <div
        ref={omnibarContainerRef}
        className="relative flex flex-wrap items-center gap-1.5 rounded-xl border border-input bg-card px-2.5 py-1.5 shadow-xs focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-ring/30"
      >
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />

        {activeView && (
          <Badge
            variant="info"
            data-testid="active-view-chip"
            className="gap-1 py-0.5 ps-2 pe-1 text-xs"
          >
            <Bookmark className="h-3 w-3" aria-hidden="true" />
            <span>{activeView.name}</span>
            <button
              type="button"
              aria-label={t("omnibar.clearView")}
              onClick={() => onSelectView(null)}
              className="rounded-full p-0.5 hover:bg-info/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </Badge>
        )}

        {filter.conditions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" data-testid="filter-chips">
            {filter.conditions.map((cond, index) => {
              const chipKey = `${cond.field}-${cond.op}-${String(cond.value ?? "")}-${index}`;
              const summary = formatChipSummary(cond);
              return (
                <Badge
                  key={chipKey}
                  variant="secondary"
                  data-testid="filter-chip"
                  className="flex items-center gap-1 py-0.5 ps-2 pe-1 text-xs"
                >
                  <span>{summary}</span>
                  <button
                    type="button"
                    aria-label={`${t("list.removeCondition")}: ${summary}`}
                    data-testid={`remove-filter-chip-${index}`}
                    onClick={() => handleRemoveChip(index)}
                    className="rounded-full p-0.5 hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </Badge>
              );
            })}
          </div>
        )}

        <input
          ref={searchInputRef}
          type="search"
          value={searchInput}
          onChange={(e) => {
            const next = e.target.value;
            setSearchInput(next);
            onQuickSearchChange(next);
          }}
          placeholder={t("list.quickSearchPlaceholder", { model: model.label })}
          aria-label={t("list.quickSearchLabel")}
          data-testid="quick-search-input"
          className="min-w-[10rem] flex-1 bg-transparent py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />

        {searchInput.length > 0 && (
          <button
            type="button"
            aria-label={t("list.clearSearch")}
            data-testid="quick-search-clear"
            onClick={() => {
              setSearchInput("");
              onQuickSearchChange("");
            }}
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}

        {hasActiveCriteria && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="clear-all-filters-btn"
            onClick={() => {
              setSearchInput("");
              onSelectView(null);
              onClearAllFilters();
            }}
            className="h-7 px-2 text-xs text-muted-foreground"
          >
            {t("list.clearFilters")}
          </Button>
        )}

        <div className="h-4 w-px bg-border" aria-hidden="true" />

        {onGroupByFieldsChange && (
          <div className="flex items-center gap-1" data-testid="group-by-controls">
            <select
              aria-label={t("groupedList.level1Label")}
              data-testid="group-by-level-1"
              value={groupByFields?.[0] ?? ""}
              onChange={(e) => {
                const l1 = e.target.value;
                if (!l1) {
                  onGroupByFieldsChange([]);
                } else {
                  const l2 = groupByFields?.[1];
                  onGroupByFieldsChange(l2 && l2 !== l1 ? [l1, l2] : [l1]);
                }
              }}
              className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">{t("groupedList.groupByNone")}</option>
              {orderedUserFields
                .filter(
                  (f) =>
                    f.type === "select" ||
                    f.type === "many_to_one" ||
                    f.type === "boolean" ||
                    f.type === "text" ||
                    f.type === "date",
                )
                .map((f) => (
                  <option key={f.apiName} value={f.apiName}>
                    {f.label}
                  </option>
                ))}
            </select>
            {groupByFields && groupByFields[0] && (
              <select
                aria-label={t("groupedList.level2Label")}
                data-testid="group-by-level-2"
                value={groupByFields[1] ?? ""}
                onChange={(e) => {
                  const l1 = groupByFields[0];
                  const l2 = e.target.value;
                  if (!l1) return;
                  onGroupByFieldsChange(l2 && l2 !== l1 ? [l1, l2] : [l1]);
                }}
                className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">{t("groupedList.thenByNone")}</option>
                {orderedUserFields
                  .filter(
                    (f) =>
                      f.apiName !== groupByFields[0] &&
                      (f.type === "select" ||
                        f.type === "many_to_one" ||
                        f.type === "boolean" ||
                        f.type === "text" ||
                        f.type === "date"),
                  )
                  .map((f) => (
                    <option key={f.apiName} value={f.apiName}>
                      {f.label}
                    </option>
                  ))}
              </select>
            )}
          </div>
        )}

        <Button
          type="button"
          variant={builderOpen ? "secondary" : "ghost"}
          size="sm"
          aria-expanded={builderOpen}
          data-testid="toggle-filter-builder"
          onClick={() => setBuilderOpen((prev) => !prev)}
          className="h-7 gap-1 px-2 text-xs"
        >
          <Filter className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">{t("list.filtersButton")}</span>
        </Button>

        <Button
          type="button"
          variant={popoverOpen ? "secondary" : "ghost"}
          size="sm"
          aria-expanded={popoverOpen}
          data-testid="omnibar-dropdown-trigger"
          onClick={() => setPopoverOpen((prev) => !prev)}
          className="h-7 gap-1.5 px-2 text-xs"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("omnibar.optionsButton")}</span>
        </Button>

        {popoverOpen && (
          <div
            role="dialog"
            aria-label={t("omnibar.optionsLabel")}
            data-testid="omnibar-dropdown-panel"
            className="absolute end-0 top-full z-30 mt-2 grid w-[min(92vw,44rem)] grid-cols-1 gap-4 rounded-xl border border-border bg-popover p-4 shadow-lg md:grid-cols-3"
          >
            {/* Filters Column */}
            <div className="space-y-2.5">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("omnibar.filtersHeading")}</span>
              </h3>
              <ul className="space-y-1">
                <li>
                  <button
                    type="button"
                    data-testid="omnibar-preset-mine"
                    onClick={() => handlePreset("mine")}
                    className="w-full rounded-md px-2 py-1.5 text-start text-xs font-medium text-foreground hover:bg-accent"
                  >
                    {t("omnibar.presetMyRecords")}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    data-testid="omnibar-preset-today"
                    onClick={() => handlePreset("today")}
                    className="w-full rounded-md px-2 py-1.5 text-start text-xs font-medium text-foreground hover:bg-accent"
                  >
                    {t("omnibar.presetCreatedToday")}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    data-testid="omnibar-preset-month"
                    onClick={() => handlePreset("month")}
                    className="w-full rounded-md px-2 py-1.5 text-start text-xs font-medium text-foreground hover:bg-accent"
                  >
                    {t("omnibar.presetThisMonth")}
                  </button>
                </li>
              </ul>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setBuilderOpen((prev) => !prev);
                  setPopoverOpen(false);
                }}
                className="w-full justify-start gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("omnibar.customFilter")}</span>
              </Button>
            </div>

            {/* Saved Views Column */}
            <div
              className="space-y-2.5 border-border md:border-s md:ps-4"
              data-testid="saved-views-bar"
            >
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("omnibar.savedViewsHeading")}</span>
              </h3>
              <ul className="max-h-44 space-y-1 overflow-y-auto">
                <li>
                  <button
                    type="button"
                    data-testid="saved-view-all-btn"
                    onClick={() => {
                      onSelectView(null);
                      setPopoverOpen(false);
                    }}
                    className={cn(
                      "w-full rounded-md px-2 py-1.5 text-start text-xs font-medium hover:bg-accent",
                      activeViewId === null
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground",
                    )}
                  >
                    {t("savedViews.allRecords")}
                  </button>
                </li>
                {views.map((view) => {
                  const isActive = activeViewId === view.id;
                  const isPinned = pinnedViewIds.has(view.id);
                  const manageable = canManageView(view);
                  return (
                    <li key={view.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid={`saved-view-pill-${view.id}`}
                        onClick={() => {
                          onSelectView(view);
                          setPopoverOpen(false);
                        }}
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs font-medium hover:bg-accent",
                          isActive ? "bg-accent text-accent-foreground" : "text-foreground",
                        )}
                      >
                        {view.isDefault && (
                          <Star
                            className="h-3 w-3 shrink-0 fill-current text-warning"
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">{view.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={isPinned ? t("omnibar.unpinView") : t("omnibar.pinView")}
                        title={isPinned ? t("omnibar.unpinView") : t("omnibar.pinView")}
                        data-testid={`saved-view-pin-${view.id}`}
                        onClick={() => onTogglePinView(view)}
                        className={cn(
                          "rounded p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          isPinned ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        <Pin className="h-3 w-3" aria-hidden="true" />
                      </button>
                      {manageable && !view.isDefault && (
                        <button
                          type="button"
                          aria-label={t("savedViews.setDefault")}
                          data-testid={`saved-view-default-${view.id}`}
                          onClick={() => onSetDefaultView(view)}
                          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                      {manageable && (
                        <button
                          type="button"
                          aria-label={t("savedViews.deleteView", { name: view.name })}
                          data-testid={`saved-view-delete-${view.id}`}
                          onClick={() => onDeleteView(view)}
                          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="save-view-btn"
                onClick={() => {
                  setPopoverOpen(false);
                  onOpenSaveDialog();
                }}
                className="w-full justify-start gap-1.5 text-xs"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("savedViews.saveView")}</span>
              </Button>
            </div>

            {/* Display Column */}
            <div className="space-y-3 border-border md:border-s md:ps-4">
              <div className="space-y-1.5">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("omnibar.displayHeading")}</span>
                </h3>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
                  <button
                    type="button"
                    data-testid="density-comfortable-btn"
                    aria-pressed={density === "comfortable"}
                    onClick={() => onDensityChange("comfortable")}
                    className={cn(
                      "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                      density === "comfortable"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t("omnibar.densityComfortable")}
                  </button>
                  <button
                    type="button"
                    data-testid="density-compact-btn"
                    aria-pressed={density === "compact"}
                    onClick={() => onDensityChange("compact")}
                    className={cn(
                      "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                      density === "compact"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t("omnibar.densityCompact")}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {t("list.columnsButton")}
                  </span>
                  <button
                    type="button"
                    data-testid="reset-columns-btn"
                    onClick={onResetColumns}
                    className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>{t("omnibar.reset")}</span>
                  </button>
                </div>
                <ul className="max-h-36 space-y-1 overflow-y-auto">
                  {orderedUserFields.map((f) => {
                    const checked = visibleSet.has(f.apiName);
                    return (
                      <li key={f.apiName}>
                        <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-0.5 text-xs hover:bg-accent">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={checked && onlyOneVisible}
                            data-testid={`col-toggle-${f.apiName}`}
                            onChange={() => onToggleColumn(f.apiName)}
                            className="h-3.5 w-3.5 rounded border-input"
                          />
                          <span className="truncate">{f.label}</span>
                        </label>
                      </li>
                    );
                  })}
                  {UI_SYSTEM_COLUMN_NAMES.map((sys) => {
                    const checked = visibleSet.has(sys);
                    return (
                      <li key={sys}>
                        <label className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-0.5 text-xs hover:bg-accent">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={checked && onlyOneVisible}
                            data-testid={`col-toggle-${sys}`}
                            onChange={() => onToggleColumn(sys)}
                            className="h-3.5 w-3.5 rounded border-input"
                          />
                          <span className="truncate">{getSystemColumnLabel(sys, t)}</span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {builderOpen && (
        <form
          onSubmit={handleAddCondition}
          aria-label={t("list.filtersPanelLabel")}
          data-testid="filter-builder-panel"
          className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3 shadow-xs"
        >
          <div className="flex flex-col gap-1">
            <label
              htmlFor="omni-match-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("list.matchLabel")}
            </label>
            <select
              id="omni-match-select"
              data-testid="filter-match-select"
              value={matchMode}
              onChange={(e) => {
                const next = e.target.value as "all" | "any";
                setMatchMode(next);
                onFilterChange((prev) =>
                  prev.conditions.length > 0 ? { match: next, conditions: prev.conditions } : prev,
                );
              }}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="all">{t("list.matchAll")}</option>
              <option value="any">{t("list.matchAny")}</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="omni-field-select"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("list.filterFieldLabel")}
            </label>
            <select
              id="omni-field-select"
              data-testid="filter-field-select"
              value={draftField}
              onChange={(e) => handleFieldSelectChange(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {orderedUserFields.map((f) => (
                <option key={f.apiName} value={f.apiName}>
                  {f.label}
                </option>
              ))}
              {UI_SYSTEM_COLUMN_NAMES.map((sys) => (
                <option key={sys} value={sys}>
                  {getSystemColumnLabel(sys, t)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="omni-op-select" className="text-xs font-medium text-muted-foreground">
              {t("list.filterOperatorLabel")}
            </label>
            <select
              id="omni-op-select"
              data-testid="filter-op-select"
              value={draftOp}
              onChange={(e) => setDraftOp(e.target.value as UiFilterOperator)}
              className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {(activeTarget?.allowedOps ?? []).map((op) => (
                <option key={op} value={op}>
                  {getOperatorDisplayLabel(activeTarget?.fieldType ?? "text", op, t)}
                </option>
              ))}
            </select>
          </div>

          {needsValueInput && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("list.filterValueLabel")}
              </span>
              <ValueEditorComponent
                field={activeTarget?.field}
                value={draftValue}
                onChange={setDraftValue}
                companyCode={companyCode}
                companyId={companyId}
                resolveTargetModel={resolveTargetModel}
                onRelationLabelResolved={(recId, label) => {
                  setRelationLabels((prev) => ({ ...prev, [recId]: label }));
                }}
                ariaLabel={t("list.filterValueLabel")}
              />
            </div>
          )}

          <Button
            type="submit"
            size="sm"
            data-testid="add-filter-condition-btn"
            className="h-8 gap-1"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t("list.addCondition")}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setBuilderOpen(false)}
            className="h-8 px-2 text-xs"
          >
            {t("common.close")}
          </Button>
        </form>
      )}

      {inlineFilterError && (
        <div
          role="alert"
          data-testid="inline-filter-error"
          className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{getErrorMessage(t, inlineFilterError)}</span>
        </div>
      )}
    </div>
  );
}
