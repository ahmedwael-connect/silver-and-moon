import { z } from "zod";
import { ModelLedgerConfigSchema } from "./ledger.js";
import { ModelViewConfigSchema } from "./view-config.js";
import { FilterNodeSchema } from "./filter-ast.js";

export const FIELD_TYPES = [
  "text",
  "number",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "select",
  "image",
  "file",
  "many_to_one",
  "one_to_many",
  "many_to_many",
] as const;

export const FieldTypeSchema = z.enum(FIELD_TYPES);
export type FieldType = z.infer<typeof FieldTypeSchema>;

export const RELATION_KINDS = ["many_to_one", "one_to_many", "many_to_many"] as const;
export const RelationKindSchema = z.enum(RELATION_KINDS);
export type RelationKind = z.infer<typeof RelationKindSchema>;

export const ON_DELETE_ACTIONS = ["restrict", "set_null", "cascade"] as const;
export const OnDeleteSchema = z.enum(ON_DELETE_ACTIONS);
export type OnDeleteAction = z.infer<typeof OnDeleteSchema>;

export const API_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

export const RESERVED_FIELD_NAMES = [
  "id",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
] as const;

export const ApiNameSchema = z
  .string()
  .regex(
    API_NAME_PATTERN,
    "Must start with a lowercase letter, contain only [a-z0-9_], and be 1-40 characters",
  );

export const PRESET_APP_ICONS = [
  "AppWindow",
  "BarChart3",
  "Box",
  "Briefcase",
  "Building2",
  "Calculator",
  "Calendar",
  "CheckSquare",
  "ClipboardList",
  "Clock",
  "Coins",
  "Compass",
  "Contact",
  "CreditCard",
  "Database",
  "FileSpreadsheet",
  "FileText",
  "FolderKanban",
  "Globe",
  "Handshake",
  "Headphones",
  "HeartPulse",
  "Home",
  "Inbox",
  "Layers",
  "LayoutGrid",
  "LifeBuoy",
  "LineChart",
  "Lock",
  "Mail",
  "MapPin",
  "Megaphone",
  "MessageSquare",
  "Package",
  "Percent",
  "PieChart",
  "Receipt",
  "Repeat",
  "Scale",
  "Send",
  "Server",
  "Settings",
  "ShieldCheck",
  "ShoppingBag",
  "ShoppingCart",
  "Sparkles",
  "Store",
  "Tag",
  "Truck",
  "Users",
  "Wallet",
  "Warehouse",
  "Wrench",
] as const;
export type PresetAppIcon = (typeof PRESET_APP_ICONS)[number];
export const PresetAppIconSchema = z.enum(PRESET_APP_ICONS);

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
export const HexColorSchema = z
  .string()
  .regex(HEX_COLOR_PATTERN, "Color must be a 6-digit hex code (e.g. #0f172a)");

export const MAX_APP_ICON_BYTES = 256 * 1024;
export const ALLOWED_APP_ICON_MIME_TYPES = ["image/png", "image/webp", "image/jpeg"] as const;
export type AllowedAppIconMimeType = (typeof ALLOWED_APP_ICON_MIME_TYPES)[number];

export const PresetAppIconConfigSchema = z.object({
  kind: z.literal("preset"),
  icon: PresetAppIconSchema,
  color: HexColorSchema.default("#ffffff"),
  bgColor: HexColorSchema.default("#0f172a"),
  pinned: z.boolean().optional(),
});
export type PresetAppIconConfig = z.infer<typeof PresetAppIconConfigSchema>;

export const UploadAppIconConfigSchema = z.object({
  kind: z.literal("upload"),
  mimeType: z.enum(ALLOWED_APP_ICON_MIME_TYPES),
  dataBase64: z.string().min(1, "Icon image data is required").max(400_000),
  bgColor: HexColorSchema.optional(),
  pinned: z.boolean().optional(),
});
export type UploadAppIconConfig = z.infer<typeof UploadAppIconConfigSchema>;

export const AppIconConfigSchema = z.discriminatedUnion("kind", [
  PresetAppIconConfigSchema,
  UploadAppIconConfigSchema,
]);
export type AppIconConfig = z.infer<typeof AppIconConfigSchema>;

export const CreateAppInputSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1, "Label is required").max(120),
  iconConfig: AppIconConfigSchema.nullable().optional(),
});
export type CreateAppInput = z.input<typeof CreateAppInputSchema>;

export const UpdateAppInputSchema = z
  .object({
    label: z.string().trim().min(1, "Label is required").max(120).optional(),
    iconConfig: AppIconConfigSchema.nullable().optional(),
    defaultDashboardId: z.string().min(1).nullable().optional(),
  })
  .refine(
    (v) =>
      v.label !== undefined || v.iconConfig !== undefined || v.defaultDashboardId !== undefined,
    {
      message: "At least one of label, iconConfig, or defaultDashboardId must be provided",
    },
  );
export type UpdateAppInput = z.infer<typeof UpdateAppInputSchema>;

export const SELECT_OPTION_COLORS = [
  "default",
  "success",
  "warning",
  "info",
  "destructive",
  "secondary",
] as const;
export const SelectOptionColorSchema = z.enum(SELECT_OPTION_COLORS);
export type SelectOptionColor = z.infer<typeof SelectOptionColorSchema>;

export const IMAGE_FIELD_SHAPES = ["square", "circle"] as const;
export const ImageFieldShapeSchema = z.enum(IMAGE_FIELD_SHAPES);
export type ImageFieldShape = z.infer<typeof ImageFieldShapeSchema>;

export const SelectOptionSchema = z.object({
  value: z.string().trim().min(1, "Option value is required").max(80),
  label: z.string().trim().min(1, "Option label is required").max(120),
  color: SelectOptionColorSchema.optional(),
});
export type SelectOption = z.infer<typeof SelectOptionSchema>;

export const CreateFieldInputSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1, "Label is required").max(120),
  type: FieldTypeSchema,
  required: z.boolean().optional().default(false),
  unique: z.boolean().optional().default(false),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  readableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
  writableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
});
export type CreateFieldInput = z.input<typeof CreateFieldInputSchema>;
export type ParsedCreateFieldInput = z.infer<typeof CreateFieldInputSchema>;

export const MODEL_SCOPES = ["shared", "company"] as const;
export const ModelScopeSchema = z.enum(MODEL_SCOPES);
export type ModelScope = z.infer<typeof ModelScopeSchema>;

export const CreateModelInputSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1, "Label is required").max(120),
  scope: ModelScopeSchema,
  fields: z.array(CreateFieldInputSchema).default([]),
});
export type CreateModelInput = z.input<typeof CreateModelInputSchema>;
export type ParsedCreateModelInput = z.infer<typeof CreateModelInputSchema>;

export interface AppDto {
  id: string;
  apiName: string;
  label: string;
  version: string;
  physicalSchema: string;
  iconConfig?: AppIconConfig | null;
  defaultDashboardId?: string | null;
  isLocked?: boolean;
  publisherKeyId?: string | null;
  publisherName?: string | null;
  requiresLicense?: boolean;
  createdAt: string;
}

export interface RelationDto {
  fieldId: string;
  targetModelId: string;
  onDelete: OnDeleteAction;
  kind?: RelationKind;
  inverseFieldId?: string | null;
  junctionTable?: string | null;
  targetModelApiName?: string;
  targetModelLabel?: string;
  targetAppApiName?: string;
}

export interface FieldDto {
  id: string;
  modelId: string;
  apiName: string;
  label: string;
  type: FieldType;
  required: boolean;
  unique: boolean;
  config: Record<string, unknown>;
  position: number;
  status: string;
  physicalColumn: string;
  readableRoles?: string[] | null;
  writableRoles?: string[] | null;
  packageManaged?: boolean;
  createdAt: string;
  relation?: RelationDto;
}

export const FIELD_WIDGETS = [
  "text",
  "textarea",
  "richtext",
  "email",
  "url",
  "phone",
  "color",
  "currency_code",
  "number",
  "progress",
  "percentage",
  "rating",
  "decimal",
  "currency",
  "checkbox",
  "switch",
  "date",
  "datetime",
  "select",
  "radio",
  "pills",
  "badge",
  "image",
  "file",
  "many_to_one",
  "table",
  "cards",
  "tags",
  "checkboxes",
] as const;

export const FieldWidgetSchema = z.enum(FIELD_WIDGETS);
export type FieldWidget = z.infer<typeof FieldWidgetSchema>;

export const WIDGETS_BY_FIELD_TYPE: Record<FieldType, readonly FieldWidget[]> = {
  text: ["text", "textarea", "richtext", "email", "url", "phone", "color", "currency_code"],
  number: ["number", "progress", "percentage", "rating"],
  decimal: ["decimal", "currency", "progress", "percentage", "rating"],
  boolean: ["checkbox", "switch"],
  date: ["date"],
  datetime: ["datetime"],
  select: ["select", "radio", "pills", "badge"],
  image: ["image"],
  file: ["file"],
  many_to_one: ["many_to_one"],
  one_to_many: ["table", "cards"],
  many_to_many: ["tags", "checkboxes"],
};

export const FieldWidthSchema = z.enum(["half", "full"]);
export type FieldWidth = z.infer<typeof FieldWidthSchema>;

export const FieldHeightSchema = z.enum(["compact", "normal", "tall"]);
export type FieldHeight = z.infer<typeof FieldHeightSchema>;

export const FieldFontSizeSchema = z.enum(["normal", "large", "hero"]);
export type FieldFontSize = z.infer<typeof FieldFontSizeSchema>;

export const FieldDisplayStyleSchema = z
  .object({
    width: FieldWidthSchema.optional(),
    height: FieldHeightSchema.optional(),
    fontSize: FieldFontSizeSchema.optional(),
  })
  .strict();
export type FieldDisplayStyle = z.infer<typeof FieldDisplayStyleSchema>;

export const FormLayoutSectionSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    title: z.string().trim().min(1).max(120),
    collapsed: z.boolean().optional(),
    fieldIds: z.array(z.string().min(1)).max(100),
  })
  .strict();
export type FormLayoutSection = z.infer<typeof FormLayoutSectionSchema>;

export const FormLayoutTabSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    title: z.string().trim().min(1).max(120),
    fieldIds: z.array(z.string().min(1)).max(100),
  })
  .strict();
export type FormLayoutTab = z.infer<typeof FormLayoutTabSchema>;

export const FormLayoutSchema = z
  .object({
    headerFieldIds: z.array(z.string().min(1)).max(20).optional(),
    hiddenFieldIds: z.array(z.string().min(1)).max(100).optional(),
    sections: z.array(FormLayoutSectionSchema).max(30).optional(),
    tabs: z.array(FormLayoutTabSchema).max(20).optional(),
    fieldSpans: z.record(z.string().min(1), z.union([z.literal(1), z.literal(2)])).optional(),
  })
  .strict();
export type FormLayout = z.infer<typeof FormLayoutSchema>;

export const STAT_BUTTON_METRICS = ["count", "sum", "avg"] as const;
export const StatButtonMetricSchema = z.enum(STAT_BUTTON_METRICS);
export type StatButtonMetric = z.infer<typeof StatButtonMetricSchema>;

export const STAT_BUTTON_METRIC_FORMATS = ["number", "currency", "percent"] as const;
export const StatButtonMetricFormatSchema = z.enum(STAT_BUTTON_METRIC_FORMATS);
export type StatButtonMetricFormat = z.infer<typeof StatButtonMetricFormatSchema>;

export const STAT_BUTTON_ACCENTS = [
  "default",
  "primary",
  "emerald",
  "amber",
  "rose",
  "violet",
] as const;
export const StatButtonAccentSchema = z.enum(STAT_BUTTON_ACCENTS);
export type StatButtonAccent = z.infer<typeof StatButtonAccentSchema>;

export const StatButtonOverrideSchema = z
  .object({
    appApiName: ApiNameSchema,
    modelApiName: ApiNameSchema,
    filterFieldApiName: ApiNameSchema,
    label: z.string().trim().min(1).max(80).optional(),
    icon: z.string().trim().min(1).max(60).optional(),
    hidden: z.boolean().optional(),
    position: z.number().int().min(0).max(1000).optional(),
    domain: FilterNodeSchema.nullable().optional(),
    visibleWhen: FilterNodeSchema.nullable().optional(),
    hideWhenZero: z.boolean().optional(),
    isCustom: z.boolean().optional(),
    metric: StatButtonMetricSchema.optional(),
    metricField: ApiNameSchema.optional(),
    metricFormat: StatButtonMetricFormatSchema.optional(),
    accent: StatButtonAccentSchema.optional(),
    openSingleDirectly: z.boolean().optional(),
  })
  .strict();
export type StatButtonOverride = z.infer<typeof StatButtonOverrideSchema>;

export const MAX_DEFAULT_COLUMNS = 12;
export const MAX_DISPLAY_TEMPLATE_LENGTH = 200;

export const ModelSettingsSchema = z
  .object({
    displayFieldId: z.string().min(1).optional(),
    displayTemplate: z.string().trim().min(1).max(MAX_DISPLAY_TEMPLATE_LENGTH).optional(),
    defaultColumnIds: z.array(z.string().min(1)).min(1).max(MAX_DEFAULT_COLUMNS).optional(),
    softDelete: z.boolean().optional(),
    formLayout: FormLayoutSchema.optional(),
    statButtons: z.array(StatButtonOverrideSchema).max(20).optional(),
    ledgerConfig: ModelLedgerConfigSchema.nullable().optional(),
    viewConfig: ModelViewConfigSchema.nullable().optional(),
  })
  .strict();
export type ModelSettings = z.infer<typeof ModelSettingsSchema>;

export const UpdateModelSettingsInputSchema = z
  .object({
    baseRevision: z.number().int().min(0),
    displayFieldId: z.string().min(1).nullable().optional(),
    displayTemplate: z.string().trim().max(MAX_DISPLAY_TEMPLATE_LENGTH).nullable().optional(),
    defaultColumnIds: z.array(z.string().min(1)).nullable().optional(),
    softDelete: z.boolean().optional(),
    formLayout: FormLayoutSchema.nullable().optional(),
    statButtons: z.array(StatButtonOverrideSchema).max(20).nullable().optional(),
    ledgerConfig: ModelLedgerConfigSchema.nullable().optional(),
    viewConfig: ModelViewConfigSchema.nullable().optional(),
  })
  .strict();
export type UpdateModelSettingsInput = z.input<typeof UpdateModelSettingsInputSchema>;

export interface DisplayTemplateFieldRef {
  apiName: string;
  type?: FieldType;
}

const DISPLAY_TEMPLATE_TOKEN_RE = /\{([a-z][a-z0-9_]{0,39})\}/g;

/**
 * Extracts unique `{field_api_name}` placeholder names from a composite display template.
 */
export function extractDisplayTemplatePlaceholders(template: string): string[] {
  const tokens: string[] = [];
  const seen = new Set<string>();
  const re = new RegExp(DISPLAY_TEMPLATE_TOKEN_RE.source, "g");
  let match = re.exec(template);
  while (match !== null) {
    const name = match[1];
    if (name && !seen.has(name)) {
      seen.add(name);
      tokens.push(name);
    }
    match = re.exec(template);
  }
  return tokens;
}

/**
 * Formats a composite display template (e.g. `"{number} — {customer_id}"`) against a record.
 * Returns `null` when the template is blank or every placeholder resolves to an empty value.
 */
export function formatDisplayTemplate(
  template: string,
  record: Record<string, unknown>,
  fields?: readonly DisplayTemplateFieldRef[],
  expandedRelations?: Record<string, string | null | undefined>,
): string | null {
  if (!template || template.trim().length === 0) {
    return null;
  }
  const fieldByName = new Map<string, DisplayTemplateFieldRef>();
  if (fields) {
    for (const f of fields) {
      fieldByName.set(f.apiName, f);
    }
  }
  let hasAnyValue = false;
  const rendered = template.replace(DISPLAY_TEMPLATE_TOKEN_RE, (_full, name: string) => {
    const rawVal = record[name];
    if (rawVal === null || rawVal === undefined) {
      return "";
    }
    if (typeof rawVal === "object" && !Array.isArray(rawVal)) {
      const obj = rawVal as Record<string, unknown>;
      if (typeof obj.name === "string" && obj.name.trim().length > 0) {
        hasAnyValue = true;
        return obj.name.trim();
      }
      for (const [k, v] of Object.entries(obj)) {
        if (
          k !== "id" &&
          k !== "companyId" &&
          k !== "createdAt" &&
          k !== "updatedAt" &&
          k !== "createdBy" &&
          k !== "updatedBy" &&
          typeof v === "string" &&
          v.trim().length > 0
        ) {
          hasAnyValue = true;
          return v.trim();
        }
      }
      if (typeof obj.id === "string" && obj.id.length > 0) {
        hasAnyValue = true;
        return obj.id.slice(0, 8);
      }
      return "";
    }
    const fieldMeta = fieldByName.get(name);
    if (typeof rawVal === "string" && expandedRelations) {
      const byField = fieldMeta?.type === "many_to_one" ? expandedRelations[name] : undefined;
      const byId = expandedRelations[rawVal];
      const resolved = byField ?? byId;
      if (typeof resolved === "string" && resolved.trim().length > 0) {
        hasAnyValue = true;
        return resolved.trim();
      }
    }
    const str = String(rawVal).trim();
    if (str.length > 0) {
      hasAnyValue = true;
      return str;
    }
    return "";
  });

  if (!hasAnyValue) {
    return null;
  }

  const cleaned = rendered
    .replace(/\s+/g, " ")
    .replace(/^[\s—–\-|,:/·•]+|[\s—–\-|,:/·•]+$/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export interface ModelDto {
  id: string;
  appId: string;
  apiName: string;
  label: string;
  scope: ModelScope;
  status: string;
  revision: number;
  settings?: ModelSettings;
  physicalSchema: string;
  physicalTable: string;
  packageManaged?: boolean;
  createdAt: string;
}

export interface ModelWithFieldsDto extends ModelDto {
  fields: FieldDto[];
}

export interface DriftDiscrepancy {
  kind:
    | "missing_schema"
    | "missing_table"
    | "missing_column"
    | "type_mismatch"
    | "nullability_mismatch"
    | "missing_unique_constraint"
    | "unique_scope_mismatch"
    | "missing_fk_constraint"
    | "fk_on_delete_mismatch"
    | "fk_company_scope_mismatch"
    | "missing_fk_index"
    | "missing_user_index"
    | "missing_junction_table"
    | "missing_rls"
    | "missing_force_rls"
    | "invalid_setting_reference";
  target: string;
  expected: string;
  actual: string;
}

export interface ModelVerificationReport {
  modelId: string;
  apiName: string;
  physicalSchema: string;
  physicalTable: string;
  clean: boolean;
  discrepancies: DriftDiscrepancy[];
}

export interface OverviewModelDto {
  id: string;
  apiName: string;
  label: string;
  scope: ModelScope;
  revision: number;
  fieldCount: number;
  packageManaged?: boolean;
}

export interface OverviewAppDto {
  id: string;
  apiName: string;
  label: string;
  iconConfig?: AppIconConfig | null;
  defaultDashboardId?: string | null;
  isLocked?: boolean;
  publisherKeyId?: string | null;
  publisherName?: string | null;
  requiresLicense?: boolean;
  models: OverviewModelDto[];
}

export interface MetaOverviewResponseDto {
  apps: OverviewAppDto[];
}

export const AppDtoSchema = z.object({
  id: z.string(),
  apiName: z.string(),
  label: z.string(),
  version: z.string(),
  physicalSchema: z.string(),
  iconConfig: AppIconConfigSchema.nullable().optional(),
  defaultDashboardId: z.string().nullable().optional(),
  isLocked: z.boolean().optional(),
  publisherKeyId: z.string().nullable().optional(),
  publisherName: z.string().nullable().optional(),
  requiresLicense: z.boolean().optional(),
  createdAt: z.string(),
});

export const RelationDtoSchema = z.object({
  fieldId: z.string(),
  targetModelId: z.string(),
  onDelete: OnDeleteSchema,
  kind: RelationKindSchema.optional(),
  inverseFieldId: z.string().nullable().optional(),
  junctionTable: z.string().nullable().optional(),
  targetModelApiName: z.string().optional(),
  targetModelLabel: z.string().optional(),
  targetAppApiName: z.string().optional(),
});

export const FieldDtoSchema = z.object({
  id: z.string(),
  modelId: z.string(),
  apiName: z.string(),
  label: z.string(),
  type: FieldTypeSchema,
  required: z.boolean(),
  unique: z.boolean(),
  config: z.record(z.string(), z.unknown()),
  position: z.number(),
  status: z.string(),
  physicalColumn: z.string(),
  readableRoles: z.array(z.string()).nullable().optional(),
  writableRoles: z.array(z.string()).nullable().optional(),
  packageManaged: z.boolean().optional(),
  createdAt: z.string(),
  relation: RelationDtoSchema.optional(),
});

export const ModelWithFieldsDtoSchema = z.object({
  id: z.string(),
  appId: z.string(),
  apiName: z.string(),
  label: z.string(),
  scope: ModelScopeSchema,
  status: z.string(),
  revision: z.number(),
  settings: ModelSettingsSchema.optional().default({}),
  physicalSchema: z.string(),
  physicalTable: z.string(),
  packageManaged: z.boolean().optional(),
  createdAt: z.string(),
  fields: z.array(FieldDtoSchema),
});

export const DriftDiscrepancySchema = z.object({
  kind: z.enum([
    "missing_schema",
    "missing_table",
    "missing_column",
    "type_mismatch",
    "nullability_mismatch",
    "missing_unique_constraint",
    "unique_scope_mismatch",
    "missing_fk_constraint",
    "fk_on_delete_mismatch",
    "fk_company_scope_mismatch",
    "missing_fk_index",
    "missing_user_index",
    "missing_junction_table",
    "missing_rls",
    "missing_force_rls",
    "invalid_setting_reference",
  ]),
  target: z.string(),
  expected: z.string(),
  actual: z.string(),
});

export const ModelVerificationReportSchema = z.object({
  modelId: z.string(),
  apiName: z.string(),
  physicalSchema: z.string(),
  physicalTable: z.string(),
  clean: z.boolean(),
  discrepancies: z.array(DriftDiscrepancySchema),
});

export const OverviewModelDtoSchema = z.object({
  id: z.string(),
  apiName: z.string(),
  label: z.string(),
  scope: ModelScopeSchema,
  revision: z.number(),
  fieldCount: z.number(),
  packageManaged: z.boolean().optional(),
});

export const OverviewAppDtoSchema = z.object({
  id: z.string(),
  apiName: z.string(),
  label: z.string(),
  iconConfig: AppIconConfigSchema.nullable().optional(),
  defaultDashboardId: z.string().nullable().optional(),
  isLocked: z.boolean().optional(),
  publisherKeyId: z.string().nullable().optional(),
  publisherName: z.string().nullable().optional(),
  requiresLicense: z.boolean().optional(),
  models: z.array(OverviewModelDtoSchema),
});

export const MetaOverviewResponseSchema = z.object({
  apps: z.array(OverviewAppDtoSchema),
});
