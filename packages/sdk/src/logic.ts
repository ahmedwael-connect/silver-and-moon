import type {
  ScriptTrigger,
  SmappAction,
  SmappActivityType,
  SmappAutomation,
  SmappCustomView,
  SmappCustomViewInput,
  SmappDashboard,
  SmappDocConversion,
  SmappEmailTemplate,
  SmappMenuNode,
  SmappPermission,
  SmappPrintTemplate,
  SmappRecordRule,
  SmappRule,
  SmappSavedView,
  SmappSchedule,
  SmappScript,
  SmappSequence,
  SmappSettingDefinition,
  SmappWizard,
  SmappWorkflow,
} from "@erp/shared";

/**
 * An inline handler function written in TypeScript/JavaScript inside a model
 * hook, action, or script definition. The compiler extracts its body and
 * checks syntax with esbuild.
 */
export type InlineHandler = (...args: never[]) => unknown;
export type ScriptSource = string | InlineHandler;

export interface ActionDefinitionInput extends Omit<
  SmappAction,
  | "modelApiName"
  | "scriptName"
  | "placement"
  | "variant"
  | "requiredPermission"
  | "allowedRoles"
  | "position"
  | "enabled"
> {
  readonly modelApiName?: string;
  readonly scriptName?: string;
  readonly placement?: SmappAction["placement"];
  readonly variant?: SmappAction["variant"];
  readonly requiredPermission?: SmappAction["requiredPermission"];
  readonly allowedRoles?: readonly string[];
  readonly position?: number;
  readonly enabled?: boolean;
  /** Optional inline script handler (raw LunarScript source or TS function). */
  readonly handler?: ScriptSource;
}

export interface ActionDefinition extends ActionDefinitionInput {
  readonly _kind: "action";
}

export function action(spec: ActionDefinitionInput): ActionDefinition {
  return { _kind: "action", ...spec };
}

export interface ScriptDefinitionInput {
  readonly name: string;
  readonly label?: string;
  readonly trigger: ScriptTrigger;
  readonly modelApiName?: string | null;
  readonly watchFields?: readonly string[] | null;
  readonly sealed?: boolean;
  readonly sourceTs?: string;
  readonly compiledJs?: string;
  readonly sdkVersion?: SmappScript["sdkVersion"];
  readonly handler?: ScriptSource;
  readonly enabled?: boolean;
}

export interface ScriptDefinition extends ScriptDefinitionInput {
  readonly _kind: "script";
}

export function script(spec: ScriptDefinitionInput): ScriptDefinition {
  return { _kind: "script", ...spec };
}

export function wizard(spec: SmappWizard): SmappWizard {
  return { ...spec };
}

export function workflow(spec: SmappWorkflow): SmappWorkflow {
  return { ...spec };
}

export function automation(spec: SmappAutomation): SmappAutomation {
  return { ...spec };
}

export function docConversion(spec: SmappDocConversion): SmappDocConversion {
  return { ...spec };
}

export function printTemplate(spec: SmappPrintTemplate): SmappPrintTemplate {
  return { ...spec };
}

export function emailTemplate(spec: SmappEmailTemplate): SmappEmailTemplate {
  return { ...spec };
}

export function dashboard(spec: SmappDashboard): SmappDashboard {
  return { ...spec };
}

export function menu(spec: SmappMenuNode): SmappMenuNode {
  return { ...spec };
}

export function schedule(spec: SmappSchedule): SmappSchedule {
  return { ...spec };
}

export function rule(spec: SmappRule): SmappRule {
  return { ...spec };
}

export function recordRule(spec: SmappRecordRule): SmappRecordRule {
  return { ...spec };
}

export function permission(spec: SmappPermission): SmappPermission {
  return { ...spec };
}

export function setting(spec: SmappSettingDefinition): SmappSettingDefinition {
  return { ...spec };
}

export function savedView(spec: SmappSavedView): SmappSavedView {
  return { ...spec };
}

export function customView(spec: SmappCustomViewInput): SmappCustomView {
  return {
    ...spec,
    sourceHtml: spec.sourceHtml ?? "",
    sourceCss: spec.sourceCss ?? "",
    sourceTs: spec.sourceTs ?? "",
    allowedRoles: spec.allowedRoles ?? [],
    fullScreen: spec.fullScreen ?? false,
    mountMode: spec.mountMode ?? "page",
    targetModelApiName: spec.targetModelApiName ?? null,
    targetViewType: spec.targetViewType ?? null,
    enabled: spec.enabled ?? true,
  };
}

export function activityType(spec: SmappActivityType): SmappActivityType {
  return { ...spec };
}

export function sequence(spec: SmappSequence): SmappSequence {
  return { ...spec };
}
