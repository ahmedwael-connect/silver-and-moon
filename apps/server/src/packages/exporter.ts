import { createHash } from "node:crypto";
import {
  canonicalizeSmappJson,
  type ExportPackageInput,
  ExportPackageInputSchema,
  type ExportPackageResponse,
  type FilterNode,
  FilterNodeSchema,
  type OnDeleteAction,
  PrintDirectionSchema,
  PrintDesignDocumentSchema,
  PrintOrientationSchema,
  PrintPaperSizeSchema,
  type RelationKind,
  PLATFORM_VERSION,
  SavedViewConfigSchema,
  SMAPP_LATEST_FORMAT_VERSION,
  type SmappAction,
  type SmappActivityType,
  type SmappCustomView,
  type SmappDashboard,
  type SmappDependency,
  type SmappAutomation,
  type SmappDocConversion,
  type SmappEmailTemplate,
  type SmappField,
  type SmappIndex,
  type SmappMenuNode,
  type SmappModel,
  type SmappModelExtension,
  type SmappModelSettings,
  type SmappFormLayoutPatch,
  type SmappPackage,
  type StatButtonOverride,
  SmappPackageSchema,
  type SmappPermission,
  type SmappPrintTemplate,
  type SmappRecordRule,
  type SmappRule,
  type SmappSavedView,
  type SmappSchedule,
  type SmappScript,
  type SmappSequence,
  type SmappSettingDefinition,
  type SmappWizard,
  type SmappWorkflow,
} from "@erp/shared";
import type { DbClient } from "../db/client.js";
import { parseStoredIconConfig } from "../metadata/app-icon.js";
import { PackageError } from "./errors.js";

function sanitizeFieldConfig(
  type: string,
  rawConfig: Record<string, unknown>,
  sequenceIdToName: ReadonlyMap<string, string>,
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawConfig)) {
    if (
      (type === "many_to_one" || type === "many_to_many" || type === "one_to_many") &&
      (k === "targetModelId" ||
        k === "targetAppId" ||
        k === "onDelete" ||
        k === "inverseFieldId" ||
        k === "columns" ||
        k === "sumColumns" ||
        k === "domain" ||
        k === "allowLinkExisting" ||
        k === "allowCreateNew" ||
        k === "allowReassign")
    ) {
      continue;
    }
    if (k === "sequenceId" && typeof v === "string") {
      const seqName = sequenceIdToName.get(v);
      if (seqName) {
        cleaned.sequenceName = seqName;
      }
      continue;
    }
    cleaned[k] = v;
  }
  return cleaned;
}

export async function exportAppPackage(
  db: DbClient,
  appId: string,
  rawInput: ExportPackageInput,
): Promise<ExportPackageResponse> {
  const parsed = ExportPackageInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new PackageError("PACKAGE_INVALID", parsed.error.issues.map((i) => i.message).join("; "));
  }
  const input = parsed.data;

  const app = await db
    .selectFrom("_sys_apps")
    .select([
      "id",
      "api_name",
      "label",
      "version",
      "icon_config",
      "default_dashboard_id",
      "is_locked",
      "sdk_version",
    ])
    .where("id", "=", appId)
    .executeTakeFirst();

  if (!app) {
    throw new PackageError("APP_NOT_FOUND", `App "${appId}" not found`);
  }

  if (app.is_locked) {
    throw new PackageError("APP_LOCKED", `Cannot export locked app "${app.api_name}"`);
  }

  const modelRows = await db
    .selectFrom("_sys_models")
    .select(["id", "api_name", "label", "scope", "settings"])
    .where("app_id", "=", appId)
    .where("status", "=", "active")
    .orderBy("created_at", "asc")
    .orderBy("api_name", "asc")
    .execute();

  const modelIdToApiName = new Map<string, string>();
  for (const m of modelRows) {
    modelIdToApiName.set(m.id, m.api_name);
  }
  const modelIds = modelRows.map((m) => m.id);

  const fieldRows =
    modelIds.length > 0
      ? await db
          .selectFrom("_sys_fields")
          .select([
            "id",
            "model_id",
            "api_name",
            "label",
            "type",
            "required",
            "is_unique",
            "config",
            "position",
            "readable_roles",
            "writable_roles",
          ])
          .where("model_id", "in", modelIds)
          .where("status", "=", "active")
          .orderBy("position", "asc")
          .orderBy("api_name", "asc")
          .execute()
      : [];

  const fieldIdToApiName = new Map<string, string>();
  const fieldIds: string[] = [];
  for (const f of fieldRows) {
    fieldIdToApiName.set(f.id, f.api_name);
    fieldIds.push(f.id);
  }

  const relationRows =
    fieldIds.length > 0
      ? await db
          .selectFrom("_sys_relations as r")
          .innerJoin("_sys_models as tm", "tm.id", "r.target_model_id")
          .innerJoin("_sys_apps as ta", "ta.id", "tm.app_id")
          .select([
            "r.field_id",
            "r.on_delete",
            "r.kind",
            "r.inverse_field_id",
            "tm.api_name as target_model_api_name",
            "ta.api_name as target_app_api_name",
          ])
          .where("r.field_id", "in", fieldIds)
          .execute()
      : [];

  const fieldConfigById = new Map(fieldRows.map((f) => [f.id, f.config ?? {}]));

  // Resolve cross-app one_to_many inverse_field_id api_names across all apps
  const externalInverseFieldIds = [
    ...new Set(
      relationRows
        .map((r) => r.inverse_field_id)
        .filter((fid): fid is string => typeof fid === "string" && !fieldIdToApiName.has(fid)),
    ),
  ];
  if (externalInverseFieldIds.length > 0) {
    const extFields = await db
      .selectFrom("_sys_fields")
      .select(["id", "api_name"])
      .where("id", "in", externalInverseFieldIds)
      .execute();
    for (const ef of extFields) {
      fieldIdToApiName.set(ef.id, ef.api_name);
    }
  }
  const relationByFieldId = new Map<
    string,
    {
      targetAppApiName: string;
      targetModelApiName: string;
      onDelete: OnDeleteAction;
      kind?: RelationKind;
      inverseFieldApiName?: string;
      columns?: string[];
      sumColumns?: string[];
      domain?: FilterNode | null;
      allowLinkExisting?: boolean;
      allowCreateNew?: boolean;
      allowReassign?: boolean;
    }
  >();
  const dependencyMap = new Map<string, Set<string>>();

  for (const rel of relationRows) {
    const fCfg = fieldConfigById.get(rel.field_id) ?? {};
    const invApiName = rel.inverse_field_id
      ? fieldIdToApiName.get(rel.inverse_field_id)
      : undefined;
    const cols = Array.isArray(fCfg.columns)
      ? fCfg.columns.filter((c): c is string => typeof c === "string")
      : undefined;
    const sumCols = Array.isArray(fCfg.sumColumns)
      ? fCfg.sumColumns.filter((c): c is string => typeof c === "string")
      : undefined;
    const parsedDomain =
      fCfg.domain !== undefined && fCfg.domain !== null
        ? FilterNodeSchema.safeParse(fCfg.domain)
        : null;
    const domain = parsedDomain?.success ? parsedDomain.data : undefined;
    const allowLinkExisting =
      typeof fCfg.allowLinkExisting === "boolean" ? fCfg.allowLinkExisting : undefined;
    const allowCreateNew =
      typeof fCfg.allowCreateNew === "boolean" ? fCfg.allowCreateNew : undefined;
    const allowReassign = typeof fCfg.allowReassign === "boolean" ? fCfg.allowReassign : undefined;
    relationByFieldId.set(rel.field_id, {
      targetAppApiName: rel.target_app_api_name,
      targetModelApiName: rel.target_model_api_name,
      onDelete: rel.on_delete,
      ...(rel.kind !== "many_to_one" ? { kind: rel.kind } : {}),
      ...(invApiName ? { inverseFieldApiName: invApiName } : {}),
      ...(cols && cols.length > 0 ? { columns: cols } : {}),
      ...(sumCols && sumCols.length > 0 ? { sumColumns: sumCols } : {}),
      ...(domain !== undefined ? { domain } : {}),
      ...(allowLinkExisting !== undefined ? { allowLinkExisting } : {}),
      ...(allowCreateNew !== undefined ? { allowCreateNew } : {}),
      ...(allowReassign !== undefined ? { allowReassign } : {}),
    });
    if (rel.target_app_api_name !== app.api_name) {
      let set = dependencyMap.get(rel.target_app_api_name);
      if (!set) {
        set = new Set<string>();
        dependencyMap.set(rel.target_app_api_name, set);
      }
      set.add(rel.target_model_api_name);
    }
  }

  const indexRows =
    modelIds.length > 0
      ? await db
          .selectFrom("_sys_indexes")
          .select(["model_id", "name", "field_ids", "is_unique"])
          .where("model_id", "in", modelIds)
          .orderBy("name", "asc")
          .execute()
      : [];

  const indexesByModelId = new Map<string, SmappIndex[]>();
  for (const idx of indexRows) {
    const fieldApiNames = (idx.field_ids ?? [])
      .map((fid) => fieldIdToApiName.get(fid))
      .filter((name): name is string => typeof name === "string");
    if (fieldApiNames.length === 0) continue;
    const list = indexesByModelId.get(idx.model_id) ?? [];
    list.push({
      name: idx.name,
      fieldApiNames,
      isUnique: idx.is_unique,
    });
    indexesByModelId.set(idx.model_id, list);
  }

  // Sequences (loaded early so text fields can map sequenceId -> sequenceName)
  const sequenceRows = await db
    .selectFrom("_sys_sequences")
    .select([
      "id",
      "name",
      "label",
      "prefix",
      "suffix",
      "padding",
      "step",
      "start_value",
      "reset_period",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const sequenceIdToName = new Map(sequenceRows.map((s) => [s.id, s.name]));

  const fieldsByModelId = new Map<string, SmappField[]>();
  for (const f of fieldRows) {
    const rel = relationByFieldId.get(f.id);
    const list = fieldsByModelId.get(f.model_id) ?? [];
    list.push({
      apiName: f.api_name,
      label: f.label,
      type: f.type,
      required: f.required,
      unique: f.is_unique,
      config: sanitizeFieldConfig(f.type, f.config ?? {}, sequenceIdToName),
      ...(f.readable_roles && f.readable_roles.length > 0
        ? { readableRoles: f.readable_roles }
        : {}),
      ...(f.writable_roles && f.writable_roles.length > 0
        ? { writableRoles: f.writable_roles }
        : {}),
      ...(rel ? { relation: rel } : {}),
    });
    fieldsByModelId.set(f.model_id, list);
  }

  const models: SmappModel[] = modelRows.map((m) => {
    const rawSettings = m.settings ?? {};
    const settings: SmappModelSettings = {};
    if (rawSettings.displayFieldId) {
      const apiName = fieldIdToApiName.get(rawSettings.displayFieldId);
      if (apiName) settings.displayFieldApiName = apiName;
    }
    if (rawSettings.displayTemplate) {
      settings.displayTemplate = rawSettings.displayTemplate;
    }
    if (rawSettings.defaultColumnIds && rawSettings.defaultColumnIds.length > 0) {
      const cols = rawSettings.defaultColumnIds
        .map((fid) => fieldIdToApiName.get(fid))
        .filter((name): name is string => typeof name === "string");
      if (cols.length > 0) settings.defaultColumnApiNames = cols;
    }
    if (rawSettings.softDelete !== undefined) {
      settings.softDelete = rawSettings.softDelete;
    }
    if (rawSettings.statButtons && rawSettings.statButtons.length > 0) {
      settings.statButtons = rawSettings.statButtons;
    }
    if (rawSettings.ledgerConfig !== undefined && rawSettings.ledgerConfig !== null) {
      settings.ledgerConfig = rawSettings.ledgerConfig;
    }
    if (rawSettings.viewConfig !== undefined && rawSettings.viewConfig !== null) {
      settings.viewConfig = rawSettings.viewConfig;
    }
    if (rawSettings.formLayout) {
      const mapIds = (ids: readonly string[] | undefined): string[] =>
        (ids ?? [])
          .map((fid) => fieldIdToApiName.get(fid))
          .filter((name): name is string => typeof name === "string");
      const rawLayout = rawSettings.formLayout;
      settings.formLayout = {
        ...(rawLayout.headerFieldIds !== undefined
          ? { headerFields: mapIds(rawLayout.headerFieldIds) }
          : {}),
        ...(rawLayout.hiddenFieldIds !== undefined
          ? { hiddenFields: mapIds(rawLayout.hiddenFieldIds) }
          : {}),
        ...(rawLayout.sections !== undefined
          ? {
              sections: rawLayout.sections.map((s) => ({
                id: s.id,
                title: s.title,
                ...(s.collapsed !== undefined ? { collapsed: s.collapsed } : {}),
                fields: mapIds(s.fieldIds),
              })),
            }
          : {}),
        ...(rawLayout.tabs !== undefined
          ? {
              tabs: rawLayout.tabs.map((t) => ({
                id: t.id,
                title: t.title,
                fields: mapIds(t.fieldIds),
              })),
            }
          : {}),
      };
    }

    const hasSettings = Object.keys(settings).length > 0;
    return {
      apiName: m.api_name,
      label: m.label,
      scope: m.scope,
      fields: fieldsByModelId.get(m.id) ?? [],
      ...(hasSettings ? { settings } : {}),
      indexes: indexesByModelId.get(m.id) ?? [],
    };
  });

  // Sequences (already loaded above)

  const sequences: SmappSequence[] = sequenceRows.map((s) => ({
    name: s.name,
    label: s.label,
    prefix: s.prefix,
    suffix: s.suffix,
    padding: s.padding,
    step: s.step,
    startValue: s.start_value,
    resetPeriod: s.reset_period,
    enabled: s.enabled,
  }));

  // Scripts
  const scriptRows = await db
    .selectFrom("_sys_scripts")
    .select([
      "id",
      "model_id",
      "name",
      "label",
      "trigger",
      "watch_fields",
      "source_ts",
      "sdk_version",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const scriptIdToName = new Map<string, string>();
  for (const sc of scriptRows) {
    scriptIdToName.set(sc.id, sc.name);
  }

  const scripts: SmappScript[] = scriptRows.map((sc) => ({
    name: sc.name,
    label: sc.label,
    trigger: sc.trigger,
    modelApiName: sc.model_id ? (modelIdToApiName.get(sc.model_id) ?? null) : null,
    watchFields: sc.watch_fields ?? null,
    sourceTs: sc.source_ts,
    ...(sc.sdk_version ? { sdkVersion: sc.sdk_version } : {}),
    enabled: sc.enabled,
  }));

  // Workflows
  const workflowRows = await db
    .selectFrom("_sys_workflows")
    .select([
      "model_id",
      "field_id",
      "label",
      "is_primary",
      "show_in_form",
      "position",
      "initial_state",
      "locked_states",
      "transitions",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("is_primary", "desc")
    .orderBy("position", "asc")
    .orderBy("created_at", "asc")
    .execute();

  const workflows: SmappWorkflow[] = [];
  for (const wf of workflowRows) {
    const modelApiName = modelIdToApiName.get(wf.model_id);
    const fieldApiName = fieldIdToApiName.get(wf.field_id);
    if (!modelApiName || !fieldApiName) continue;
    workflows.push({
      modelApiName,
      fieldApiName,
      ...(wf.label !== null && wf.label !== undefined ? { label: wf.label } : {}),
      isPrimary: Boolean(wf.is_primary),
      showInForm: Boolean(wf.show_in_form),
      position: wf.position ?? 0,
      initialState: wf.initial_state,
      lockedStates: wf.locked_states ?? [],
      transitions: (wf.transitions ?? []).map((tr) => ({
        name: tr.name,
        label: tr.label,
        fromStates: tr.fromStates,
        toState: tr.toState,
        variant: tr.variant ?? "default",
        allowedRoles: tr.allowedRoles ?? [],
        guardExpr: tr.guardExpr ?? null,
        confirmTitle: tr.confirmTitle ?? null,
        confirmMessage: tr.confirmMessage ?? null,
        scriptName: tr.scriptId ? (scriptIdToName.get(tr.scriptId) ?? null) : null,
      })),
      enabled: wf.enabled,
    });
  }

  // Record rules (ir.rule)
  const recordRuleRows = await db
    .selectFrom("_sys_record_rules")
    .select([
      "model_id",
      "name",
      "description",
      "role",
      "domain_json",
      "perm_read",
      "perm_update",
      "perm_delete",
      "active",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const recordRules: SmappRecordRule[] = [];
  for (const rr of recordRuleRows) {
    const modelApiName = modelIdToApiName.get(rr.model_id);
    if (!modelApiName) continue;
    recordRules.push({
      modelApiName,
      name: rr.name,
      ...(rr.description !== null ? { description: rr.description } : {}),
      role: rr.role,
      domain: rr.domain_json,
      permRead: rr.perm_read,
      permUpdate: rr.perm_update,
      permDelete: rr.perm_delete,
      active: rr.active,
    });
  }

  // Rules
  const ruleRows = await db
    .selectFrom("_sys_rules")
    .select([
      "model_id",
      "name",
      "label",
      "kind",
      "target_field",
      "watch_field",
      "expression",
      "condition_expr",
      "message",
      "ui_effect",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const rules: SmappRule[] = [];
  for (const r of ruleRows) {
    const modelApiName = modelIdToApiName.get(r.model_id);
    if (!modelApiName) continue;
    rules.push({
      modelApiName,
      name: r.name,
      label: r.label,
      kind: r.kind,
      targetField: r.target_field,
      watchField: r.watch_field,
      expression: r.expression,
      conditionExpr: r.condition_expr,
      message: r.message,
      uiEffect: r.ui_effect,
      enabled: r.enabled,
    });
  }

  // Actions
  const actionRows = await db
    .selectFrom("_sys_actions")
    .select([
      "model_id",
      "script_id",
      "name",
      "label",
      "placement",
      "form_location",
      "variant",
      "required_permission",
      "allowed_roles",
      "visibility_expr",
      "confirm_title",
      "confirm_message",
      "position",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("position", "asc")
    .orderBy("name", "asc")
    .execute();

  const actions: SmappAction[] = [];
  for (const a of actionRows) {
    const modelApiName = modelIdToApiName.get(a.model_id);
    const scriptName = scriptIdToName.get(a.script_id);
    if (!modelApiName || !scriptName) continue;
    actions.push({
      modelApiName,
      scriptName,
      name: a.name,
      label: a.label,
      placement: a.placement,
      formLocation: a.form_location ?? "bar",
      variant: a.variant,
      requiredPermission: a.required_permission,
      allowedRoles: a.allowed_roles ?? [],
      visibilityExpr: a.visibility_expr,
      confirmTitle: a.confirm_title,
      confirmMessage: a.confirm_message,
      position: a.position,
      enabled: a.enabled,
    });
  }

  // Activity Types
  const activityTypeRows = await db
    .selectFrom("_sys_activity_types")
    .select([
      "model_id",
      "name",
      "label",
      "icon",
      "color",
      "default_due_days",
      "script_id",
      "is_default",
      "enabled",
      "position",
    ])
    .where("app_id", "=", appId)
    .orderBy("position", "asc")
    .orderBy("name", "asc")
    .execute();

  const activityTypes: SmappActivityType[] = [];
  for (const at of activityTypeRows) {
    const modelApiName = modelIdToApiName.get(at.model_id);
    if (!modelApiName) continue;
    const scriptName = at.script_id ? (scriptIdToName.get(at.script_id) ?? null) : null;
    activityTypes.push({
      modelApiName,
      name: at.name,
      label: at.label,
      icon: at.icon,
      color: at.color,
      defaultDueDays: at.default_due_days,
      scriptName,
      isDefault: at.is_default,
      enabled: at.enabled,
      position: at.position,
    });
  }

  // Wizards
  const wizardRows = await db
    .selectFrom("_sys_wizards")
    .select([
      "script_id",
      "name",
      "title",
      "description",
      "submit_label",
      "fields",
      "allowed_roles",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const wizards: SmappWizard[] = [];
  for (const w of wizardRows) {
    const scriptName = scriptIdToName.get(w.script_id);
    if (!scriptName) continue;
    wizards.push({
      scriptName,
      name: w.name,
      title: w.title,
      description: w.description,
      submitLabel: w.submit_label,
      fields: w.fields ?? [],
      allowedRoles: w.allowed_roles ?? [],
      enabled: w.enabled,
    });
  }

  // Print templates
  const printTemplateRows = await db
    .selectFrom("_sys_print_templates")
    .select([
      "id",
      "model_id",
      "name",
      "label",
      "html_body",
      "css",
      "header_html",
      "footer_html",
      "show_page_numbers",
      "design_json",
      "paper_size",
      "orientation",
      "direction",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const printTemplates: SmappPrintTemplate[] = [];
  const printTemplateIdToName = new Map<string, string>();
  for (const pt of printTemplateRows) {
    const modelApiName = modelIdToApiName.get(pt.model_id);
    if (!modelApiName) continue;
    printTemplateIdToName.set(pt.id, pt.name);
    printTemplates.push({
      modelApiName,
      name: pt.name,
      label: pt.label,
      htmlTemplate: pt.html_body,
      css: pt.css,
      headerHtml: pt.header_html ?? "",
      footerHtml: pt.footer_html ?? "",
      showPageNumbers: pt.show_page_numbers ?? false,
      ...(pt.design_json !== null && pt.design_json !== undefined
        ? { designJson: PrintDesignDocumentSchema.parse(pt.design_json) }
        : {}),
      paperSize: PrintPaperSizeSchema.parse(pt.paper_size),
      orientation: PrintOrientationSchema.parse(pt.orientation),
      direction: PrintDirectionSchema.parse(pt.direction),
      enabled: pt.enabled,
    });
  }

  // Email templates
  const emailTemplateRows = await db
    .selectFrom("_sys_email_templates")
    .select([
      "id",
      "model_id",
      "name",
      "label",
      "to_expr",
      "cc_expr",
      "reply_to_expr",
      "subject_template",
      "body_html",
      "print_template_id",
      "enabled",
    ])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const emailTemplates: SmappEmailTemplate[] = [];
  for (const et of emailTemplateRows) {
    const modelApiName = modelIdToApiName.get(et.model_id);
    if (!modelApiName) continue;
    emailTemplates.push({
      modelApiName,
      name: et.name,
      label: et.label,
      toExpr: et.to_expr ?? "",
      ccExpr: et.cc_expr ?? "",
      replyToExpr: et.reply_to_expr ?? "",
      subjectTemplate: et.subject_template ?? "",
      bodyHtml: et.body_html ?? "",
      printTemplateName: et.print_template_id
        ? (printTemplateIdToName.get(et.print_template_id) ?? null)
        : null,
      enabled: et.enabled,
    });
  }

  // Dashboards
  const dashboardRows = await db
    .selectFrom("_sys_dashboards")
    .select(["id", "name", "label", "description", "widgets", "allowed_roles", "enabled"])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const defaultDashboardName = app.default_dashboard_id
    ? (dashboardRows.find((d) => d.id === app.default_dashboard_id)?.name ?? null)
    : null;

  const dashboards: SmappDashboard[] = dashboardRows.map((d) => ({
    name: d.name,
    label: d.label,
    description: d.description,
    widgets: d.widgets ?? [],
    allowedRoles: d.allowed_roles ?? [],
    enabled: d.enabled,
  }));

  // Schedules
  const scheduleRows = await db
    .selectFrom("_sys_scheduled_jobs")
    .select(["script_id", "name", "label", "cron_expr", "payload", "max_attempts", "enabled"])
    .where("app_id", "=", appId)
    .orderBy("name", "asc")
    .execute();

  const schedules: SmappSchedule[] = [];
  for (const s of scheduleRows) {
    const scriptName = scriptIdToName.get(s.script_id);
    if (!scriptName) continue;
    schedules.push({
      scriptName,
      name: s.name,
      label: s.label,
      cronExpr: s.cron_expr,
      payload: s.payload ?? {},
      maxAttempts: s.max_attempts,
      enabled: s.enabled,
    });
  }

  // Optional permissions
  let permissions: SmappPermission[] | undefined;
  if (input.includePermissions && modelIds.length > 0) {
    const permRows = await db
      .selectFrom("_sys_permissions")
      .select(["role", "model_id", "can_read", "can_create", "can_update", "can_delete"])
      .where("model_id", "in", modelIds)
      .orderBy("role", "asc")
      .execute();

    permissions = [];
    for (const p of permRows) {
      const modelApiName = modelIdToApiName.get(p.model_id);
      if (!modelApiName) continue;
      permissions.push({
        role: p.role,
        modelApiName,
        canRead: p.can_read,
        canCreate: p.can_create,
        canUpdate: p.can_update,
        canDelete: p.can_delete,
      });
    }
  }

  // Menus (M21)
  const menuRows = await db
    .selectFrom("_sys_app_menus")
    .select([
      "id",
      "parent_id",
      "kind",
      "label",
      "label_ar",
      "icon",
      "model_id",
      "dashboard_id",
      "target_url",
      "sequence",
    ])
    .where("app_id", "=", appId)
    .orderBy("sequence", "asc")
    .orderBy("created_at", "asc")
    .execute();

  const menuIdToKey = new Map<string, string>();
  menuRows.forEach((m, idx) => {
    menuIdToKey.set(m.id, `menu_${idx + 1}`);
  });

  const dashboardIds = menuRows
    .map((m) => m.dashboard_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const dashboardIdToName = new Map<string, string>();
  if (dashboardIds.length > 0) {
    const dashRows = await db
      .selectFrom("_sys_dashboards")
      .select(["id", "name"])
      .where("id", "in", dashboardIds)
      .execute();
    for (const d of dashRows) {
      dashboardIdToName.set(d.id, d.name);
    }
  }

  const menus: SmappMenuNode[] = menuRows.map((m) => ({
    key: menuIdToKey.get(m.id) ?? m.id,
    parentKey: m.parent_id ? (menuIdToKey.get(m.parent_id) ?? null) : null,
    kind: m.kind,
    label: m.label,
    labelAr: m.label_ar,
    icon: m.icon,
    modelApiName: m.model_id ? (modelIdToApiName.get(m.model_id) ?? null) : null,
    dashboardName: m.dashboard_id ? (dashboardIdToName.get(m.dashboard_id) ?? null) : null,
    targetUrl: m.target_url,
    sequence: m.sequence,
  }));

  // Setting Definitions (M21)
  const settingDefRows = await db
    .selectFrom("_sys_setting_definitions")
    .select([
      "model_id",
      "key",
      "label",
      "label_ar",
      "description",
      "field_type",
      "options_json",
      "default_value_json",
      "group_name",
      "sequence",
    ])
    .where("app_id", "=", appId)
    .orderBy("sequence", "asc")
    .orderBy("key", "asc")
    .execute();

  const settingDefinitions: SmappSettingDefinition[] = [];
  for (const sd of settingDefRows) {
    const modelApiName = sd.model_id ? (modelIdToApiName.get(sd.model_id) ?? null) : null;
    if (sd.model_id && !modelApiName) continue;
    settingDefinitions.push({
      modelApiName,
      key: sd.key,
      label: sd.label,
      labelAr: sd.label_ar,
      description: sd.description,
      fieldType: sd.field_type,
      options: Array.isArray(sd.options_json) ? sd.options_json : [],
      defaultValue: sd.default_value_json ?? null,
      groupName: sd.group_name,
      sequence: sd.sequence,
    });
  }

  // Shared saved views (M39: export company-scoped shared views only; exclude personal & role views)
  const savedViews: SmappSavedView[] = [];
  if (modelIds.length > 0) {
    const savedViewRows = await db
      .selectFrom("_sys_saved_views")
      .select(["model_id", "name", "is_default", "config"])
      .where("model_id", "in", modelIds)
      .where("scope", "=", "company")
      .orderBy("name", "asc")
      .orderBy("created_at", "asc")
      .execute();

    const seenSavedViews = new Set<string>();
    for (const sv of savedViewRows) {
      const modelApiName = modelIdToApiName.get(sv.model_id);
      if (!modelApiName) continue;
      const dedupeKey = `${modelApiName}::${sv.name}`;
      if (seenSavedViews.has(dedupeKey)) continue;
      const parsedConfig = SavedViewConfigSchema.safeParse(sv.config);
      if (!parsedConfig.success) continue;
      seenSavedViews.add(dedupeKey);
      savedViews.push({
        modelApiName,
        name: sv.name,
        ...(sv.is_default ? { isDefault: true } : {}),
        config: parsedConfig.data,
      });
    }
  }

  const customViewRows = await db
    .selectFrom("_sys_custom_views")
    .select([
      "api_name",
      "label",
      "description",
      "icon",
      "source_html",
      "source_css",
      "source_ts",
      "allowed_roles",
      "full_screen",
      "mount_mode",
      "target_model_api_name",
      "target_view_type",
      "enabled",
    ])
    .where("app_id", "=", app.id)
    .orderBy("api_name", "asc")
    .execute();

  const customViews: SmappCustomView[] = customViewRows.map((cv) => ({
    apiName: cv.api_name,
    label: cv.label,
    ...(cv.description !== null ? { description: cv.description } : {}),
    ...(cv.icon !== null ? { icon: cv.icon } : {}),
    sourceHtml: cv.source_html,
    sourceCss: cv.source_css,
    sourceTs: cv.source_ts,
    allowedRoles: Array.isArray(cv.allowed_roles) ? cv.allowed_roles : [],
    fullScreen: cv.full_screen,
    mountMode: cv.mount_mode,
    targetModelApiName: cv.target_model_api_name,
    targetViewType: cv.target_view_type,
    enabled: cv.enabled,
  }));

  const docConversionRows = await db
    .selectFrom("_sys_doc_conversions")
    .select([
      "source_model_id",
      "target_model_id",
      "name",
      "label",
      "state_field",
      "allowed_states",
      "header_mappings",
      "line_mapping",
      "allow_partial",
      "allow_multiple",
      "enabled",
    ])
    .where("app_id", "=", app.id)
    .orderBy("name", "asc")
    .execute();

  const docConversions: SmappDocConversion[] = [];
  for (const dc of docConversionRows) {
    const sourceModelApiName = modelIdToApiName.get(dc.source_model_id);
    const targetModelApiName = modelIdToApiName.get(dc.target_model_id);
    if (!sourceModelApiName || !targetModelApiName) continue;
    docConversions.push({
      sourceModelApiName,
      targetModelApiName,
      name: dc.name,
      label: dc.label,
      ...(dc.state_field !== null ? { stateField: dc.state_field } : {}),
      allowedStates: Array.isArray(dc.allowed_states) ? dc.allowed_states : [],
      headerMappings: Array.isArray(dc.header_mappings) ? dc.header_mappings : [],
      ...(dc.line_mapping !== null ? { lineMapping: dc.line_mapping } : {}),
      allowPartial: dc.allow_partial,
      allowMultiple: dc.allow_multiple,
      enabled: dc.enabled,
    });
  }

  const automationRows = await db
    .selectFrom("_sys_automations")
    .select([
      "model_id",
      "name",
      "label",
      "trigger",
      "watch_fields",
      "target_state",
      "condition_filter",
      "actions",
      "enabled",
    ])
    .where("app_id", "=", app.id)
    .orderBy("name", "asc")
    .execute();

  const automations: SmappAutomation[] = [];
  for (const auto of automationRows) {
    const modelApiName = modelIdToApiName.get(auto.model_id);
    if (!modelApiName) continue;
    automations.push({
      modelApiName,
      name: auto.name,
      label: auto.label,
      trigger: auto.trigger,
      watchFields: Array.isArray(auto.watch_fields) ? auto.watch_fields : [],
      ...(auto.target_state !== null ? { targetState: auto.target_state } : {}),
      ...(auto.condition_filter !== null ? { conditionFilter: auto.condition_filter } : {}),
      actions: Array.isArray(auto.actions) ? auto.actions : [],
      enabled: auto.enabled,
    });
  }

  const recordDependency = (depApp: string, depModel: string): void => {
    if (depApp === app.api_name) return;
    let set = dependencyMap.get(depApp);
    if (!set) {
      set = new Set<string>();
      dependencyMap.set(depApp, set);
    }
    set.add(depModel);
  };

  const extRows = await db
    .selectFrom("_sys_model_extensions")
    .select([
      "id",
      "target_model_id",
      "owned_field_ids",
      "form_layout_patches",
      "stat_buttons",
      "owned_script_ids",
      "owned_action_ids",
    ])
    .where("extending_app_id", "=", app.id)
    .orderBy("created_at", "asc")
    .execute();

  const modelExtensions: SmappModelExtension[] = [];
  for (const extRow of extRows) {
    const targetModelRow = await db
      .selectFrom("_sys_models")
      .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
      .select([
        "_sys_models.id as model_id",
        "_sys_models.api_name as model_api_name",
        "_sys_apps.api_name as app_api_name",
      ])
      .where("_sys_models.id", "=", extRow.target_model_id)
      .executeTakeFirst();
    if (!targetModelRow) continue;

    recordDependency(targetModelRow.app_api_name, targetModelRow.model_api_name);

    const ownedFieldIds = Array.isArray(extRow.owned_field_ids)
      ? extRow.owned_field_ids.filter((id): id is string => typeof id === "string")
      : [];
    const ownedScriptIds = Array.isArray(extRow.owned_script_ids)
      ? extRow.owned_script_ids.filter((id): id is string => typeof id === "string")
      : [];
    const ownedActionIds = Array.isArray(extRow.owned_action_ids)
      ? extRow.owned_action_ids.filter((id): id is string => typeof id === "string")
      : [];

    const extFields: SmappField[] = [];
    if (ownedFieldIds.length > 0) {
      const fRows = await db
        .selectFrom("_sys_fields")
        .leftJoin("_sys_relations", "_sys_relations.field_id", "_sys_fields.id")
        .select([
          "_sys_fields.id",
          "_sys_fields.api_name",
          "_sys_fields.label",
          "_sys_fields.type",
          "_sys_fields.required",
          "_sys_fields.is_unique",
          "_sys_fields.config",
          "_sys_fields.readable_roles",
          "_sys_fields.writable_roles",
          "_sys_relations.target_model_id",
          "_sys_relations.on_delete",
          "_sys_relations.kind as relation_kind",
          "_sys_relations.inverse_field_id",
        ])
        .where("_sys_fields.id", "in", ownedFieldIds)
        .where("_sys_fields.status", "=", "active")
        .orderBy("_sys_fields.position", "asc")
        .execute();

      for (const f of fRows) {
        let relation: SmappField["relation"];
        if (f.target_model_id) {
          const tModel = await db
            .selectFrom("_sys_models")
            .innerJoin("_sys_apps", "_sys_apps.id", "_sys_models.app_id")
            .select([
              "_sys_models.api_name as model_api_name",
              "_sys_apps.api_name as app_api_name",
            ])
            .where("_sys_models.id", "=", f.target_model_id)
            .executeTakeFirst();
          if (tModel) {
            recordDependency(tModel.app_api_name, tModel.model_api_name);
            let inverseFieldApiName: string | undefined;
            if (f.inverse_field_id) {
              const inv = await db
                .selectFrom("_sys_fields")
                .select("api_name")
                .where("id", "=", f.inverse_field_id)
                .executeTakeFirst();
              inverseFieldApiName = inv?.api_name;
            }
            const cfg = (f.config ?? {}) as Record<string, unknown>;
            relation = {
              targetAppApiName: tModel.app_api_name,
              targetModelApiName: tModel.model_api_name,
              onDelete: f.on_delete ?? "set_null",
              ...(f.relation_kind ? { kind: f.relation_kind } : {}),
              ...(inverseFieldApiName ? { inverseFieldApiName } : {}),
              ...(Array.isArray(cfg.columns)
                ? { columns: cfg.columns.filter((c): c is string => typeof c === "string") }
                : {}),
              ...(Array.isArray(cfg.sumColumns)
                ? { sumColumns: cfg.sumColumns.filter((c): c is string => typeof c === "string") }
                : {}),
            };
          }
        }
        const rawConfig = (f.config ?? {}) as Record<string, unknown>;
        const cleanedConfig: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(rawConfig)) {
          if (
            k === "targetAppId" ||
            k === "targetModelId" ||
            k === "inverseFieldId" ||
            k === "onDelete" ||
            k === "columns" ||
            k === "sumColumns" ||
            k === "domain" ||
            k === "allowLinkExisting" ||
            k === "allowCreateNew" ||
            k === "allowReassign"
          ) {
            continue;
          }
          cleanedConfig[k] = v;
        }
        extFields.push({
          apiName: f.api_name,
          label: f.label,
          type: f.type,
          required: f.required,
          unique: f.is_unique,
          config: cleanedConfig,
          ...(f.readable_roles ? { readableRoles: f.readable_roles } : {}),
          ...(f.writable_roles ? { writableRoles: f.writable_roles } : {}),
          ...(relation ? { relation } : {}),
        });
      }
    }

    const extScripts: SmappScript[] = [];
    const extScriptIdToName = new Map<string, string>();
    if (ownedScriptIds.length > 0) {
      const sRows = await db
        .selectFrom("_sys_scripts")
        .select([
          "id",
          "name",
          "label",
          "trigger",
          "watch_fields",
          "sealed",
          "source_ts",
          "compiled_js",
          "sdk_version",
          "enabled",
        ])
        .where("id", "in", ownedScriptIds)
        .execute();
      for (const s of sRows) {
        extScriptIdToName.set(s.id, s.name);
        extScripts.push({
          name: s.name,
          label: s.label,
          trigger: s.trigger,
          modelApiName: targetModelRow.model_api_name,
          ...(Array.isArray(s.watch_fields) ? { watchFields: s.watch_fields } : {}),
          ...(s.sealed ? { sealed: true, compiledJs: s.compiled_js } : { sourceTs: s.source_ts }),
          ...(s.sdk_version ? { sdkVersion: s.sdk_version } : {}),
          enabled: s.enabled,
        });
      }
    }

    const extActions: SmappAction[] = [];
    if (ownedActionIds.length > 0) {
      const aRows = await db
        .selectFrom("_sys_actions")
        .select([
          "id",
          "script_id",
          "name",
          "label",
          "placement",
          "form_location",
          "variant",
          "required_permission",
          "allowed_roles",
          "visibility_expr",
          "confirm_title",
          "confirm_message",
          "position",
          "enabled",
        ])
        .where("id", "in", ownedActionIds)
        .execute();
      for (const a of aRows) {
        let scriptName = extScriptIdToName.get(a.script_id);
        if (!scriptName) {
          const s = await db
            .selectFrom("_sys_scripts")
            .select("name")
            .where("id", "=", a.script_id)
            .executeTakeFirst();
          scriptName = s?.name;
        }
        if (!scriptName) continue;
        extActions.push({
          modelApiName: targetModelRow.model_api_name,
          scriptName,
          name: a.name,
          label: a.label,
          placement: a.placement,
          formLocation: a.form_location,
          variant: a.variant,
          requiredPermission: a.required_permission,
          allowedRoles: Array.isArray(a.allowed_roles) ? a.allowed_roles : [],
          ...(a.visibility_expr !== null ? { visibilityExpr: a.visibility_expr } : {}),
          ...(a.confirm_title !== null ? { confirmTitle: a.confirm_title } : {}),
          ...(a.confirm_message !== null ? { confirmMessage: a.confirm_message } : {}),
          position: a.position,
          enabled: a.enabled,
        });
      }
    }

    const patches = Array.isArray(extRow.form_layout_patches)
      ? (extRow.form_layout_patches as SmappFormLayoutPatch[])
      : [];
    const statButtons = Array.isArray(extRow.stat_buttons)
      ? (extRow.stat_buttons as StatButtonOverride[])
      : [];

    modelExtensions.push({
      targetAppApiName: targetModelRow.app_api_name,
      targetModelApiName: targetModelRow.model_api_name,
      ...(extFields.length > 0 ? { fields: extFields } : {}),
      ...(extScripts.length > 0 ? { scripts: extScripts } : {}),
      ...(extActions.length > 0 ? { actions: extActions } : {}),
      ...(patches.length > 0 ? { formLayoutPatches: patches } : {}),
      ...(statButtons.length > 0 ? { statButtons } : {}),
    });
  }

  const dependencies: SmappDependency[] = Array.from(dependencyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([appApiName, modelSet]) => ({
      appApiName,
      modelApiNames: Array.from(modelSet).sort(),
    }));

  const iconConfig = parseStoredIconConfig(app.icon_config);

  const pkg: SmappPackage = SmappPackageSchema.parse({
    formatVersion: SMAPP_LATEST_FORMAT_VERSION,
    manifest: {
      apiName: app.api_name,
      label: app.label,
      version: input.version,
      sdkVersion: app.sdk_version,
      minPlatformVersion: PLATFORM_VERSION,
      ...(input.description ? { description: input.description } : {}),
      ...(input.author ? { author: input.author } : {}),
      ...(iconConfig !== null ? { iconConfig } : {}),
      ...(defaultDashboardName !== null ? { defaultDashboardName } : {}),
      exportedAt: new Date().toISOString(),
      dependencies,
    },
    models,
    ...(modelExtensions.length > 0 ? { modelExtensions } : {}),
    sequences,
    workflows,
    rules,
    ...(recordRules.length > 0 ? { recordRules } : {}),
    scripts,
    actions,
    activityTypes,
    wizards,
    printTemplates,
    ...(emailTemplates.length > 0 ? { emailTemplates } : {}),
    dashboards,
    schedules,
    ...(permissions !== undefined ? { permissions } : {}),
    ...(menus.length > 0 ? { menus } : {}),
    ...(settingDefinitions.length > 0 ? { settingDefinitions } : {}),
    ...(savedViews.length > 0 ? { savedViews } : {}),
    ...(customViews.length > 0 ? { customViews } : {}),
    ...(docConversions.length > 0 ? { docConversions } : {}),
    ...(automations.length > 0 ? { automations } : {}),
  });

  const canonical = canonicalizeSmappJson(pkg);
  const checksumSha256 = createHash("sha256").update(canonical, "utf8").digest("hex");

  return {
    fileName: `${app.api_name}-${input.version}.smapp`,
    checksumSha256,
    package: pkg,
  };
}
