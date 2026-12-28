import {
  type CatalogField,
  type CatalogModel,
  type FieldDisplayStyle,
  type FieldType,
  type FieldWidget,
  WIDGETS_BY_FIELD_TYPE,
} from "@erp/shared";

export interface ResolvedFormSection {
  id: string;
  title: string;
  collapsed: boolean;
  fields: CatalogField[];
}

export interface ResolvedFormTab {
  id: string;
  title: string;
  fields: CatalogField[];
}

export interface ResolvedFormLayout {
  hasCustomLayout: boolean;
  headerFields: CatalogField[];
  sections: ResolvedFormSection[];
  tabs: ResolvedFormTab[];
  otherFields: CatalogField[];
  hiddenFields: CatalogField[];
}

export interface FieldStyleClasses {
  colSpanClass: string;
  heightClass: string;
  fontSizeClass: string;
  displayStyle: FieldDisplayStyle;
}

export function getAllowedWidgetsForType(type: FieldType): readonly FieldWidget[] {
  return WIDGETS_BY_FIELD_TYPE[type];
}

export function getFieldWidget(field: CatalogField): FieldWidget {
  const raw = field.config.widget;
  const allowed = WIDGETS_BY_FIELD_TYPE[field.type];
  if (typeof raw === "string" && allowed.includes(raw as FieldWidget)) {
    return raw as FieldWidget;
  }
  return allowed[0] ?? "text";
}

export function extractFieldDisplayStyle(field: CatalogField): FieldDisplayStyle {
  const raw = field.config.displayStyle;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const width = obj.width === "half" || obj.width === "full" ? obj.width : undefined;
  const height =
    obj.height === "compact" || obj.height === "normal" || obj.height === "tall"
      ? obj.height
      : undefined;
  const fontSize =
    obj.fontSize === "normal" || obj.fontSize === "large" || obj.fontSize === "hero"
      ? obj.fontSize
      : undefined;
  return {
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(fontSize ? { fontSize } : {}),
  };
}

export function getFieldStyleClasses(field: CatalogField): FieldStyleClasses {
  const displayStyle = extractFieldDisplayStyle(field);

  let colSpanClass = "lg:col-span-1";
  if (displayStyle.width === "full") {
    colSpanClass = "lg:col-span-2";
  } else if (displayStyle.width === "half") {
    colSpanClass = "lg:col-span-1";
  } else if (field.type === "one_to_many") {
    colSpanClass = "lg:col-span-2";
  }

  let heightClass = "";
  if (displayStyle.height === "compact") {
    heightClass = "min-h-8";
  } else if (displayStyle.height === "tall") {
    heightClass = "min-h-36";
  }

  let fontSizeClass = "";
  if (displayStyle.fontSize === "hero") {
    fontSizeClass = "text-2xl font-bold tracking-tight";
  } else if (displayStyle.fontSize === "large") {
    fontSizeClass = "text-lg font-semibold";
  }

  return {
    colSpanClass,
    heightClass,
    fontSizeClass,
    displayStyle,
  };
}

export function resolveFormLayout(model: CatalogModel): ResolvedFormLayout {
  const orderedFields = [...model.fields].sort((a, b) => a.position - b.position);
  const layout = model.formLayout;
  const hiddenSet = new Set(layout?.hiddenFields ?? []);
  const hiddenFields = orderedFields.filter((f) => hiddenSet.has(f.apiName));
  const hasAny =
    layout !== null &&
    layout !== undefined &&
    ((layout.headerFields?.length ?? 0) > 0 ||
      (layout.sections?.length ?? 0) > 0 ||
      (layout.tabs?.length ?? 0) > 0);

  if (!hasAny || !layout) {
    return {
      hasCustomLayout: false,
      headerFields: [],
      sections: [],
      tabs: [],
      otherFields: orderedFields.filter((f) => !hiddenSet.has(f.apiName)),
      hiddenFields,
    };
  }

  const byApi = new Map(orderedFields.map((f) => [f.apiName, f]));
  const placed = new Set<string>(hiddenSet);

  const resolveList = (apis: readonly string[] | undefined): CatalogField[] => {
    const out: CatalogField[] = [];
    for (const api of apis ?? []) {
      if (placed.has(api)) continue;
      const field = byApi.get(api);
      if (field) {
        placed.add(api);
        out.push(field);
      }
    }
    return out;
  };

  const headerFields = resolveList(layout.headerFields);
  const sections: ResolvedFormSection[] = (layout.sections ?? []).map((sec) => ({
    id: sec.id,
    title: sec.title,
    collapsed: Boolean(sec.collapsed),
    fields: resolveList(sec.fields),
  }));
  const tabs: ResolvedFormTab[] = (layout.tabs ?? []).map((tab) => ({
    id: tab.id,
    title: tab.title,
    fields: resolveList(tab.fields),
  }));
  const otherFields = orderedFields.filter((f) => !placed.has(f.apiName));

  return {
    hasCustomLayout: true,
    headerFields,
    sections,
    tabs,
    otherFields,
    hiddenFields,
  };
}
