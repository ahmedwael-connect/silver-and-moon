import type {
  AppIconConfig,
  SdkVersion,
  SmappActivityType,
  SmappAutomation,
  SmappCustomView,
  SmappDashboard,
  SmappDependency,
  SmappDocConversion,
  SmappEmailTemplate,
  SmappMenuNode,
  SmappPermission,
  SmappPrintTemplate,
  SmappRecordRule,
  SmappRule,
  SmappSavedView,
  SmappSchedule,
  SmappSequence,
  SmappSettingDefinition,
  SmappWizard,
  SmappWorkflow,
} from "@erp/shared";
import type { ActionDefinition, ScriptDefinition } from "./logic.js";
import type { ModelDefinition, ModelExtensionDefinition } from "./model.js";

export type AppDependencyInput = string | SmappDependency;

export interface AppSpec {
  readonly formatVersion?: 1 | 2;
  readonly apiName: string;
  readonly label: string;
  readonly version: string;
  readonly sdkVersion?: SdkVersion;
  readonly minPlatformVersion?: string;
  readonly category?: string;
  readonly description?: string;
  readonly author?: string;
  readonly icon?: string;
  readonly color?: string;
  readonly iconConfig?: AppIconConfig | null;
  readonly defaultDashboardName?: string | null;
  readonly exportedAt?: string;
  readonly depends?: readonly string[];
  readonly dependencies?: readonly AppDependencyInput[];
  readonly models?: readonly ModelDefinition[];
  readonly extensions?: readonly ModelExtensionDefinition[];
  readonly sequences?: readonly SmappSequence[];
  readonly workflows?: readonly SmappWorkflow[];
  readonly rules?: readonly SmappRule[];
  readonly recordRules?: readonly SmappRecordRule[];
  readonly scripts?: readonly ScriptDefinition[];
  readonly actions?: readonly ActionDefinition[];
  readonly activityTypes?: readonly SmappActivityType[];
  readonly wizards?: readonly SmappWizard[];
  readonly printTemplates?: readonly SmappPrintTemplate[];
  readonly emailTemplates?: readonly SmappEmailTemplate[];
  readonly dashboards?: readonly SmappDashboard[];
  readonly schedules?: readonly SmappSchedule[];
  readonly permissions?: readonly SmappPermission[];
  readonly menus?: readonly SmappMenuNode[];
  readonly settingDefinitions?: readonly SmappSettingDefinition[];
  readonly savedViews?: readonly SmappSavedView[];
  readonly customViews?: readonly SmappCustomView[];
  readonly docConversions?: readonly SmappDocConversion[];
  readonly automations?: readonly SmappAutomation[];
}

export interface AppDefinition {
  readonly _kind: "app";
  readonly formatVersion: 1 | 2;
  readonly apiName: string;
  readonly label: string;
  readonly version: string;
  readonly sdkVersion?: SdkVersion;
  readonly minPlatformVersion?: string;
  readonly category?: string;
  readonly description?: string;
  readonly author?: string;
  readonly icon?: string;
  readonly color?: string;
  readonly iconConfig?: AppIconConfig | null;
  readonly defaultDashboardName?: string | null;
  readonly exportedAt?: string;
  readonly depends?: readonly string[];
  readonly dependencies: readonly AppDependencyInput[];
  readonly models: readonly ModelDefinition[];
  readonly extensions: readonly ModelExtensionDefinition[];
  readonly sequences: readonly SmappSequence[];
  readonly workflows: readonly SmappWorkflow[];
  readonly rules: readonly SmappRule[];
  readonly recordRules: readonly SmappRecordRule[];
  readonly scripts: readonly ScriptDefinition[];
  readonly actions: readonly ActionDefinition[];
  readonly activityTypes: readonly SmappActivityType[];
  readonly wizards: readonly SmappWizard[];
  readonly printTemplates: readonly SmappPrintTemplate[];
  readonly emailTemplates: readonly SmappEmailTemplate[];
  readonly dashboards: readonly SmappDashboard[];
  readonly schedules: readonly SmappSchedule[];
  readonly permissions: readonly SmappPermission[];
  readonly menus: readonly SmappMenuNode[];
  readonly settingDefinitions: readonly SmappSettingDefinition[];
  readonly savedViews: readonly SmappSavedView[];
  readonly customViews: readonly SmappCustomView[];
  readonly docConversions: readonly SmappDocConversion[];
  readonly automations: readonly SmappAutomation[];
}

export function defineApp(spec: AppSpec): AppDefinition {
  return {
    _kind: "app",
    formatVersion: spec.formatVersion ?? 2,
    apiName: spec.apiName,
    label: spec.label,
    version: spec.version,
    ...(spec.sdkVersion !== undefined ? { sdkVersion: spec.sdkVersion } : {}),
    ...(spec.minPlatformVersion !== undefined
      ? { minPlatformVersion: spec.minPlatformVersion }
      : {}),
    ...(spec.category !== undefined ? { category: spec.category } : {}),
    ...(spec.description !== undefined ? { description: spec.description } : {}),
    ...(spec.author !== undefined ? { author: spec.author } : {}),
    ...(spec.icon !== undefined ? { icon: spec.icon } : {}),
    ...(spec.color !== undefined ? { color: spec.color } : {}),
    ...(spec.iconConfig !== undefined ? { iconConfig: spec.iconConfig } : {}),
    ...(spec.defaultDashboardName !== undefined
      ? { defaultDashboardName: spec.defaultDashboardName }
      : {}),
    ...(spec.exportedAt !== undefined ? { exportedAt: spec.exportedAt } : {}),
    ...(spec.depends !== undefined ? { depends: spec.depends } : {}),
    dependencies: spec.dependencies ?? [],
    models: spec.models ?? [],
    extensions: spec.extensions ?? [],
    sequences: spec.sequences ?? [],
    workflows: spec.workflows ?? [],
    rules: spec.rules ?? [],
    recordRules: spec.recordRules ?? [],
    scripts: spec.scripts ?? [],
    actions: spec.actions ?? [],
    activityTypes: spec.activityTypes ?? [],
    wizards: spec.wizards ?? [],
    printTemplates: spec.printTemplates ?? [],
    emailTemplates: spec.emailTemplates ?? [],
    dashboards: spec.dashboards ?? [],
    schedules: spec.schedules ?? [],
    permissions: spec.permissions ?? [],
    menus: spec.menus ?? [],
    settingDefinitions: spec.settingDefinitions ?? [],
    savedViews: spec.savedViews ?? [],
    customViews: spec.customViews ?? [],
    docConversions: spec.docConversions ?? [],
    automations: spec.automations ?? [],
  };
}
