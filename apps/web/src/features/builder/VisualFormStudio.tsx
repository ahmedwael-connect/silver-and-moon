import {
  type FieldDto,
  type FieldWidget,
  type FormLayoutSection,
  type FormLayoutTab,
  WIDGETS_BY_FIELD_TYPE,
} from "@erp/shared";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calendar,
  ChevronDown,
  Columns2,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  ToggleRight,
  Trash2,
  X,
} from "lucide-react";
import { type DragEvent, type ReactElement, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

function getFieldWidget(field: Pick<FieldDto, "type" | "config">): FieldWidget {
  const raw = field.config.widget;
  const allowed = WIDGETS_BY_FIELD_TYPE[field.type];
  if (typeof raw === "string" && allowed.includes(raw as FieldWidget)) {
    return raw as FieldWidget;
  }
  return allowed[0] ?? "text";
}

export type FormStudioZone =
  { kind: "header" } | { kind: "section"; sectionId: string } | { kind: "tab"; tabId: string };

interface DragPayload {
  fieldId: string;
  source: "palette" | FormStudioZone;
}

export interface VisualFormStudioProps {
  activeFields: ReadonlyArray<FieldDto>;
  fieldsById: ReadonlyMap<string, FieldDto>;
  unplacedFields: ReadonlyArray<FieldDto>;
  headerFieldIds: readonly string[];
  sections: ReadonlyArray<FormLayoutSection>;
  tabs: ReadonlyArray<FormLayoutTab>;
  fieldSpans: Readonly<Record<string, 1 | 2>>;
  hiddenFieldIds?: readonly string[];
  disabled: boolean;
  onChangeHeader: (next: string[]) => void;
  onChangeSections: (next: FormLayoutSection[]) => void;
  onChangeTabs: (next: FormLayoutTab[]) => void;
  onChangeFieldSpans: (next: Record<string, 1 | 2>) => void;
  onChangeHiddenFieldIds?: (next: string[]) => void;
}

function isRequiredWithoutDefault(field: FieldDto): boolean {
  if (!field.required) return false;
  const hasDefault =
    field.config.defaultValue !== undefined &&
    field.config.defaultValue !== null &&
    field.config.defaultValue !== "";
  const hasSequence =
    (typeof field.config.sequenceId === "string" && field.config.sequenceId.length > 0) ||
    Boolean(field.config.autoSequence);
  return !hasDefault && !hasSequence;
}

function moveItem<T>(items: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return [...items];
  const copy = [...items];
  const a = copy[index];
  const b = copy[target];
  if (a === undefined || b === undefined) return [...items];
  copy[index] = b;
  copy[target] = a;
  return copy;
}

function serializeDrag(payload: DragPayload): string {
  return JSON.stringify(payload);
}

function parseDrag(raw: string): DragPayload | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.fieldId !== "string" || obj.fieldId.length === 0) return null;
    const src = obj.source;
    if (src === "palette") {
      return { fieldId: obj.fieldId, source: "palette" };
    }
    if (typeof src === "object" && src !== null) {
      const sObj = src as Record<string, unknown>;
      if (sObj.kind === "header") {
        return { fieldId: obj.fieldId, source: { kind: "header" } };
      }
      if (sObj.kind === "section" && typeof sObj.sectionId === "string") {
        return { fieldId: obj.fieldId, source: { kind: "section", sectionId: sObj.sectionId } };
      }
      if (sObj.kind === "tab" && typeof sObj.tabId === "string") {
        return { fieldId: obj.fieldId, source: { kind: "tab", tabId: sObj.tabId } };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function getZoneKey(zone: FormStudioZone): string {
  if (zone.kind === "header") return "header";
  if (zone.kind === "section") return `section:${zone.sectionId}`;
  return `tab:${zone.tabId}`;
}

function getInitialSpanMap(fields: ReadonlyArray<FieldDto>): Record<string, 1 | 2> {
  const map: Record<string, 1 | 2> = {};
  for (const field of fields) {
    const style = field.config.displayStyle;
    if (typeof style === "object" && style !== null && !Array.isArray(style)) {
      const width = (style as Record<string, unknown>).width;
      if (width === "full") {
        map[field.id] = 2;
        continue;
      }
    }
    if (field.type === "one_to_many" || field.type === "image") {
      map[field.id] = 2;
    } else {
      map[field.id] = 1;
    }
  }
  return map;
}

function FieldWidgetPreview({ field }: { field: FieldDto }): ReactElement {
  const { t } = useTranslation();
  const widget = getFieldWidget(field);

  if (field.type === "select" || widget === "pills" || widget === "badge" || widget === "radio") {
    return (
      <div className="flex flex-wrap items-center gap-1 pt-1">
        <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
          {t("builder.formStudio.previewSampleOption")}
        </span>
      </div>
    );
  }

  if (field.type === "boolean") {
    return (
      <div className="flex items-center gap-1.5 pt-1 text-[11px] text-muted-foreground">
        <ToggleRight className="h-4 w-4 text-primary" aria-hidden="true" />
        <span>{widget}</span>
      </div>
    );
  }

  if (field.type === "date" || field.type === "datetime") {
    return (
      <div className="mt-1 flex h-7 items-center gap-1.5 rounded border border-input/70 bg-background px-2 text-[11px] text-muted-foreground">
        <Calendar className="h-3 w-3" aria-hidden="true" />
        <span className="tabular-nums">{t("builder.formStudio.previewSampleDate")}</span>
      </div>
    );
  }

  if (field.type === "number" || field.type === "decimal" || widget === "currency") {
    return (
      <div className="mt-1 flex h-7 items-center justify-end rounded border border-input/70 bg-background px-2 text-[11px] font-medium tabular-nums text-muted-foreground">
        {t("builder.formStudio.previewSampleNumber")}
      </div>
    );
  }

  if (field.type === "image") {
    return (
      <div className="mt-1 flex h-12 items-center justify-center gap-1.5 rounded border border-dashed border-input bg-muted/30 text-[11px] text-muted-foreground">
        <ImageIcon className="h-4 w-4" aria-hidden="true" />
        <span>{t("builder.formStudio.previewSampleImage")}</span>
      </div>
    );
  }

  if (
    field.type === "many_to_one" ||
    field.type === "one_to_many" ||
    field.type === "many_to_many"
  ) {
    return (
      <div className="mt-1 flex h-7 items-center gap-1.5 rounded border border-input/70 bg-muted/20 px-2 text-[11px] text-muted-foreground">
        <Link2 className="h-3 w-3 text-primary" aria-hidden="true" />
        <span>{t("builder.formStudio.previewSampleRelation")}</span>
      </div>
    );
  }

  return (
    <div className="mt-1 flex h-7 items-center rounded border border-input/70 bg-background px-2 text-[11px] text-muted-foreground">
      {t("builder.formStudio.previewSampleText")}
    </div>
  );
}

export function VisualFormStudio({
  activeFields,
  fieldsById,
  unplacedFields,
  headerFieldIds,
  sections,
  tabs,
  fieldSpans,
  hiddenFieldIds = [],
  disabled,
  onChangeHeader,
  onChangeSections,
  onChangeTabs,
  onChangeFieldSpans,
  onChangeHiddenFieldIds,
}: VisualFormStudioProps): ReactElement {
  const { t } = useTranslation();

  const [search, setSearch] = useState("");
  const [hiddenExpanded, setHiddenExpanded] = useState(true);
  const [headerPickId, setHeaderPickId] = useState("");
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [sectionPickIds, setSectionPickIds] = useState<Record<string, string>>({});
  const [newTabTitle, setNewTabTitle] = useState("");
  const [tabPickIds, setTabPickIds] = useState<Record<string, string>>({});
  const [activeTabId, setActiveTabId] = useState<string | null>(() => tabs[0]?.id ?? null);
  const [targetZone, setTargetZone] = useState<FormStudioZone>(() => {
    if (sections[0]) return { kind: "section", sectionId: sections[0].id };
    if (tabs[0]) return { kind: "tab", tabId: tabs[0].id };
    return { kind: "header" };
  });
  const [dragOverZoneKey, setDragOverZoneKey] = useState<string | null>(null);
  const initialSpanMap = useMemo(() => getInitialSpanMap(activeFields), [activeFields]);
  const getFieldSpan = (fieldId: string): 1 | 2 =>
    fieldSpans[fieldId] ?? initialSpanMap[fieldId] ?? 1;

  const filteredPalette = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unplacedFields;
    return unplacedFields.filter(
      (f) =>
        f.label.toLowerCase().includes(q) ||
        f.apiName.toLowerCase().includes(q) ||
        f.type.toLowerCase().includes(q),
    );
  }, [unplacedFields, search]);

  const hiddenFields = useMemo(
    () =>
      hiddenFieldIds.map((id) => fieldsById.get(id)).filter((f): f is FieldDto => f !== undefined),
    [hiddenFieldIds, fieldsById],
  );

  const effectiveActiveTabId = useMemo(() => {
    if (activeTabId && tabs.some((tab) => tab.id === activeTabId)) {
      return activeTabId;
    }
    return tabs[0]?.id ?? null;
  }, [activeTabId, tabs]);

  const effectiveTargetZone: FormStudioZone = useMemo(() => {
    if (targetZone.kind === "section" && sections.some((s) => s.id === targetZone.sectionId)) {
      return targetZone;
    }
    if (targetZone.kind === "tab" && tabs.some((tb) => tb.id === targetZone.tabId)) {
      return targetZone;
    }
    return { kind: "header" };
  }, [targetZone, sections, tabs]);

  function placeFieldInZone(
    fieldId: string,
    destination: FormStudioZone,
    source: "palette" | FormStudioZone,
  ): void {
    let nextHeader = [...headerFieldIds];
    let nextSections = sections.map((s) => ({ ...s, fieldIds: [...s.fieldIds] }));
    let nextTabs = tabs.map((tb) => ({ ...tb, fieldIds: [...tb.fieldIds] }));

    if (source !== "palette") {
      if (source.kind === "header") {
        nextHeader = nextHeader.filter((id) => id !== fieldId);
      } else if (source.kind === "section") {
        nextSections = nextSections.map((s) =>
          s.id === source.sectionId
            ? { ...s, fieldIds: s.fieldIds.filter((id) => id !== fieldId) }
            : s,
        );
      } else {
        nextTabs = nextTabs.map((tb) =>
          tb.id === source.tabId
            ? { ...tb, fieldIds: tb.fieldIds.filter((id) => id !== fieldId) }
            : tb,
        );
      }
    }

    if (destination.kind === "header") {
      if (!nextHeader.includes(fieldId)) nextHeader.push(fieldId);
    } else if (destination.kind === "section") {
      nextSections = nextSections.map((s) =>
        s.id === destination.sectionId && !s.fieldIds.includes(fieldId)
          ? { ...s, fieldIds: [...s.fieldIds, fieldId] }
          : s,
      );
    } else {
      nextTabs = nextTabs.map((tb) =>
        tb.id === destination.tabId && !tb.fieldIds.includes(fieldId)
          ? { ...tb, fieldIds: [...tb.fieldIds, fieldId] }
          : tb,
      );
    }

    onChangeHeader(nextHeader);
    onChangeSections(nextSections);
    onChangeTabs(nextTabs);
  }

  function handleDragStart(e: DragEvent<HTMLElement>, payload: DragPayload): void {
    e.dataTransfer.setData("text/plain", serializeDrag(payload));
    e.dataTransfer.effectAllowed = "move";
  }

  function handleZoneDragOver(e: DragEvent<HTMLElement>, zone: FormStudioZone): void {
    if (disabled) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const key = getZoneKey(zone);
    if (dragOverZoneKey !== key) setDragOverZoneKey(key);
  }

  function handleZoneDrop(e: DragEvent<HTMLElement>, zone: FormStudioZone): void {
    if (disabled) return;
    e.preventDefault();
    setDragOverZoneKey(null);
    const payload = parseDrag(e.dataTransfer.getData("text/plain"));
    if (!payload) return;
    placeFieldInZone(payload.fieldId, zone, payload.source);
  }

  function handleAddSection(): void {
    const title = newSectionTitle.trim();
    if (!title) return;
    const id = `sec_${Date.now()}_${sections.length + 1}`;
    onChangeSections([...sections, { id, title, collapsed: false, fieldIds: [] }]);
    setTargetZone({ kind: "section", sectionId: id });
    setNewSectionTitle("");
  }

  function handleAddTab(): void {
    const title = newTabTitle.trim();
    if (!title) return;
    const id = `tab_${Date.now()}_${tabs.length + 1}`;
    onChangeTabs([...tabs, { id, title, fieldIds: [] }]);
    setActiveTabId(id);
    setTargetZone({ kind: "tab", tabId: id });
    setNewTabTitle("");
  }

  function toggleSpan(fieldId: string): void {
    const current = getFieldSpan(fieldId);
    onChangeFieldSpans({
      ...fieldSpans,
      [fieldId]: current === 2 ? 1 : 2,
    });
  }

  const activeTargetKey = getZoneKey(effectiveTargetZone);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
      {/* Left Field Palette */}
      <aside
        data-testid="studio-field-palette"
        aria-label={t("builder.formStudio.paletteTitle")}
        className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("builder.formStudio.paletteTitle")}</h3>
          <Badge variant="secondary" className="tabular-nums">
            {unplacedFields.length}
          </Badge>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute start-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("builder.formStudio.paletteSearchPlaceholder")}
            data-testid="studio-palette-search"
            aria-label={t("builder.formStudio.paletteSearchPlaceholder")}
            className="h-8 ps-8 text-xs"
          />
        </div>

        <div className="max-h-[420px] space-y-1.5 overflow-y-auto pe-0.5">
          {unplacedFields.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
              {t("builder.formStudio.paletteEmpty")}
            </p>
          ) : filteredPalette.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
              {t("builder.formStudio.paletteNoMatch")}
            </p>
          ) : (
            filteredPalette.map((field) => {
              const widget = getFieldWidget(field);
              return (
                <div
                  key={field.id}
                  draggable={!disabled}
                  onDragStart={(e) => handleDragStart(e, { fieldId: field.id, source: "palette" })}
                  data-testid={`studio-palette-field-${field.apiName}`}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs shadow-xs transition-colors",
                    !disabled && "cursor-grab hover:border-primary/50 active:cursor-grabbing",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <GripVertical
                      className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                      aria-label={t("builder.formStudio.dragHandleAria", { label: field.label })}
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{field.label}</div>
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <code className="truncate font-mono text-[10px] text-muted-foreground">
                          {field.apiName}
                        </code>
                        <Badge variant="outline" className="px-1 py-0 text-[10px]">
                          {widget}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    {onChangeHiddenFieldIds && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        data-testid={`studio-palette-hide-${field.apiName}`}
                        aria-label={t("builder.formStudio.hideFieldAria", { label: field.label })}
                        title={t("builder.formStudio.hideField")}
                        onClick={() => {
                          if (!hiddenFieldIds.includes(field.id)) {
                            onChangeHiddenFieldIds([...hiddenFieldIds, field.id]);
                          }
                        }}
                        className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                      >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      data-testid={`studio-palette-add-${field.apiName}`}
                      aria-label={t("builder.formStudio.quickAddAria", { label: field.label })}
                      onClick={() => placeFieldInZone(field.id, effectiveTargetZone, "palette")}
                      className="h-7 w-7 shrink-0 p-0"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {onChangeHiddenFieldIds && (
          <div data-testid="studio-hidden-fields-section" className="border-t border-border pt-2.5">
            <button
              type="button"
              onClick={() => setHiddenExpanded((prev) => !prev)}
              aria-expanded={hiddenExpanded}
              data-testid="studio-hidden-fields-toggle"
              className="flex w-full items-center justify-between gap-2 rounded px-1 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            >
              <span className="flex items-center gap-1.5">
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 transition-transform",
                    !hiddenExpanded && "-rotate-90",
                  )}
                  aria-hidden="true"
                />
                <span>{t("builder.formStudio.hiddenFieldsTitle")}</span>
              </span>
              <Badge variant="secondary" className="tabular-nums">
                {hiddenFields.length}
              </Badge>
            </button>

            {hiddenExpanded && (
              <div className="mt-2 space-y-1.5">
                {hiddenFields.length === 0 ? (
                  <p className="rounded border border-dashed border-border p-2.5 text-center text-[11px] text-muted-foreground">
                    {t("builder.formStudio.hiddenFieldsEmpty")}
                  </p>
                ) : (
                  hiddenFields.map((field) => {
                    const warnRequired = isRequiredWithoutDefault(field);
                    return (
                      <div
                        key={field.id}
                        data-testid={`studio-hidden-field-${field.apiName}`}
                        className="rounded-md border border-border/80 bg-background/80 px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-muted-foreground">
                              {field.label}
                            </div>
                            <code className="block truncate font-mono text-[10px] text-muted-foreground">
                              {field.apiName}
                            </code>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={disabled}
                            data-testid={`studio-hidden-unhide-${field.apiName}`}
                            aria-label={t("builder.formStudio.unhideFieldAria", {
                              label: field.label,
                            })}
                            title={t("builder.formStudio.unhideField")}
                            onClick={() =>
                              onChangeHiddenFieldIds(hiddenFieldIds.filter((id) => id !== field.id))
                            }
                            className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                        {warnRequired && (
                          <div
                            role="status"
                            data-testid={`studio-hidden-required-warning-${field.apiName}`}
                            className="mt-1.5 flex items-start gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-800 dark:border-amber-400/40 dark:bg-amber-950/60 dark:text-amber-200"
                          >
                            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>{t("builder.formStudio.hiddenRequiredWarning")}</span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Center Live Lunar Form Sheet Canvas */}
      <div
        data-testid="studio-live-canvas"
        className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
          <h3 className="text-sm font-semibold">{t("builder.formStudio.canvasTitle")}</h3>
          <span className="text-xs text-muted-foreground">
            {t("builder.formLayout.fieldCount", {
              count: activeFields.length - unplacedFields.length,
            })}
          </span>
        </div>

        {/* Header Zone */}
        <section
          data-testid="studio-zone-header"
          onClick={() => setTargetZone({ kind: "header" })}
          onDragOver={(e) => handleZoneDragOver(e, { kind: "header" })}
          onDragLeave={() => setDragOverZoneKey((prev) => (prev === "header" ? null : prev))}
          onDrop={(e) => handleZoneDrop(e, { kind: "header" })}
          className={cn(
            "space-y-3 rounded-md border p-3.5 transition-colors",
            dragOverZoneKey === "header"
              ? "border-dashed border-primary bg-primary/5"
              : activeTargetKey === "header"
                ? "border-primary/60 bg-muted/10"
                : "border-border bg-muted/5",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-semibold">{t("builder.formLayout.headerHeading")}</h4>
              {activeTargetKey === "header" && (
                <Badge variant="secondary" className="text-[10px]">
                  {t("builder.formStudio.targetBadge")}
                </Badge>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {t("builder.formLayout.fieldCount", { count: headerFieldIds.length })}
            </span>
          </div>

          {headerFieldIds.length === 0 ? (
            <p className="rounded border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
              {t("builder.formStudio.headerDropHint")}
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {headerFieldIds.map((fid, idx) => {
                const field = fieldsById.get(fid);
                return (
                  <li
                    key={fid}
                    draggable={!disabled}
                    onDragStart={(e) =>
                      handleDragStart(e, { fieldId: fid, source: { kind: "header" } })
                    }
                    data-testid={`studio-header-chip-${fid}`}
                    className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs shadow-xs"
                  >
                    <GripVertical
                      className="h-3 w-3 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="font-medium">{field?.label ?? fid}</span>
                    {field && (
                      <Badge variant="outline" className="px-1 py-0 text-[10px]">
                        {getFieldWidget(field)}
                      </Badge>
                    )}
                    <div className="ms-1 flex items-center gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || idx === 0}
                        aria-label={t("builder.formLayout.moveUp")}
                        onClick={() => onChangeHeader(moveItem(headerFieldIds, idx, -1))}
                        className="h-6 w-6 p-0"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled || idx === headerFieldIds.length - 1}
                        aria-label={t("builder.formLayout.moveDown")}
                        onClick={() => onChangeHeader(moveItem(headerFieldIds, idx, 1))}
                        className="h-6 w-6 p-0"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={disabled}
                        aria-label={t("builder.formLayout.removeField")}
                        onClick={() => onChangeHeader(headerFieldIds.filter((id) => id !== fid))}
                        className="h-6 w-6 p-0"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("builder.formLayout.selectField")}
              data-testid="layout-header-field-select"
              value={headerPickId}
              disabled={disabled || unplacedFields.length === 0}
              onChange={(e) => setHeaderPickId(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value="">{t("builder.formLayout.selectField")}</option>
              {unplacedFields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || !headerPickId}
              data-testid="layout-header-add-btn"
              onClick={() => {
                if (!headerPickId) return;
                onChangeHeader([...headerFieldIds, headerPickId]);
                setHeaderPickId("");
              }}
            >
              <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("builder.formLayout.addField")}</span>
            </Button>
          </div>
        </section>

        {/* Sections Zone */}
        <section data-testid="studio-zone-sections" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{t("builder.formLayout.sectionsHeading")}</h4>
            <div className="flex items-center gap-2">
              <Input
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder={t("builder.formLayout.sectionTitlePlaceholder")}
                data-testid="new-section-title-input"
                className="h-8 w-44 text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || newSectionTitle.trim().length === 0}
                data-testid="add-layout-section-btn"
                onClick={handleAddSection}
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.formLayout.addSection")}</span>
              </Button>
            </div>
          </div>

          {sections.length === 0 && (
            <p className="rounded border border-dashed border-border p-3 text-xs text-muted-foreground">
              {t("builder.formStudio.emptySections")}
            </p>
          )}

          {sections.map((sec, sIdx) => {
            const secZone: FormStudioZone = { kind: "section", sectionId: sec.id };
            const secKey = getZoneKey(secZone);
            const pickId = sectionPickIds[sec.id] ?? "";
            return (
              <div
                key={sec.id}
                data-testid={`layout-section-editor-${sIdx}`}
                onClick={() => setTargetZone(secZone)}
                onDragOver={(e) => handleZoneDragOver(e, secZone)}
                onDragLeave={() => setDragOverZoneKey((prev) => (prev === secKey ? null : prev))}
                onDrop={(e) => handleZoneDrop(e, secZone)}
                className={cn(
                  "space-y-3 rounded-md border p-3.5 transition-colors",
                  dragOverZoneKey === secKey
                    ? "border-dashed border-primary bg-primary/5"
                    : activeTargetKey === secKey
                      ? "border-primary/60 bg-muted/10"
                      : "border-border bg-muted/5",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Input
                      value={sec.title}
                      onChange={(e) =>
                        onChangeSections(
                          sections.map((item, idx) =>
                            idx === sIdx ? { ...item, title: e.target.value } : item,
                          ),
                        )
                      }
                      aria-label={t("builder.formLayout.sectionTitlePlaceholder")}
                      className="h-8 w-44 text-xs font-medium"
                    />
                    {activeTargetKey === secKey && (
                      <Badge variant="secondary" className="text-[10px]">
                        {t("builder.formStudio.targetBadge")}
                      </Badge>
                    )}
                    <Label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={Boolean(sec.collapsed)}
                        onChange={(e) =>
                          onChangeSections(
                            sections.map((item, idx) =>
                              idx === sIdx ? { ...item, collapsed: e.target.checked } : item,
                            ),
                          )
                        }
                        className="h-4 w-4 rounded border-input accent-primary"
                      />
                      <span>{t("builder.formLayout.collapsedByDefault")}</span>
                    </Label>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || sIdx === 0}
                      aria-label={t("builder.formLayout.moveUp")}
                      onClick={() => onChangeSections(moveItem(sections, sIdx, -1))}
                      className="h-7 w-7 p-0"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled || sIdx === sections.length - 1}
                      aria-label={t("builder.formLayout.moveDown")}
                      onClick={() => onChangeSections(moveItem(sections, sIdx, 1))}
                      className="h-7 w-7 p-0"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={disabled}
                      aria-label={t("builder.formLayout.deleteSection")}
                      onClick={() => onChangeSections(sections.filter((_, idx) => idx !== sIdx))}
                      className="h-7 w-7 p-0"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div
                  data-testid={`studio-section-drop-${sIdx}`}
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                >
                  {sec.fieldIds.length === 0 ? (
                    <p className="col-span-full rounded border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                      {t("builder.formStudio.sectionDropHint")}
                    </p>
                  ) : (
                    sec.fieldIds.map((fid, fIdx) => {
                      const field = fieldsById.get(fid);
                      const span = getFieldSpan(fid);
                      return (
                        <div
                          key={fid}
                          draggable={!disabled}
                          onDragStart={(e) => handleDragStart(e, { fieldId: fid, source: secZone })}
                          data-testid={`studio-field-card-${fid}`}
                          className={cn(
                            "rounded-md border border-border bg-background p-2.5 shadow-xs transition-colors",
                            span === 2 ? "sm:col-span-2" : "sm:col-span-1",
                            !disabled && "cursor-grab active:cursor-grabbing",
                          )}
                        >
                          <div className="flex flex-col gap-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <GripVertical
                                className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                              <span className="truncate text-xs font-medium text-foreground">
                                {field?.label ?? fid}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-end gap-0.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={disabled}
                                data-testid={`studio-field-width-${fid}`}
                                aria-label={t("builder.formStudio.toggleWidthAria", {
                                  label: field?.label ?? fid,
                                })}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSpan(fid);
                                }}
                                className="h-6 gap-1 px-1.5 text-[10px]"
                              >
                                <Columns2 className="h-3 w-3" aria-hidden="true" />
                                <span>
                                  {span === 2
                                    ? t("builder.formStudio.colTwo")
                                    : t("builder.formStudio.colOne")}
                                </span>
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled || fIdx === 0}
                                aria-label={t("builder.formLayout.moveUp")}
                                onClick={() =>
                                  onChangeSections(
                                    sections.map((item, idx) =>
                                      idx === sIdx
                                        ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, -1) }
                                        : item,
                                    ),
                                  )
                                }
                                className="h-6 w-6 p-0"
                              >
                                <ArrowUp className="h-3 w-3" aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled || fIdx === sec.fieldIds.length - 1}
                                aria-label={t("builder.formLayout.moveDown")}
                                onClick={() =>
                                  onChangeSections(
                                    sections.map((item, idx) =>
                                      idx === sIdx
                                        ? { ...item, fieldIds: moveItem(item.fieldIds, fIdx, 1) }
                                        : item,
                                    ),
                                  )
                                }
                                className="h-6 w-6 p-0"
                              >
                                <ArrowDown className="h-3 w-3" aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={disabled}
                                aria-label={t("builder.formLayout.removeField")}
                                onClick={() =>
                                  onChangeSections(
                                    sections.map((item, idx) =>
                                      idx === sIdx
                                        ? {
                                            ...item,
                                            fieldIds: item.fieldIds.filter((id) => id !== fid),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                className="h-6 w-6 p-0"
                              >
                                <X className="h-3 w-3" aria-hidden="true" />
                              </Button>
                            </div>
                          </div>
                          {field && <FieldWidgetPreview field={field} />}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={t("builder.formLayout.selectField")}
                    data-testid={`layout-section-field-select-${sIdx}`}
                    value={pickId}
                    disabled={disabled || unplacedFields.length === 0}
                    onChange={(e) =>
                      setSectionPickIds((prev) => ({ ...prev, [sec.id]: e.target.value }))
                    }
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                  >
                    <option value="">{t("builder.formLayout.selectField")}</option>
                    {unplacedFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={disabled || !pickId}
                    data-testid={`layout-section-add-btn-${sIdx}`}
                    onClick={() => {
                      if (!pickId) return;
                      onChangeSections(
                        sections.map((item, idx) =>
                          idx === sIdx ? { ...item, fieldIds: [...item.fieldIds, pickId] } : item,
                        ),
                      );
                      setSectionPickIds((prev) => ({ ...prev, [sec.id]: "" }));
                    }}
                  >
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t("builder.formLayout.addField")}</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </section>

        {/* Tabs Zone */}
        <section data-testid="studio-zone-tabs" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{t("builder.formLayout.tabsHeading")}</h4>
            <div className="flex items-center gap-2">
              <Input
                value={newTabTitle}
                onChange={(e) => setNewTabTitle(e.target.value)}
                placeholder={t("builder.formLayout.tabTitlePlaceholder")}
                data-testid="new-tab-title-input"
                className="h-8 w-44 text-xs"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled || newTabTitle.trim().length === 0}
                data-testid="add-layout-tab-btn"
                onClick={handleAddTab}
              >
                <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("builder.formLayout.addTab")}</span>
              </Button>
            </div>
          </div>

          {tabs.length === 0 ? (
            <p className="rounded border border-dashed border-border p-3 text-xs text-muted-foreground">
              {t("builder.formStudio.emptyTabs")}
            </p>
          ) : (
            <div className="space-y-3">
              {/* Interactive Tab Switcher */}
              <div
                role="tablist"
                data-testid="studio-tab-switcher"
                className="flex flex-wrap items-center gap-1 border-b border-border"
              >
                {tabs.map((tab, tIdx) => {
                  const isActive = tab.id === effectiveActiveTabId;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`studio-tab-trigger-${tIdx}`}
                      onClick={() => {
                        setActiveTabId(tab.id);
                        setTargetZone({ kind: "tab", tabId: tab.id });
                      }}
                      className={cn(
                        "-mb-px border-b-2 px-3 py-1.5 text-xs font-medium transition-colors",
                        isActive
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {tab.title}
                    </button>
                  );
                })}
              </div>

              {tabs.map((tab, tIdx) => {
                if (tab.id !== effectiveActiveTabId) return null;
                const tabZone: FormStudioZone = { kind: "tab", tabId: tab.id };
                const tabKey = getZoneKey(tabZone);
                const pickId = tabPickIds[tab.id] ?? "";
                return (
                  <div
                    key={tab.id}
                    data-testid={`layout-tab-editor-${tIdx}`}
                    onClick={() => setTargetZone(tabZone)}
                    onDragOver={(e) => handleZoneDragOver(e, tabZone)}
                    onDragLeave={() =>
                      setDragOverZoneKey((prev) => (prev === tabKey ? null : prev))
                    }
                    onDrop={(e) => handleZoneDrop(e, tabZone)}
                    className={cn(
                      "space-y-3 rounded-md border p-3.5 transition-colors",
                      dragOverZoneKey === tabKey
                        ? "border-dashed border-primary bg-primary/5"
                        : activeTargetKey === tabKey
                          ? "border-primary/60 bg-muted/10"
                          : "border-border bg-muted/5",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Input
                          value={tab.title}
                          onChange={(e) =>
                            onChangeTabs(
                              tabs.map((item, idx) =>
                                idx === tIdx ? { ...item, title: e.target.value } : item,
                              ),
                            )
                          }
                          aria-label={t("builder.formLayout.tabTitlePlaceholder")}
                          className="h-8 w-44 text-xs font-medium"
                        />
                        {activeTargetKey === tabKey && (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("builder.formStudio.targetBadge")}
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled || tIdx === 0}
                          aria-label={t("builder.formLayout.moveUp")}
                          onClick={() => onChangeTabs(moveItem(tabs, tIdx, -1))}
                          className="h-7 w-7 p-0"
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled || tIdx === tabs.length - 1}
                          aria-label={t("builder.formLayout.moveDown")}
                          onClick={() => onChangeTabs(moveItem(tabs, tIdx, 1))}
                          className="h-7 w-7 p-0"
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={disabled}
                          aria-label={t("builder.formLayout.deleteTab")}
                          onClick={() => onChangeTabs(tabs.filter((_, idx) => idx !== tIdx))}
                          className="h-7 w-7 p-0"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    <div
                      data-testid={`studio-tab-drop-${tIdx}`}
                      className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                    >
                      {tab.fieldIds.length === 0 ? (
                        <p className="col-span-full rounded border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                          {t("builder.formStudio.tabDropHint")}
                        </p>
                      ) : (
                        tab.fieldIds.map((fid, fIdx) => {
                          const field = fieldsById.get(fid);
                          const span = getFieldSpan(fid);
                          return (
                            <div
                              key={fid}
                              draggable={!disabled}
                              onDragStart={(e) =>
                                handleDragStart(e, { fieldId: fid, source: tabZone })
                              }
                              data-testid={`studio-field-card-${fid}`}
                              className={cn(
                                "rounded-md border border-border bg-background p-2.5 shadow-xs",
                                span === 2 ? "sm:col-span-2" : "sm:col-span-1",
                                !disabled && "cursor-grab active:cursor-grabbing",
                              )}
                            >
                              <div className="flex flex-col gap-1.5">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <GripVertical
                                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate text-xs font-medium text-foreground">
                                    {field?.label ?? fid}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-end gap-0.5">
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={disabled}
                                    data-testid={`studio-field-width-${fid}`}
                                    aria-label={t("builder.formStudio.toggleWidthAria", {
                                      label: field?.label ?? fid,
                                    })}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSpan(fid);
                                    }}
                                    className="h-6 gap-1 px-1.5 text-[10px]"
                                  >
                                    <Columns2 className="h-3 w-3" aria-hidden="true" />
                                    <span>
                                      {span === 2
                                        ? t("builder.formStudio.colTwo")
                                        : t("builder.formStudio.colOne")}
                                    </span>
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={disabled || fIdx === 0}
                                    aria-label={t("builder.formLayout.moveUp")}
                                    onClick={() =>
                                      onChangeTabs(
                                        tabs.map((item, idx) =>
                                          idx === tIdx
                                            ? {
                                                ...item,
                                                fieldIds: moveItem(item.fieldIds, fIdx, -1),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                    className="h-6 w-6 p-0"
                                  >
                                    <ArrowUp className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={disabled || fIdx === tab.fieldIds.length - 1}
                                    aria-label={t("builder.formLayout.moveDown")}
                                    onClick={() =>
                                      onChangeTabs(
                                        tabs.map((item, idx) =>
                                          idx === tIdx
                                            ? {
                                                ...item,
                                                fieldIds: moveItem(item.fieldIds, fIdx, 1),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                    className="h-6 w-6 p-0"
                                  >
                                    <ArrowDown className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    disabled={disabled}
                                    aria-label={t("builder.formLayout.removeField")}
                                    onClick={() =>
                                      onChangeTabs(
                                        tabs.map((item, idx) =>
                                          idx === tIdx
                                            ? {
                                                ...item,
                                                fieldIds: item.fieldIds.filter((id) => id !== fid),
                                              }
                                            : item,
                                        ),
                                      )
                                    }
                                    className="h-6 w-6 p-0"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </Button>
                                </div>
                              </div>
                              {field && <FieldWidgetPreview field={field} />}
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={t("builder.formLayout.selectField")}
                        data-testid={`layout-tab-field-select-${tIdx}`}
                        value={pickId}
                        disabled={disabled || unplacedFields.length === 0}
                        onChange={(e) =>
                          setTabPickIds((prev) => ({ ...prev, [tab.id]: e.target.value }))
                        }
                        className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                      >
                        <option value="">{t("builder.formLayout.selectField")}</option>
                        {unplacedFields.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled || !pickId}
                        data-testid={`layout-tab-add-btn-${tIdx}`}
                        onClick={() => {
                          if (!pickId) return;
                          onChangeTabs(
                            tabs.map((item, idx) =>
                              idx === tIdx
                                ? { ...item, fieldIds: [...item.fieldIds, pickId] }
                                : item,
                            ),
                          );
                          setTabPickIds((prev) => ({ ...prev, [tab.id]: "" }));
                        }}
                      >
                        <Plus className="me-1 h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t("builder.formLayout.addField")}</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
