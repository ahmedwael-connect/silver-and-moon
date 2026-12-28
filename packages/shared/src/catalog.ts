import { z } from "zod";
import { AppMenuTreeNodeDtoSchema } from "./app-menus.js";
import { CatalogActionSchema } from "./actions.js";
import { CatalogActivityTypeSchema } from "./chatter.js";
import { CatalogCustomViewSchema } from "./custom-views.js";
import { CurrencyDtoSchema } from "./currencies.js";
import { FilterNodeSchema } from "./filter-ast.js";
import { ModelLedgerConfigSchema } from "./ledger.js";
import { ModelViewConfigSchema } from "./view-config.js";
import {
  AppIconConfigSchema,
  FieldTypeSchema,
  ModelScopeSchema,
  RelationKindSchema,
  StatButtonAccentSchema,
  StatButtonMetricFormatSchema,
  StatButtonMetricSchema,
} from "./metadata.js";
import { CatalogPrintTemplateSchema } from "./print-templates.js";
import { CatalogUiRuleSchema } from "./rules.js";
import { CatalogWizardSchema } from "./wizards.js";
import { CatalogWorkflowSchema } from "./workflows.js";

export const CatalogPermissionsSchema = z.object({
  read: z.boolean(),
  create: z.boolean(),
  update: z.boolean(),
  delete: z.boolean(),
});
export type CatalogPermissions = z.infer<typeof CatalogPermissionsSchema>;

export const CatalogRelationSchema = z.object({
  app: z.string(),
  model: z.string(),
  targetReadable: z.boolean(),
  kind: RelationKindSchema.optional(),
  inverseField: z.string().optional(),
  columns: z.array(z.string()).optional(),
  sumColumns: z.array(z.string()).optional(),
});
export type CatalogRelation = z.infer<typeof CatalogRelationSchema>;

export const CatalogFieldSchema = z.object({
  apiName: z.string(),
  label: z.string(),
  type: FieldTypeSchema,
  required: z.boolean(),
  unique: z.boolean(),
  position: z.number().int(),
  config: z.record(z.string(), z.unknown()),
  defaultValue: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  autoSequence: z.boolean().optional(),
  readableRoles: z.array(z.string()).nullable().optional(),
  writableRoles: z.array(z.string()).nullable().optional(),
  readonly: z.boolean().optional(),
  extensionSourceApp: z.string().optional(),
  relation: CatalogRelationSchema.optional(),
});
export type CatalogField = z.infer<typeof CatalogFieldSchema>;

export const CatalogFormLayoutSectionSchema = z.object({
  id: z.string(),
  title: z.string(),
  collapsed: z.boolean().optional(),
  fields: z.array(z.string()),
});
export type CatalogFormLayoutSection = z.infer<typeof CatalogFormLayoutSectionSchema>;

export const CatalogFormLayoutTabSchema = z.object({
  id: z.string(),
  title: z.string(),
  fields: z.array(z.string()),
});
export type CatalogFormLayoutTab = z.infer<typeof CatalogFormLayoutTabSchema>;

export const CatalogFormLayoutSchema = z.object({
  headerFields: z.array(z.string()).optional(),
  hiddenFields: z.array(z.string()).optional(),
  sections: z.array(CatalogFormLayoutSectionSchema).optional(),
  tabs: z.array(CatalogFormLayoutTabSchema).optional(),
  fieldSpans: z.record(z.string().min(1), z.union([z.literal(1), z.literal(2)])).optional(),
});
export type CatalogFormLayout = z.infer<typeof CatalogFormLayoutSchema>;

export const StatButtonSchema = z.object({
  key: z.string(),
  app: z.string(),
  model: z.string(),
  filterField: z.string(),
  label: z.string(),
  icon: z.string().optional(),
  position: z.number().int().optional(),
  domain: FilterNodeSchema.nullable().optional(),
  visibleWhen: FilterNodeSchema.nullable().optional(),
  hideWhenZero: z.boolean().optional(),
  isCustom: z.boolean().optional(),
  metric: StatButtonMetricSchema.optional(),
  metricField: z.string().optional(),
  metricFormat: StatButtonMetricFormatSchema.optional(),
  accent: StatButtonAccentSchema.optional(),
  openSingleDirectly: z.boolean().optional(),
});
export type StatButton = z.infer<typeof StatButtonSchema>;

export const RecordStatItemSchema = z.object({
  key: z.string(),
  app: z.string(),
  model: z.string(),
  filterField: z.string(),
  label: z.string(),
  icon: z.string().optional(),
  count: z.number().int().min(0),
  domain: FilterNodeSchema.nullable().optional(),
  metric: StatButtonMetricSchema.optional(),
  metricFormat: StatButtonMetricFormatSchema.optional(),
  metricValue: z.number().nullable().optional(),
  accent: StatButtonAccentSchema.optional(),
  openSingleDirectly: z.boolean().optional(),
  singleRecordId: z.string().nullable().optional(),
});
export type RecordStatItem = z.infer<typeof RecordStatItemSchema>;

export const RecordStatsResponseSchema = z.object({
  stats: z.array(RecordStatItemSchema),
});
export type RecordStatsResponse = z.infer<typeof RecordStatsResponseSchema>;

export const CatalogModelSchema = z.object({
  apiName: z.string(),
  label: z.string(),
  scope: ModelScopeSchema,
  revision: z.number().int(),
  displayField: z.string().nullable().optional(),
  displayTemplate: z.string().nullable().optional(),
  defaultColumns: z.array(z.string()).nullable().optional(),
  softDelete: z.boolean().optional(),
  formLayout: CatalogFormLayoutSchema.nullable().optional(),
  statButtons: z.array(StatButtonSchema).optional(),
  permissions: CatalogPermissionsSchema,
  fields: z.array(CatalogFieldSchema),
  uiRules: z.array(CatalogUiRuleSchema).optional(),
  actions: z.array(CatalogActionSchema).optional(),
  activityTypes: z.array(CatalogActivityTypeSchema).optional(),
  fieldChangeFields: z.array(z.string()).optional(),
  hasOnLoadScript: z.boolean().optional(),
  workflow: CatalogWorkflowSchema.nullable().optional(),
  workflows: z.array(CatalogWorkflowSchema).optional(),
  printTemplates: z.array(CatalogPrintTemplateSchema).optional(),
  ledgerConfig: ModelLedgerConfigSchema.nullable().optional(),
  viewConfig: ModelViewConfigSchema.nullable().optional(),
});
export type CatalogModel = z.infer<typeof CatalogModelSchema>;

export const CatalogAppSchema = z.object({
  apiName: z.string(),
  label: z.string(),
  iconConfig: AppIconConfigSchema.nullable().optional(),
  defaultDashboardId: z.string().nullable().optional(),
  models: z.array(CatalogModelSchema),
  wizards: z.array(CatalogWizardSchema).optional(),
  customViews: z.array(CatalogCustomViewSchema).optional(),
  menus: z.array(AppMenuTreeNodeDtoSchema).default([]),
  hasSettings: z.boolean().default(false),
});
export type CatalogApp = z.infer<typeof CatalogAppSchema>;

export const CatalogResponseSchema = z.object({
  apps: z.array(CatalogAppSchema),
  baseCurrencyCode: z.string().optional(),
  fiscalLockDate: z.string().nullable().optional(),
  currencies: z.array(CurrencyDtoSchema).optional(),
});
export type CatalogResponse = z.infer<typeof CatalogResponseSchema>;
