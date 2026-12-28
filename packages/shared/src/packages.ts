import { z } from "zod";
import { ModelLedgerConfigSchema } from "./ledger.js";
import { ModelViewConfigSchema, RowDecorationRuleSchema } from "./view-config.js";
import { APP_MENU_KINDS } from "./app-menus.js";
import { SETTING_FIELD_TYPES, SettingOptionSchema } from "./app-settings.js";
import {
  ActionFormLocationSchema,
  ActionPermissionSchema,
  ActionPlacementSchema,
  ActionVariantSchema,
} from "./actions.js";
import { PackageCompatibilitySummarySchema, SdkVersionSchema } from "./compat.js";
import { DashboardWidgetSchema } from "./analytics.js";
import { SmappAutomationSchema } from "./automations.js";
import { SmappCustomViewSchema } from "./custom-views.js";
import { SmappDocConversionSchema } from "./doc-conversions.js";
import { FilterNodeSchema, RoleNameSchema } from "./data.js";
import { validateCronExpression } from "./jobs.js";
import {
  ApiNameSchema,
  AppIconConfigSchema,
  FieldTypeSchema,
  MAX_DEFAULT_COLUMNS,
  MAX_DISPLAY_TEMPLATE_LENGTH,
  ModelScopeSchema,
  OnDeleteSchema,
  RelationKindSchema,
  StatButtonOverrideSchema,
} from "./metadata.js";
import { PrintDesignDocumentSchema } from "./print-design.js";
import {
  PrintDirectionSchema,
  PrintOrientationSchema,
  PrintPaperSizeSchema,
} from "./print-templates.js";
import { StepClassSchema } from "./rebuild.js";
import { RuleKindSchema, UiRuleEffectSchema } from "./rules.js";
import { ScriptTriggerSchema } from "./scripting.js";
import { SequenceResetPeriodSchema } from "./sequences.js";
import { SavedViewConfigSchema } from "./views.js";
import { WizardFieldSchema } from "./wizards.js";

export const SMAPP_FORMAT_VERSION = 1 as const;

export const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
export const SemverSchema = z
  .string()
  .trim()
  .regex(SEMVER_PATTERN, "Version must follow strict semver (e.g. 1.0.0)");

export type SemverComparison = "upgrade" | "same" | "downgrade";

/**
 * Compares two strict semver strings (`major.minor.patch`).
 * Returns `"upgrade"` if `incoming > current`, `"same"` if equal, or `"downgrade"` if `incoming < current`.
 */
export function compareSemver(incoming: string, current: string): SemverComparison {
  const parse = (v: string): [number, number, number] => {
    if (!SEMVER_PATTERN.test(v)) {
      throw new Error(`Invalid semver string: "${v}"`);
    }
    const parts = v.split(".").map((p) => Number.parseInt(p, 10));
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  };
  const [inMaj, inMin, inPat] = parse(incoming);
  const [curMaj, curMin, curPat] = parse(current);
  if (inMaj !== curMaj) return inMaj > curMaj ? "upgrade" : "downgrade";
  if (inMin !== curMin) return inMin > curMin ? "upgrade" : "downgrade";
  if (inPat !== curPat) return inPat > curPat ? "upgrade" : "downgrade";
  return "same";
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const val = record[key];
      if (val !== undefined) {
        sorted[key] = sortJsonValue(val);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Serializes a `.smapp` package (or any JSON value) deterministically with sorted object keys.
 */
export function canonicalizeSmappJson(pkg: unknown): string {
  return JSON.stringify(sortJsonValue(pkg), null, 2);
}

// ── Package Sub-Schemas ───────────────────────────────────────────────────────

export const SmappDependencySchema = z.object({
  appApiName: ApiNameSchema,
  modelApiNames: z.array(ApiNameSchema).default([]),
});
export type SmappDependency = z.infer<typeof SmappDependencySchema>;

export const SmappManifestSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  version: SemverSchema,
  sdkVersion: SdkVersionSchema.optional(),
  minPlatformVersion: SemverSchema.optional(),
  category: z.string().trim().max(80).optional(),
  description: z.string().trim().max(1000).optional(),
  author: z.string().trim().max(120).optional(),
  iconConfig: AppIconConfigSchema.nullable().optional(),
  defaultDashboardName: ApiNameSchema.nullable().optional(),
  exportedAt: z.string().min(1),
  depends: z.array(ApiNameSchema).optional(),
  dependencies: z.array(SmappDependencySchema).default([]),
});
export type SmappManifest = z.infer<typeof SmappManifestSchema>;

export const SmappFieldRelationSchema = z.object({
  targetAppApiName: ApiNameSchema,
  targetModelApiName: ApiNameSchema,
  onDelete: OnDeleteSchema.default("restrict"),
  kind: RelationKindSchema.optional(),
  inverseFieldApiName: ApiNameSchema.optional(),
  columns: z.array(ApiNameSchema).optional(),
  sumColumns: z.array(ApiNameSchema).optional(),
  domain: FilterNodeSchema.nullable().optional(),
  allowLinkExisting: z.boolean().optional(),
  allowCreateNew: z.boolean().optional(),
  allowReassign: z.boolean().optional(),
});
export type SmappFieldRelation = z.infer<typeof SmappFieldRelationSchema>;

export const SmappFieldSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  type: FieldTypeSchema,
  required: z.boolean().default(false),
  unique: z.boolean().default(false),
  config: z.record(z.string(), z.unknown()).default({}),
  readableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
  writableRoles: z.array(z.string().trim().min(1)).nullable().optional(),
  relation: SmappFieldRelationSchema.optional(),
});
export type SmappField = z.infer<typeof SmappFieldSchema>;

export const SmappFormLayoutSectionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  collapsed: z.boolean().optional(),
  fields: z.array(ApiNameSchema).max(100),
});
export type SmappFormLayoutSection = z.infer<typeof SmappFormLayoutSectionSchema>;

export const SmappFormLayoutTabSchema = z.object({
  id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(120),
  fields: z.array(ApiNameSchema).max(100),
});
export type SmappFormLayoutTab = z.infer<typeof SmappFormLayoutTabSchema>;

export const SmappFormLayoutSchema = z.object({
  headerFields: z.array(ApiNameSchema).max(20).optional(),
  hiddenFields: z.array(ApiNameSchema).max(100).optional(),
  sections: z.array(SmappFormLayoutSectionSchema).max(30).optional(),
  tabs: z.array(SmappFormLayoutTabSchema).max(20).optional(),
});
export type SmappFormLayout = z.infer<typeof SmappFormLayoutSchema>;

export const FORM_LAYOUT_PATCH_OPS = [
  "insert_after",
  "insert_before",
  "append_section",
  "add_tab",
  "hide_field",
] as const;
export type FormLayoutPatchOp = (typeof FORM_LAYOUT_PATCH_OPS)[number];
export const FormLayoutPatchOpSchema = z.enum(FORM_LAYOUT_PATCH_OPS);

export const SmappFormLayoutPatchSchema = z
  .object({
    op: FormLayoutPatchOpSchema,
    target: ApiNameSchema.optional(),
    field: ApiNameSchema.optional(),
    section: SmappFormLayoutSectionSchema.optional(),
    tab: SmappFormLayoutTabSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.op === "insert_after" || val.op === "insert_before") {
      if (!val.target) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `formLayoutPatch op "${val.op}" requires "target"`,
          path: ["target"],
        });
      }
      if (!val.field) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `formLayoutPatch op "${val.op}" requires "field"`,
          path: ["field"],
        });
      }
    } else if (val.op === "append_section" && !val.section) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'formLayoutPatch op "append_section" requires "section"',
        path: ["section"],
      });
    } else if (val.op === "add_tab" && !val.tab) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'formLayoutPatch op "add_tab" requires "tab"',
        path: ["tab"],
      });
    } else if (val.op === "hide_field" && !val.field) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'formLayoutPatch op "hide_field" requires "field"',
        path: ["field"],
      });
    }
  });
export type SmappFormLayoutPatch = z.infer<typeof SmappFormLayoutPatchSchema>;

export const SmappModelSettingsSchema = z.object({
  displayFieldApiName: ApiNameSchema.optional(),
  displayTemplate: z.string().trim().min(1).max(MAX_DISPLAY_TEMPLATE_LENGTH).optional(),
  defaultColumnApiNames: z.array(ApiNameSchema).min(1).max(MAX_DEFAULT_COLUMNS).optional(),
  softDelete: z.boolean().optional(),
  formLayout: SmappFormLayoutSchema.optional(),
  statButtons: z.array(StatButtonOverrideSchema).max(20).optional(),
  ledgerConfig: ModelLedgerConfigSchema.nullable().optional(),
  viewConfig: ModelViewConfigSchema.nullable().optional(),
});
export type SmappModelSettings = z.infer<typeof SmappModelSettingsSchema>;

export const SmappIndexSchema = z.object({
  name: ApiNameSchema,
  fieldApiNames: z.array(ApiNameSchema).min(1).max(6),
  isUnique: z.boolean().default(false),
});
export type SmappIndex = z.infer<typeof SmappIndexSchema>;

export const SmappModelSchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  scope: ModelScopeSchema,
  fields: z.array(SmappFieldSchema).default([]),
  settings: SmappModelSettingsSchema.optional(),
  indexes: z.array(SmappIndexSchema).default([]),
});
export type SmappModel = z.infer<typeof SmappModelSchema>;

export const SmappSequenceSchema = z.object({
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  prefix: z.string().max(40).default(""),
  suffix: z.string().max(40).default(""),
  padding: z.number().int().min(1).max(12).default(4),
  step: z.number().int().min(1).max(1000).default(1),
  startValue: z.number().int().min(0).default(1),
  resetPeriod: SequenceResetPeriodSchema.default("none"),
  enabled: z.boolean().default(true),
});
export type SmappSequence = z.infer<typeof SmappSequenceSchema>;

export const SmappWorkflowTransitionSchema = z.object({
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  fromStates: z.array(z.string().min(1)).min(1),
  toState: z.string().min(1),
  variant: ActionVariantSchema.default("default"),
  allowedRoles: z.array(z.string().trim().min(1)).default([]),
  guardExpr: z.string().trim().min(1).max(2000).nullable().optional(),
  confirmTitle: z.string().trim().min(1).max(120).nullable().optional(),
  confirmMessage: z.string().trim().min(1).max(500).nullable().optional(),
  scriptName: ApiNameSchema.nullable().optional(),
});
export type SmappWorkflowTransition = z.infer<typeof SmappWorkflowTransitionSchema>;

export const SmappWorkflowSchema = z.object({
  modelApiName: ApiNameSchema,
  fieldApiName: ApiNameSchema,
  label: z.string().trim().min(1).max(120).nullable().optional(),
  isPrimary: z.boolean().optional(),
  showInForm: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
  initialState: z.string().min(1),
  lockedStates: z.array(z.string().min(1)).default([]),
  transitions: z.array(SmappWorkflowTransitionSchema).default([]),
  enabled: z.boolean().default(true),
});
export type SmappWorkflow = z.infer<typeof SmappWorkflowSchema>;

export const SmappRuleSchema = z.object({
  modelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  kind: RuleKindSchema,
  targetField: ApiNameSchema.nullable().optional(),
  watchField: ApiNameSchema.nullable().optional(),
  expression: z.string().min(1),
  conditionExpr: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
  uiEffect: UiRuleEffectSchema.nullable().optional(),
  enabled: z.boolean().default(true),
});
export type SmappRule = z.infer<typeof SmappRuleSchema>;

export const SmappScriptSchema = z
  .object({
    name: ApiNameSchema,
    label: z.string().trim().min(1).max(120),
    trigger: ScriptTriggerSchema,
    modelApiName: ApiNameSchema.nullable().optional(),
    watchFields: z.array(ApiNameSchema).max(50).nullable().optional(),
    sealed: z.boolean().optional(),
    sourceTs: z.string().optional(),
    compiledJs: z.string().optional(),
    sdkVersion: SdkVersionSchema.optional(),
    enabled: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.sealed) {
      if (!val.compiledJs || val.compiledJs.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Sealed scripts must provide compiledJs",
          path: ["compiledJs"],
        });
      }
    } else if (val.sourceTs === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Non-sealed scripts must provide sourceTs",
        path: ["sourceTs"],
      });
    }
  });
export type SmappScript = z.infer<typeof SmappScriptSchema>;

export const SmappActionSchema = z.object({
  modelApiName: ApiNameSchema,
  scriptName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  placement: ActionPlacementSchema.default("form"),
  formLocation: ActionFormLocationSchema.optional(),
  variant: ActionVariantSchema.default("default"),
  requiredPermission: ActionPermissionSchema.default("update"),
  allowedRoles: z.array(z.string()).default([]),
  visibilityExpr: z.string().nullable().optional(),
  confirmTitle: z.string().nullable().optional(),
  confirmMessage: z.string().nullable().optional(),
  position: z.number().int().default(0),
  enabled: z.boolean().default(true),
});
export type SmappAction = z.infer<typeof SmappActionSchema>;

export const SmappWizardSchema = z.object({
  scriptName: ApiNameSchema,
  name: ApiNameSchema,
  title: z.string().trim().min(1).max(120),
  description: z.string().nullable().optional(),
  submitLabel: z.string().nullable().optional(),
  fields: z.array(WizardFieldSchema).default([]),
  allowedRoles: z.array(z.string()).default([]),
  enabled: z.boolean().default(true),
});
export type SmappWizard = z.infer<typeof SmappWizardSchema>;

export const SmappPrintTemplateSchema = z.object({
  modelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  htmlTemplate: z.string(),
  css: z.string().nullable().optional(),
  headerHtml: z.string().max(50_000).optional(),
  footerHtml: z.string().max(50_000).optional(),
  showPageNumbers: z.boolean().optional(),
  designJson: PrintDesignDocumentSchema.nullable().optional(),
  paperSize: PrintPaperSizeSchema.default("A4"),
  orientation: PrintOrientationSchema.default("portrait"),
  direction: PrintDirectionSchema.default("auto"),
  enabled: z.boolean().default(true),
});
export type SmappPrintTemplate = z.infer<typeof SmappPrintTemplateSchema>;

export const SmappEmailTemplateSchema = z.object({
  modelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  toExpr: z.string().max(2000).default(""),
  ccExpr: z.string().max(2000).default(""),
  replyToExpr: z.string().max(2000).default(""),
  subjectTemplate: z.string().max(500).default(""),
  bodyHtml: z.string().max(200_000).default(""),
  printTemplateName: ApiNameSchema.nullable().optional(),
  enabled: z.boolean().default(true),
});
export type SmappEmailTemplate = z.infer<typeof SmappEmailTemplateSchema>;

export const SmappDashboardSchema = z.object({
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  description: z.string().nullable().optional(),
  widgets: z.array(DashboardWidgetSchema).max(24).default([]),
  allowedRoles: z.array(RoleNameSchema).max(20).default([]),
  enabled: z.boolean().default(true),
});
export type SmappDashboard = z.infer<typeof SmappDashboardSchema>;

export const SmappScheduleSchema = z.object({
  scriptName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  cronExpr: z
    .string()
    .trim()
    .min(1)
    .refine((val) => validateCronExpression(val).ok, {
      message: "Invalid 5-field UTC cron expression",
    }),
  payload: z.record(z.string(), z.unknown()).default({}),
  maxAttempts: z.number().int().min(1).max(20).default(3),
  enabled: z.boolean().default(true),
});
export type SmappSchedule = z.infer<typeof SmappScheduleSchema>;

export const SmappPermissionSchema = z.object({
  role: RoleNameSchema,
  modelApiName: ApiNameSchema,
  canRead: z.boolean(),
  canCreate: z.boolean(),
  canUpdate: z.boolean(),
  canDelete: z.boolean(),
});
export type SmappPermission = z.infer<typeof SmappPermissionSchema>;

/** M8b Ed25519 package signature metadata. */
export const SmappSignatureSchema = z.object({
  algorithm: z.literal("ed25519"),
  keyId: z.string().min(1),
  publisher: z.string().min(1),
  signedAt: z.string().min(1),
  locked: z.boolean(),
  requiresLicense: z.boolean(),
  signatureBase64: z.string().min(1),
});
export type SmappSignature = z.infer<typeof SmappSignatureSchema>;
export const SmappSignatureMetadataSchema = SmappSignatureSchema;
export type SmappSignatureMetadata = SmappSignature;

export const SmappActivityTypeSchema = z.object({
  modelApiName: ApiNameSchema,
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  icon: z.string().trim().min(1).max(60).default("check-square"),
  color: z.string().trim().min(1).max(32).default("slate"),
  defaultDueDays: z.number().int().min(0).max(3650).default(1),
  scriptName: ApiNameSchema.nullable().optional(),
  isDefault: z.boolean().default(false),
  enabled: z.boolean().default(true),
  position: z.number().int().default(0),
});
export type SmappActivityType = z.infer<typeof SmappActivityTypeSchema>;

export const SmappMenuNodeSchema = z.object({
  key: z.string().trim().min(1).max(120),
  parentKey: z.string().trim().min(1).max(120).nullable().optional(),
  kind: z.enum(APP_MENU_KINDS),
  label: z.string().trim().min(1).max(120),
  labelAr: z.string().trim().max(120).nullable().optional(),
  icon: z.string().trim().max(64).nullable().optional(),
  modelApiName: ApiNameSchema.nullable().optional(),
  dashboardName: ApiNameSchema.nullable().optional(),
  targetUrl: z.string().trim().max(1000).nullable().optional(),
  sequence: z.number().int().min(0).default(0),
});
export type SmappMenuNode = z.infer<typeof SmappMenuNodeSchema>;

export const SmappSettingDefinitionSchema = z.object({
  modelApiName: ApiNameSchema.nullable().optional(),
  key: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  labelAr: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  fieldType: z.enum(SETTING_FIELD_TYPES),
  options: z.array(SettingOptionSchema).max(100).default([]),
  defaultValue: z.unknown().nullable().optional(),
  groupName: z.string().trim().max(120).nullable().optional(),
  sequence: z.number().int().min(0).default(0),
});
export type SmappSettingDefinition = z.infer<typeof SmappSettingDefinitionSchema>;

export const SmappRecordRuleSchema = z.object({
  modelApiName: ApiNameSchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  role: RoleNameSchema.nullable().optional(),
  domain: FilterNodeSchema,
  permRead: z.boolean().default(true),
  permUpdate: z.boolean().default(false),
  permDelete: z.boolean().default(false),
  active: z.boolean().default(true),
});
export type SmappRecordRule = z.infer<typeof SmappRecordRuleSchema>;

export const SmappSavedViewSchema = z.object({
  modelApiName: ApiNameSchema,
  name: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(80).optional(),
  isDefault: z.boolean().optional(),
  config: SavedViewConfigSchema,
});
export type SmappSavedView = z.infer<typeof SmappSavedViewSchema>;

export const SmappModelExtensionSchema = z.object({
  targetAppApiName: ApiNameSchema,
  targetModelApiName: ApiNameSchema,
  fields: z.array(SmappFieldSchema).optional(),
  scripts: z.array(SmappScriptSchema).optional(),
  actions: z.array(SmappActionSchema).optional(),
  formLayoutPatches: z.array(SmappFormLayoutPatchSchema).optional(),
  viewDecorations: z.array(RowDecorationRuleSchema).optional(),
  statButtons: z.array(StatButtonOverrideSchema).max(20).optional(),
});
export type SmappModelExtension = z.infer<typeof SmappModelExtensionSchema>;

export const SmappPackageSchema = z.object({
  formatVersion: z.union([z.literal(1), z.literal(2)]),
  manifest: SmappManifestSchema,
  models: z.array(SmappModelSchema).default([]),
  modelExtensions: z.array(SmappModelExtensionSchema).optional(),
  sequences: z.array(SmappSequenceSchema).default([]),
  workflows: z.array(SmappWorkflowSchema).default([]),
  rules: z.array(SmappRuleSchema).default([]),
  recordRules: z.array(SmappRecordRuleSchema).optional(),
  scripts: z.array(SmappScriptSchema).default([]),
  actions: z.array(SmappActionSchema).default([]),
  activityTypes: z.array(SmappActivityTypeSchema).optional(),
  wizards: z.array(SmappWizardSchema).default([]),
  printTemplates: z.array(SmappPrintTemplateSchema).default([]),
  emailTemplates: z.array(SmappEmailTemplateSchema).optional(),
  dashboards: z.array(SmappDashboardSchema).default([]),
  schedules: z.array(SmappScheduleSchema).default([]),
  permissions: z.array(SmappPermissionSchema).optional(),
  menus: z.array(SmappMenuNodeSchema).optional(),
  settingDefinitions: z.array(SmappSettingDefinitionSchema).optional(),
  savedViews: z.array(SmappSavedViewSchema).optional(),
  customViews: z.array(SmappCustomViewSchema).optional(),
  docConversions: z.array(SmappDocConversionSchema).optional(),
  automations: z.array(SmappAutomationSchema).optional(),
  signature: SmappSignatureSchema.optional(),
});
export type SmappPackage = z.infer<typeof SmappPackageSchema>;

/**
 * Returns the canonical JSON payload signed by Ed25519 (the package including
 * `signature` metadata such as `algorithm`, `keyId`, `publisher`, `signedAt`,
 * `locked`, and `requiresLicense`, omitting only `signatureBase64`).
 */
export function getSmappSigningPayload(
  pkg: Omit<SmappPackage, "signature"> & { signature?: unknown },
): string {
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(pkg)) {
    if (v === undefined) continue;
    if (k === "signature") {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const sigMeta: Record<string, unknown> = {};
        for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
          if (sk !== "signatureBase64" && sv !== undefined) {
            sigMeta[sk] = sv;
          }
        }
        if (Object.keys(sigMeta).length > 0) {
          rest[k] = sigMeta;
        }
      }
      continue;
    }
    rest[k] = v;
  }
  return canonicalizeSmappJson(rest);
}

// ── Offline License Schemas (M8b) ─────────────────────────────────────────────

export const SMAPP_LICENSE_FORMAT_VERSION = 1 as const;

export const SmappLicensePayloadSchema = z.object({
  formatVersion: z.literal(SMAPP_LICENSE_FORMAT_VERSION),
  appApiName: ApiNameSchema,
  licensee: z.string().trim().min(1).max(200),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1).optional(),
  maxCompanies: z.number().int().min(1).optional(),
});
export type SmappLicensePayload = z.infer<typeof SmappLicensePayloadSchema>;

export const SmappLicenseTokenSchema = SmappLicensePayloadSchema.extend({
  keyId: z.string().min(1),
  signatureBase64: z.string().min(1),
});
export type SmappLicenseToken = z.infer<typeof SmappLicenseTokenSchema>;

export function getSmappLicenseSigningPayload(payload: SmappLicensePayload): string {
  return canonicalizeSmappJson({
    formatVersion: payload.formatVersion,
    appApiName: payload.appApiName,
    licensee: payload.licensee,
    issuedAt: payload.issuedAt,
    ...(payload.expiresAt !== undefined ? { expiresAt: payload.expiresAt } : {}),
    ...(payload.maxCompanies !== undefined ? { maxCompanies: payload.maxCompanies } : {}),
  });
}

export const SIGNATURE_STATUSES = ["unsigned", "verified", "invalid", "untrusted_key"] as const;
export type SignatureStatus = (typeof SIGNATURE_STATUSES)[number];
export const SignatureStatusSchema = z.enum(SIGNATURE_STATUSES);

export const LICENSE_STATUSES = [
  "not_required",
  "valid",
  "missing",
  "invalid",
  "expired",
  "company_limit_exceeded",
] as const;
export type LicenseStatus = (typeof LICENSE_STATUSES)[number];
export const LicenseStatusSchema = z.enum(LICENSE_STATUSES);

export const AppLicenseDtoSchema = z.object({
  id: z.string().min(1),
  appId: z.string().min(1),
  appApiName: ApiNameSchema,
  appLabel: z.string().optional(),
  keyId: z.string().min(1),
  licensee: z.string().min(1),
  issuedAt: z.string().optional(),
  expiresAt: z.string().nullable(),
  maxCompanies: z.number().int().min(1).nullable(),
  status: LicenseStatusSchema,
  installedBy: z.string().nullable(),
  updatedAt: z.string(),
});
export type AppLicenseDto = z.infer<typeof AppLicenseDtoSchema>;

export const UpsertAppLicenseInputSchema = z.object({
  licenseToken: SmappLicenseTokenSchema,
});
export type UpsertAppLicenseInput = z.input<typeof UpsertAppLicenseInputSchema>;

export const AppLicenseListResponseSchema = z.object({
  data: z.array(AppLicenseDtoSchema),
});
export type AppLicenseListResponse = z.infer<typeof AppLicenseListResponseSchema>;

// ── Export / Plan / Apply / History DTOs ──────────────────────────────────────

export const ExportPackageInputSchema = z.object({
  version: SemverSchema.default("1.0.0"),
  description: z.string().trim().max(1000).optional(),
  author: z.string().trim().max(120).optional(),
  includePermissions: z.boolean().default(false),
});
export type ExportPackageInput = z.input<typeof ExportPackageInputSchema>;

export const ExportPackageResponseSchema = z.object({
  fileName: z.string().min(1),
  checksumSha256: z.string().min(1),
  package: SmappPackageSchema,
});
export type ExportPackageResponse = z.infer<typeof ExportPackageResponseSchema>;

export const PackagePlanInputSchema = z.object({
  package: SmappPackageSchema,
  allowDowngrade: z.boolean().default(false),
  licenseToken: SmappLicenseTokenSchema.optional(),
});
export type PackagePlanInput = z.input<typeof PackagePlanInputSchema>;

export const PackageApplyInputSchema = z.object({
  package: SmappPackageSchema,
  allowDowngrade: z.boolean().default(false),
  confirmWarnings: z.boolean().default(false),
  applyPermissions: z.boolean().default(false),
  licenseToken: SmappLicenseTokenSchema.optional(),
});
export type PackageApplyInput = z.input<typeof PackageApplyInputSchema>;

export const PACKAGE_INSTALL_MODES = ["install", "upgrade"] as const;
export type PackageInstallMode = (typeof PACKAGE_INSTALL_MODES)[number];
export const PackageInstallModeSchema = z.enum(PACKAGE_INSTALL_MODES);

export const PackageIssueSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  target: z.string().optional(),
});
export type PackageIssue = z.infer<typeof PackageIssueSchema>;

export const PackageModelPlanSummarySchema = z.object({
  modelApiName: ApiNameSchema,
  action: z.enum(["create", "update", "unchanged"]),
  newFieldCount: z.number().int().min(0),
  existingFieldCount: z.number().int().min(0),
  highestClass: StepClassSchema.nullable(),
  stepCount: z.number().int().min(0),
  steps: z.array(
    z.object({
      op: z.string(),
      class: StepClassSchema,
      description: z.string(),
    }),
  ),
  warnings: z.array(z.string()),
});
export type PackageModelPlanSummary = z.infer<typeof PackageModelPlanSummarySchema>;

export const PackageItemCountsSchema = z.object({
  models: z.number().int().min(0),
  sequences: z.number().int().min(0),
  workflows: z.number().int().min(0),
  rules: z.number().int().min(0),
  scripts: z.number().int().min(0),
  actions: z.number().int().min(0),
  wizards: z.number().int().min(0),
  printTemplates: z.number().int().min(0),
  dashboards: z.number().int().min(0),
  schedules: z.number().int().min(0),
  permissions: z.number().int().min(0),
});
export type PackageItemCounts = z.infer<typeof PackageItemCountsSchema>;

export const PackageModelExtensionPlanSummarySchema = z.object({
  targetAppApiName: ApiNameSchema,
  targetModelApiName: ApiNameSchema,
  newFieldCount: z.number().int().min(0),
  existingFieldCount: z.number().int().min(0),
  newFieldApiNames: z.array(ApiNameSchema),
  scriptCount: z.number().int().min(0),
  actionCount: z.number().int().min(0),
  formLayoutPatchCount: z.number().int().min(0),
  viewDecorationCount: z.number().int().min(0),
  statButtonCount: z.number().int().min(0),
});
export type PackageModelExtensionPlanSummary = z.infer<
  typeof PackageModelExtensionPlanSummarySchema
>;

export const PackagePlanResponseSchema = z.object({
  mode: PackageInstallModeSchema,
  appApiName: ApiNameSchema,
  appLabel: z.string(),
  incomingVersion: SemverSchema,
  currentVersion: z.string().nullable(),
  versionComparison: z.enum(["upgrade", "same", "downgrade"]).nullable(),
  checksumSha256: z.string().min(1),
  signatureStatus: SignatureStatusSchema.optional(),
  locked: z.boolean().optional(),
  requiresLicense: z.boolean().optional(),
  publisher: z.string().nullable().optional(),
  keyId: z.string().nullable().optional(),
  licenseStatus: LicenseStatusSchema.optional(),
  blockers: z.array(PackageIssueSchema),
  warnings: z.array(PackageIssueSchema),
  modelPlans: z.array(PackageModelPlanSummarySchema),
  modelExtensions: z.array(PackageModelExtensionPlanSummarySchema).optional(),
  itemCounts: PackageItemCountsSchema,
  hasPermissions: z.boolean(),
  compatibility: PackageCompatibilitySummarySchema.optional(),
});
export type PackagePlanResponse = z.infer<typeof PackagePlanResponseSchema>;
export const PackagePlanResultSchema = PackagePlanResponseSchema;
export type PackagePlanResult = PackagePlanResponse;

export const PackageInstallRecordSchema = z.object({
  id: z.string().uuid(),
  appId: z.string().min(1),
  appApiName: ApiNameSchema,
  packageVersion: z.string(),
  previousVersion: z.string().nullable(),
  mode: PackageInstallModeSchema,
  checksumSha256: z.string().min(1),
  summary: z.record(z.string(), z.unknown()),
  installedBy: z.string().nullable(),
  installedByName: z.string().nullable().optional(),
  installedAt: z.string(),
});
export type PackageInstallRecord = z.infer<typeof PackageInstallRecordSchema>;

export const PackageApplyResponseSchema = z.object({
  install: PackageInstallRecordSchema,
  plan: PackagePlanResponseSchema,
});
export type PackageApplyResponse = z.infer<typeof PackageApplyResponseSchema>;

export const PackageHistoryResponseSchema = z.object({
  data: z.array(PackageInstallRecordSchema),
});
export type PackageHistoryResponse = z.infer<typeof PackageHistoryResponseSchema>;

// ── Starter Gallery DTOs (M9a) ────────────────────────────────────────────────

export const StarterAppSummarySchema = z.object({
  apiName: ApiNameSchema,
  label: z.string().min(1),
  version: SemverSchema,
  description: z.string().nullable(),
  dependencies: z.array(SmappDependencySchema),
  modelCount: z.number().int().min(0),
  installedVersion: z.string().nullable(),
  isLocked: z.boolean(),
});
export type StarterAppSummary = z.infer<typeof StarterAppSummarySchema>;

export const StarterAppListResponseSchema = z.object({
  data: z.array(StarterAppSummarySchema),
});
export type StarterAppListResponse = z.infer<typeof StarterAppListResponseSchema>;
