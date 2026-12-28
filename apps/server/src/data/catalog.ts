import { createHash } from "node:crypto";
import {
  type ActionPermission,
  type AppMenuNodeDto,
  type AppMenuTreeNodeDto,
  type AuthUser,
  type CatalogAction,
  type CatalogActivityType,
  type CatalogApp,
  type CatalogCustomView,
  type CatalogField,
  type CatalogFormLayout,
  type CatalogModel,
  type CatalogPermissions,
  type CatalogPrintTemplate,
  type CatalogResponse,
  type CatalogUiRule,
  type CatalogWizard,
  type CatalogWorkflow,
  type CatalogWorkflowTransition,
  DEFAULT_ACTIVITY_TYPES,
  isSequenceFieldReadonly,
  type StatButtonOverride,
  type WorkflowTransition,
} from "@erp/shared";
import { sql } from "kysely";
import type { DbClient } from "../db/client.js";
import { CurrencyService } from "../currencies/service.js";
import { canReadField, canWriteField } from "./field-acl.js";
import { resolveStatButtonsBatch } from "./stat-buttons.js";
import { buildMenuTree } from "../menus/service.js";
import { parseStoredIconConfig } from "../metadata/app-icon.js";
import { parseStoredSettings } from "../metadata/repository.js";

interface RawCatalogAction extends CatalogAction {
  requiredPermission: ActionPermission;
  allowedRoles: string[];
}

interface RawCatalogWizard extends CatalogWizard {
  allowedRoles: string[];
}

interface RawCatalogWorkflow {
  id?: string;
  fieldApiName: string;
  label?: string | null;
  isPrimary?: boolean;
  showInForm?: boolean;
  position?: number;
  initialState: string;
  lockedStates: string[];
  transitions: WorkflowTransition[];
}

function sanitizeFieldConfig(
  type: string,
  config: Record<string, unknown>,
): Record<string, unknown> {
  const rest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) {
    if (k === "sequenceId") continue;
    if (type === "many_to_one" && k === "targetModelId") continue;
    rest[k] = v;
  }
  return rest;
}

export class CatalogService {
  constructor(private readonly db: DbClient) {}

  async getCatalog(
    user: AuthUser,
    activeCompanyId?: string,
  ): Promise<{ catalog: CatalogResponse; etag: string }> {
    const isAdmin = user.roles.includes("admin");

    const apps = await this.db
      .selectFrom("_sys_apps")
      .select([
        "id",
        "api_name",
        "label",
        "icon_config",
        "default_dashboard_id",
        sql<RawCatalogWizard[]>`coalesce((
          select json_agg(
            json_build_object(
              'name', w.name,
              'title', w.title,
              'description', w.description,
              'submitLabel', w.submit_label,
              'fields', w.fields,
              'allowedRoles', w.allowed_roles
            )
            order by w.name asc
          )
          from _sys_wizards w
          where w.app_id = _sys_apps.id
            and w.enabled = true
        ), '[]'::json)`.as("wizards"),
      ])
      .where("installed_state", "=", "installed")
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute();

    const activeModels = await this.db
      .selectFrom("_sys_models")
      .select([
        "id",
        "app_id",
        "api_name",
        "label",
        "scope",
        "revision",
        "settings",
        sql<CatalogUiRule[]>`coalesce((
          select json_agg(
            json_build_object(
              'name', r.name,
              'targetField', r.target_field,
              'effect', r.ui_effect,
              'expression', r.expression
            )
            order by r.name asc
          )
          from _sys_rules r
          where r.model_id = _sys_models.id
            and r.kind = 'ui_condition'
            and r.enabled = true
            and r.target_field is not null
            and r.ui_effect is not null
        ), '[]'::json)`.as("ui_rules"),
        sql<RawCatalogAction[]>`coalesce((
          select json_agg(
            json_build_object(
              'name', a.name,
              'label', a.label,
              'placement', a.placement,
              'formLocation', a.form_location,
              'variant', a.variant,
              'requiredPermission', a.required_permission,
              'allowedRoles', a.allowed_roles,
              'visibilityExpr', a.visibility_expr,
              'confirmTitle', a.confirm_title,
              'confirmMessage', a.confirm_message,
              'position', a.position
            )
            order by a.position asc, a.name asc
          )
          from _sys_actions a
          where a.model_id = _sys_models.id
            and a.enabled = true
        ), '[]'::json)`.as("actions"),
        sql<CatalogActivityType[]>`coalesce((
          select json_agg(
            json_build_object(
              'id', at.id,
              'name', at.name,
              'label', at.label,
              'icon', at.icon,
              'color', at.color,
              'defaultDueDays', at.default_due_days,
              'hasScript', (at.script_id is not null),
              'position', at.position
            )
            order by at.position asc, at.name asc
          )
          from _sys_activity_types at
          where at.model_id = _sys_models.id
            and at.enabled = true
        ), '[]'::json)`.as("activity_types"),
        sql<boolean>`exists(
          select 1 from _sys_activity_types at_any where at_any.model_id = _sys_models.id
        )`.as("has_custom_activity_types"),
        sql<Array<string[] | null>>`coalesce((
          select json_agg(s.watch_fields)
          from _sys_scripts s
          where s.model_id = _sys_models.id
            and s.trigger = 'field_change'
            and s.enabled = true
        ), '[]'::json)`.as("field_change_watch_lists"),
        sql<boolean>`exists(
          select 1
          from _sys_scripts s
          where s.model_id = _sys_models.id
            and s.trigger = 'on_load'
            and s.enabled = true
        )`.as("has_on_load_script"),
        sql<RawCatalogWorkflow[]>`coalesce((
          select json_agg(
            json_build_object(
              'id', wf.id,
              'fieldApiName', f.api_name,
              'label', wf.label,
              'isPrimary', wf.is_primary,
              'showInForm', wf.show_in_form,
              'position', wf.position,
              'initialState', wf.initial_state,
              'lockedStates', wf.locked_states,
              'transitions', wf.transitions
            )
            order by wf.is_primary desc, wf.position asc, wf.created_at asc
          )
          from _sys_workflows wf
          inner join _sys_fields f on f.id = wf.field_id
          where wf.model_id = _sys_models.id
            and wf.enabled = true
            and f.status = 'active'
        ), '[]'::json)`.as("workflows"),
        sql<CatalogPrintTemplate[]>`coalesce((
          select json_agg(
            json_build_object(
              'name', pt.name,
              'label', pt.label
            )
            order by pt.name asc
          )
          from _sys_print_templates pt
          where pt.model_id = _sys_models.id
            and pt.enabled = true
        ), '[]'::json)`.as("print_templates"),
      ])
      .where("status", "=", "active")
      .orderBy("created_at", "asc")
      .orderBy("id", "asc")
      .execute();

    const activeFields = await this.db
      .selectFrom("_sys_fields as f")
      .leftJoin("_sys_relations as r", "r.field_id", "f.id")
      .select([
        "f.id",
        "f.model_id",
        "f.api_name",
        "f.label",
        "f.type",
        "f.required",
        "f.is_unique",
        "f.config",
        "f.position",
        "f.readable_roles",
        "f.writable_roles",
        "r.target_model_id",
        "r.kind as relation_kind",
        "r.inverse_field_id",
      ])
      .where("f.status", "=", "active")
      .orderBy("f.position", "asc")
      .orderBy("f.id", "asc")
      .execute();

    const permsByModel = new Map<string, CatalogPermissions>();
    if (!isAdmin && user.roles.length > 0) {
      const permRows = await this.db
        .selectFrom("_sys_permissions")
        .select(["model_id", "can_read", "can_create", "can_update", "can_delete"])
        .where("role", "in", user.roles)
        .execute();

      for (const row of permRows) {
        const current = permsByModel.get(row.model_id) ?? {
          read: false,
          create: false,
          update: false,
          delete: false,
        };
        permsByModel.set(row.model_id, {
          read: current.read || row.can_read,
          create: current.create || row.can_create,
          update: current.update || row.can_update,
          delete: current.delete || row.can_delete,
        });
      }
    }

    const appById = new Map(apps.map((a) => [a.id, a]));
    const activeModelIds = activeModels.map((m) => m.id);
    const extensionSourceAppByFieldId = new Map<string, string>();
    if (activeModelIds.length > 0) {
      const extRows = await this.db
        .selectFrom("_sys_model_extensions")
        .select(["extending_app_id", "owned_field_ids"])
        .where("target_model_id", "in", activeModelIds)
        .execute();
      for (const ext of extRows) {
        const sourceAppApiName = appById.get(ext.extending_app_id)?.api_name;
        if (!sourceAppApiName || !Array.isArray(ext.owned_field_ids)) continue;
        for (const fid of ext.owned_field_ids) {
          if (typeof fid === "string" && fid.length > 0) {
            extensionSourceAppByFieldId.set(fid, sourceAppApiName);
          }
        }
      }
    }

    const activeModelInfoById = new Map<string, { appApiName: string; modelApiName: string }>();
    for (const m of activeModels) {
      const parentApp = appById.get(m.app_id);
      if (parentApp) {
        activeModelInfoById.set(m.id, { appApiName: parentApp.api_name, modelApiName: m.api_name });
      }
    }

    const readableModelIds = new Set<string>();
    const modelPermissions = new Map<string, CatalogPermissions>();
    for (const m of activeModels) {
      const perms: CatalogPermissions = isAdmin
        ? { read: true, create: true, update: true, delete: true }
        : (permsByModel.get(m.id) ?? {
            read: false,
            create: false,
            update: false,
            delete: false,
          });
      if (perms.read) {
        readableModelIds.add(m.id);
        modelPermissions.set(m.id, perms);
      }
    }

    const fieldApiNameById = new Map(activeFields.map((f) => [f.id, f.api_name]));
    const fieldsByModel = new Map<string, CatalogField[]>();
    const fieldMetaByModel = new Map<string, Map<string, { apiName: string; type: string }>>();
    for (const f of activeFields) {
      if (!readableModelIds.has(f.model_id)) {
        continue;
      }
      const aclSubject = {
        apiName: f.api_name,
        readableRoles: f.readable_roles ?? null,
        writableRoles: f.writable_roles ?? null,
      };
      if (!canReadField(user, aclSubject)) {
        continue;
      }
      const seqReadonly = isSequenceFieldReadonly(f);
      const isReadonly = !canWriteField(user, aclSubject) || seqReadonly;
      const idMap = fieldMetaByModel.get(f.model_id) ?? new Map();
      idMap.set(f.id, { apiName: f.api_name, type: f.type });
      fieldMetaByModel.set(f.model_id, idMap);

      const list = fieldsByModel.get(f.model_id) ?? [];
      const targetInfo =
        f.target_model_id !== null ? activeModelInfoById.get(f.target_model_id) : undefined;

      const rawDefault = f.config.defaultValue;
      const hasDefault =
        rawDefault === null ||
        typeof rawDefault === "string" ||
        typeof rawDefault === "number" ||
        typeof rawDefault === "boolean";
      const hasAutoSeq = typeof f.config.sequenceId === "string" && f.config.sequenceId.length > 0;

      list.push({
        apiName: f.api_name,
        label: f.label,
        type: f.type,
        required: f.required,
        unique: f.is_unique,
        position: f.position,
        config: sanitizeFieldConfig(f.type, f.config),
        ...(hasDefault ? { defaultValue: rawDefault } : {}),
        ...(hasAutoSeq ? { autoSequence: true } : {}),
        ...(f.readable_roles ? { readableRoles: f.readable_roles } : {}),
        ...(f.writable_roles ? { writableRoles: f.writable_roles } : {}),
        ...(isReadonly ? { readonly: true } : {}),
        ...(extensionSourceAppByFieldId.has(f.id)
          ? { extensionSourceApp: extensionSourceAppByFieldId.get(f.id) }
          : {}),
        ...(f.target_model_id !== null && targetInfo !== undefined
          ? {
              relation: {
                app: targetInfo.appApiName,
                model: targetInfo.modelApiName,
                targetReadable: readableModelIds.has(f.target_model_id),
                ...(f.relation_kind && f.relation_kind !== "many_to_one"
                  ? { kind: f.relation_kind }
                  : {}),
                ...(f.inverse_field_id && fieldApiNameById.has(f.inverse_field_id)
                  ? { inverseField: fieldApiNameById.get(f.inverse_field_id) }
                  : {}),
                ...(f.type === "one_to_many" && Array.isArray(f.config.columns)
                  ? {
                      columns: f.config.columns.filter((c): c is string => typeof c === "string"),
                    }
                  : {}),
                ...(f.type === "one_to_many" && Array.isArray(f.config.sumColumns)
                  ? {
                      sumColumns: f.config.sumColumns.filter(
                        (c): c is string => typeof c === "string",
                      ),
                    }
                  : {}),
              },
            }
          : {}),
      });
      fieldsByModel.set(f.model_id, list);
    }

    const visibleModelIds: string[] = [];
    const overridesByModelId = new Map<string, readonly StatButtonOverride[] | undefined>();
    for (const m of activeModels) {
      const perms = modelPermissions.get(m.id);
      if (perms) {
        visibleModelIds.push(m.id);
        const ps = parseStoredSettings(m.settings);
        if (ps.statButtons) {
          overridesByModelId.set(m.id, ps.statButtons);
        }
      }
    }
    const statButtonsByModel = await resolveStatButtonsBatch(this.db, {
      modelIds: visibleModelIds,
      user,
      overridesByModelId,
      readableModelIds,
    });

    const modelsByApp = new Map<string, CatalogModel[]>();
    for (const m of activeModels) {
      const perms = modelPermissions.get(m.id);
      if (!perms) {
        continue;
      }
      const parsedSettings = parseStoredSettings(m.settings);
      const idMap = fieldMetaByModel.get(m.id);

      let displayField: string | null = null;
      if (parsedSettings.displayFieldId && idMap) {
        const df = idMap.get(parsedSettings.displayFieldId);
        if (df && df.type === "text") {
          displayField = df.apiName;
        }
      }

      let defaultColumns: string[] | null = null;
      if (parsedSettings.defaultColumnIds && idMap) {
        const mapped = parsedSettings.defaultColumnIds
          .map((id) => idMap.get(id)?.apiName)
          .filter((name): name is string => name !== undefined);
        if (mapped.length > 0) {
          defaultColumns = mapped;
        }
      }

      let formLayout: CatalogFormLayout | null = null;
      if (parsedSettings.formLayout && idMap) {
        const mapIds = (ids: readonly string[] | undefined): string[] =>
          (ids ?? [])
            .map((id) => idMap.get(id)?.apiName)
            .filter((name): name is string => name !== undefined);
        const rawLayout = parsedSettings.formLayout;
        const mappedFieldSpans: Record<string, 1 | 2> = {};
        if (rawLayout.fieldSpans) {
          for (const [fid, span] of Object.entries(rawLayout.fieldSpans)) {
            const apiName = idMap.get(fid)?.apiName;
            if (apiName && (span === 1 || span === 2)) {
              mappedFieldSpans[apiName] = span;
            }
          }
        }
        formLayout = {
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
          ...(Object.keys(mappedFieldSpans).length > 0 ? { fieldSpans: mappedFieldSpans } : {}),
        };
      }

      const rawActions = Array.isArray(m.actions) ? m.actions : [];
      const permittedActions: CatalogAction[] = rawActions
        .filter((a) => {
          if (!perms[a.requiredPermission]) {
            return false;
          }
          if (isAdmin) {
            return true;
          }
          const roles = Array.isArray(a.allowedRoles) ? a.allowedRoles : [];
          return roles.length === 0 || roles.some((r) => user.roles.includes(r));
        })
        .map((a) => ({
          name: a.name,
          label: a.label,
          placement: a.placement,
          formLocation: a.formLocation ?? "bar",
          variant: a.variant,
          visibilityExpr: a.visibilityExpr,
          confirmTitle: a.confirmTitle,
          confirmMessage: a.confirmMessage,
          position: a.position,
        }));

      const activityTypes: CatalogActivityType[] = m.has_custom_activity_types
        ? Array.isArray(m.activity_types)
          ? m.activity_types
          : []
        : DEFAULT_ACTIVITY_TYPES.map((def) => ({
            id: `default:${def.name}`,
            name: def.name,
            label: def.label,
            icon: def.icon,
            color: def.color,
            defaultDueDays: def.defaultDueDays,
            hasScript: false,
            position: def.position,
          }));

      const rawWatchLists = Array.isArray(m.field_change_watch_lists)
        ? m.field_change_watch_lists
        : [];
      let fieldChangeFields: string[] = [];
      if (rawWatchLists.length > 0) {
        if (rawWatchLists.some((w) => w === null)) {
          fieldChangeFields = ["*"];
        } else {
          fieldChangeFields = Array.from(
            new Set(rawWatchLists.flatMap((w) => (Array.isArray(w) ? w : []))),
          ).sort();
        }
      }

      const rawWorkflows = Array.isArray(m.workflows) ? m.workflows : [];
      const catalogWorkflows: CatalogWorkflow[] = rawWorkflows.map((wf) => {
        const rawTransitions = Array.isArray(wf.transitions) ? wf.transitions : [];
        const permittedTransitions: CatalogWorkflowTransition[] = perms.update
          ? rawTransitions
              .filter((tr) => {
                if (isAdmin) {
                  return true;
                }
                const roles = Array.isArray(tr.allowedRoles) ? tr.allowedRoles : [];
                return roles.length === 0 || roles.some((r) => user.roles.includes(r));
              })
              .map((tr) => ({
                name: tr.name,
                label: tr.label,
                fromStates: Array.isArray(tr.fromStates) ? tr.fromStates : [],
                toState: tr.toState,
                variant: tr.variant ?? "default",
                guardExpr: tr.guardExpr ?? null,
                confirmTitle: tr.confirmTitle ?? null,
                confirmMessage: tr.confirmMessage ?? null,
              }))
          : [];

        return {
          ...(wf.id ? { id: wf.id } : {}),
          fieldApiName: wf.fieldApiName,
          label: wf.label ?? null,
          isPrimary: Boolean(wf.isPrimary),
          showInForm: Boolean(wf.showInForm),
          position: wf.position ?? 0,
          initialState: wf.initialState,
          lockedStates: Array.isArray(wf.lockedStates) ? wf.lockedStates : [],
          transitions: permittedTransitions,
        };
      });

      const catalogWorkflow: CatalogWorkflow | null =
        catalogWorkflows.find((wf) => wf.isPrimary) ?? catalogWorkflows[0] ?? null;

      const list = modelsByApp.get(m.app_id) ?? [];
      list.push({
        apiName: m.api_name,
        label: m.label,
        scope: m.scope,
        revision: m.revision,
        displayField,
        displayTemplate: parsedSettings.displayTemplate ?? null,
        defaultColumns,
        softDelete: Boolean(parsedSettings.softDelete),
        formLayout,
        statButtons: statButtonsByModel.get(m.id) ?? [],
        permissions: perms,
        fields: fieldsByModel.get(m.id) ?? [],
        uiRules: Array.isArray(m.ui_rules) ? m.ui_rules : [],
        actions: permittedActions,
        activityTypes,
        fieldChangeFields,
        hasOnLoadScript: Boolean(m.has_on_load_script),
        workflow: catalogWorkflow,
        workflows: catalogWorkflows,
        printTemplates: Array.isArray(m.print_templates) ? m.print_templates : [],
        ledgerConfig: parsedSettings.ledgerConfig ?? null,
        viewConfig: parsedSettings.viewConfig ?? null,
      });
      modelsByApp.set(m.app_id, list);
    }

    const [menuRows, settingAppRows, defaultDashboardRows, customViewRows] = await Promise.all([
      this.db
        .selectFrom("_sys_app_menus as mn")
        .leftJoin("_sys_models as m", "m.id", "mn.model_id")
        .select([
          "mn.id",
          "mn.app_id",
          "mn.parent_id",
          "mn.kind",
          "mn.label",
          "mn.label_ar",
          "mn.icon",
          "mn.model_id",
          "m.api_name as model_api_name",
          "mn.dashboard_id",
          "mn.target_url",
          "mn.sequence",
          "mn.package_managed",
        ])
        .orderBy("mn.sequence", "asc")
        .orderBy("mn.created_at", "asc")
        .execute(),
      this.db.selectFrom("_sys_setting_definitions").select("app_id").distinct().execute(),
      (() => {
        const ids = apps
          .map((a) => a.default_dashboard_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0);
        if (ids.length === 0) {
          return Promise.resolve([]);
        }
        return this.db
          .selectFrom("_sys_dashboards")
          .select(["id", "app_id", "enabled", "allowed_roles"])
          .where("id", "in", ids)
          .execute();
      })(),
      this.db
        .selectFrom("_sys_custom_views")
        .select([
          "app_id",
          "api_name",
          "label",
          "description",
          "icon",
          "full_screen",
          "mount_mode",
          "target_model_api_name",
          "target_view_type",
          "allowed_roles",
        ])
        .where("enabled", "=", true)
        .orderBy("api_name", "asc")
        .execute(),
    ]);

    const dashboardById = new Map(defaultDashboardRows.map((d) => [d.id, d]));

    const customViewsByApp = new Map<string, CatalogCustomView[]>();
    for (const cv of customViewRows) {
      const allowed = Array.isArray(cv.allowed_roles) ? cv.allowed_roles : [];
      const permitted =
        isAdmin || allowed.length === 0 || allowed.some((r) => user.roles.includes(r));
      if (!permitted) {
        continue;
      }
      const list = customViewsByApp.get(cv.app_id) ?? [];
      list.push({
        apiName: cv.api_name,
        label: cv.label,
        description: cv.description,
        icon: cv.icon,
        fullScreen: cv.full_screen,
        mountMode: cv.mount_mode,
        targetModelApiName: cv.target_model_api_name,
        targetViewType: cv.target_view_type,
      });
      customViewsByApp.set(cv.app_id, list);
    }

    const appsWithSettings = new Set(settingAppRows.map((r) => r.app_id));
    const menuNodesByApp = new Map<string, AppMenuNodeDto[]>();
    for (const r of menuRows) {
      const list = menuNodesByApp.get(r.app_id) ?? [];
      list.push({
        id: r.id,
        appId: r.app_id,
        parentId: r.parent_id,
        kind: r.kind,
        label: r.label,
        labelAr: r.label_ar,
        icon: r.icon,
        modelId: r.model_id,
        modelApiName: r.model_api_name ?? null,
        dashboardId: r.dashboard_id,
        targetUrl: r.target_url,
        sequence: r.sequence,
        packageManaged: r.package_managed,
      });
      menuNodesByApp.set(r.app_id, list);
    }

    const pruneMenuTree = (nodes: AppMenuTreeNodeDto[]): AppMenuTreeNodeDto[] => {
      const result: AppMenuTreeNodeDto[] = [];
      for (const node of nodes) {
        if (node.kind === "model") {
          if (node.modelId && readableModelIds.has(node.modelId)) {
            result.push(node);
          }
          continue;
        }
        if (node.kind === "folder") {
          const children = pruneMenuTree(node.children);
          if (children.length > 0) {
            result.push({ ...node, children });
          }
          continue;
        }
        result.push(node);
      }
      return result;
    };

    const catalogApps: CatalogApp[] = [];
    for (const a of apps) {
      const models = modelsByApp.get(a.id) ?? [];
      const appCustomViews = customViewsByApp.get(a.id) ?? [];
      if (models.length === 0 && appCustomViews.length === 0) {
        continue;
      }
      const rawWizards = Array.isArray(a.wizards) ? a.wizards : [];
      const permittedWizards: CatalogWizard[] = rawWizards
        .filter((w) => {
          if (isAdmin) {
            return true;
          }
          const roles = Array.isArray(w.allowedRoles) ? w.allowedRoles : [];
          return roles.length === 0 || roles.some((r) => user.roles.includes(r));
        })
        .map((w) => ({
          name: w.name,
          title: w.title,
          description: w.description,
          submitLabel: w.submitLabel,
          fields: Array.isArray(w.fields) ? w.fields : [],
        }));
      const rawMenus = menuNodesByApp.get(a.id) ?? [];
      const menus = rawMenus.length > 0 ? pruneMenuTree(buildMenuTree(rawMenus)) : [];
      let visibleDefaultDashboardId: string | null = null;
      if (a.default_dashboard_id) {
        const dash = dashboardById.get(a.default_dashboard_id);
        if (dash && dash.app_id === a.id && dash.enabled) {
          const allowed = Array.isArray(dash.allowed_roles) ? dash.allowed_roles : [];
          if (isAdmin || allowed.length === 0 || allowed.some((r) => user.roles.includes(r))) {
            visibleDefaultDashboardId = dash.id;
          }
        }
      }
      catalogApps.push({
        apiName: a.api_name,
        label: a.label,
        iconConfig: parseStoredIconConfig(a.icon_config),
        defaultDashboardId: visibleDefaultDashboardId,
        models,
        wizards: permittedWizards,
        customViews: customViewsByApp.get(a.id) ?? [],
        menus,
        hasSettings: appsWithSettings.has(a.id),
      });
    }

    const currencyService = new CurrencyService(this.db);
    const activeCurrencies = await currencyService.listCurrencies(true);
    let baseCurrencyCode: string | undefined;
    let fiscalLockDate: string | null | undefined;
    if (activeCompanyId) {
      const companyRow = await this.db
        .selectFrom("_sys_companies")
        .select(["base_currency_code", "fiscal_lock_date"])
        .where("id", "=", activeCompanyId)
        .executeTakeFirst();
      baseCurrencyCode = companyRow?.base_currency_code;
      if (companyRow) {
        const rawLock = companyRow.fiscal_lock_date;
        fiscalLockDate =
          rawLock === null || rawLock === undefined
            ? null
            : rawLock instanceof Date
              ? rawLock.toISOString().slice(0, 10)
              : rawLock.slice(0, 10);
      }
    }

    const catalog: CatalogResponse = {
      apps: catalogApps,
      ...(baseCurrencyCode !== undefined ? { baseCurrencyCode } : {}),
      ...(fiscalLockDate !== undefined ? { fiscalLockDate } : {}),
      currencies: activeCurrencies,
    };
    const hash = createHash("sha256").update(JSON.stringify(catalog)).digest("hex");
    const etag = `"${hash}"`;

    return { catalog, etag };
  }
}
