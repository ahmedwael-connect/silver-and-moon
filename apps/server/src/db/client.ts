import type {
  ActionFormLocation,
  ActionPermission,
  ActionPlacement,
  ActionVariant,
  ApiKeyScope,
  AppIconConfig,
  AppMenuKind,
  AutomationActionStep,
  AutomationRunStatus,
  AutomationTrigger,
  CompatNoticeSeverity,
  CurrencySymbolPosition,
  CustomViewMountMode,
  CustomViewOverrideTarget,
  DashboardWidget,
  DocFieldMapping,
  DocLineMapping,
  FieldType,
  FilterNode,
  JobKind,
  JobStatus,
  ManifestMigrationStep,
  ModelScope,
  ModelSettings,
  NotificationVariant,
  OnDeleteAction,
  PackageInstallMode,
  PortalDecision,
  PortalLang,
  RuleKind,
  SavedViewConfig,
  SavedViewScope,
  ScriptLogItem,
  ScriptRunStatus,
  ScriptTrigger,
  SdkVersion,
  SequenceResetPeriod,
  SettingFieldType,
  SettingOption,
  UiRuleEffect,
  WebhookEvent,
  WizardField,
  WorkflowTransition,
} from "@erp/shared";
import { type Generated, Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";

export interface SysMetaTable {
  key: string;
  value: string;
  created_at: Generated<Date>;
}

export interface SysAppsTable {
  id: string;
  api_name: string;
  label: string;
  version: Generated<string>;
  icon_config: Generated<AppIconConfig | null>;
  default_dashboard_id: Generated<string | null>;
  is_locked: Generated<boolean>;
  publisher_key_id: Generated<string | null>;
  publisher_name: Generated<string | null>;
  requires_license: Generated<boolean>;
  sdk_version: Generated<SdkVersion>;
  source_format_version: Generated<number>;
  compat_migrations_json: Generated<ManifestMigrationStep[]>;
  installed_state: Generated<"installed" | "uninstalled">;
  source_kind: Generated<"manual" | "smapp_file" | "folder">;
  source_hash: Generated<string | null>;
  depends_json: Generated<string[]>;
  uninstalled_at: Generated<Date | null>;
  created_at: Generated<Date>;
}

export interface SysModelsTable {
  id: string;
  app_id: string;
  api_name: string;
  label: string;
  scope: Generated<ModelScope>;
  status: Generated<string>;
  revision: Generated<number>;
  settings: Generated<ModelSettings>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface SysFieldsTable {
  id: string;
  model_id: string;
  api_name: string;
  label: string;
  type: FieldType;
  required: Generated<boolean>;
  is_unique: Generated<boolean>;
  config: Generated<Record<string, unknown>>;
  position: number;
  status: Generated<string>;
  readable_roles: Generated<string[] | null>;
  writable_roles: Generated<string[] | null>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface SysRelationsTable {
  field_id: string;
  target_model_id: string;
  on_delete: OnDeleteAction;
  kind: Generated<import("@erp/shared").RelationKind>;
  inverse_field_id: string | null;
  junction_table: string | null;
}

export interface SysArchivesTable {
  id: string;
  kind: "field" | "model";
  model_id: string;
  field_id: string | null;
  physical_name: string;
  original_type: string | null;
  reason: string;
  revision: number;
  archived_at: Generated<Date>;
}

export interface SysChangeLogTable {
  id: string;
  app_id: string | null;
  model_id: string | null;
  revision_from: number;
  revision_to: number;
  plan_hash: string;
  highest_class: string;
  steps: unknown;
  applied_by: string | null;
  applied_at: Generated<Date>;
}

export interface SysPermissionsTable {
  role: string;
  model_id: string;
  can_read: boolean;
  can_create: boolean;
  can_update: boolean;
  can_delete: boolean;
}

export interface SysUsersTable {
  id: Generated<string>;
  email: string;
  display_name: string;
  password_hash: string;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
  last_login_at: Date | null;
}

export interface SysUserRolesTable {
  user_id: string;
  role: string;
}

export interface SysSessionsTable {
  token_hash: string;
  user_id: string;
  created_at: Generated<Date>;
  last_used_at: Generated<Date>;
  expires_at: Date;
  ip: string | null;
  user_agent: string | null;
}

export interface SysLoginAttemptsTable {
  key: string;
  failures: number;
  first_failure_at: Date;
  locked_until: Date | null;
}

export interface SysAuthEventsTable {
  id: Generated<string>;
  at: Generated<Date>;
  event: string;
  user_id: string | null;
  email: string | null;
  ip: string | null;
  user_agent: string | null;
  detail: Generated<Record<string, unknown>>;
}

export interface SysCompaniesTable {
  id: Generated<string>;
  name: string;
  code: string;
  is_active: Generated<boolean>;
  parent_id: string | null;
  base_currency_code: Generated<string>;
  fiscal_lock_date: string | Date | null;
  created_at: Generated<Date>;
}

export interface SysUserCompaniesTable {
  user_id: string;
  company_id: string;
  is_default: Generated<boolean>;
}

export interface SysScriptsTable {
  id: string;
  app_id: string;
  model_id: string | null;
  name: string;
  label: string;
  trigger: ScriptTrigger;
  watch_fields: string[] | null;
  source_ts: string;
  compiled_js: string;
  sealed: Generated<boolean>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysScriptVersionsTable {
  id: string;
  script_id: string;
  revision: number;
  source_ts: string;
  compiled_js: string;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysScriptLogsTable {
  id: Generated<string>;
  script_id: string | null;
  script_name: string;
  revision: number;
  trigger: ScriptTrigger;
  status: ScriptRunStatus;
  duration_ms: number;
  user_id: string | null;
  company_id: string | null;
  correlation_id: string | null;
  error_code: string | null;
  error_message: string | null;
  logs: Generated<ScriptLogItem[]>;
  created_at: Generated<Date>;
}

export interface SysRulesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  kind: RuleKind;
  target_field: string | null;
  watch_field: string | null;
  expression: string;
  condition_expr: string | null;
  message: string | null;
  ui_effect: UiRuleEffect | null;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysActionsTable {
  id: string;
  app_id: string;
  model_id: string;
  script_id: string;
  name: string;
  label: string;
  placement: ActionPlacement;
  form_location: Generated<ActionFormLocation>;
  variant: ActionVariant;
  required_permission: ActionPermission;
  allowed_roles: Generated<string[]>;
  visibility_expr: string | null;
  confirm_title: string | null;
  confirm_message: string | null;
  position: Generated<number>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysWizardsTable {
  id: string;
  app_id: string;
  script_id: string;
  name: string;
  title: string;
  description: string | null;
  submit_label: string | null;
  fields: Generated<WizardField[]>;
  allowed_roles: Generated<string[]>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysSequencesTable {
  id: string;
  app_id: string;
  name: string;
  label: string;
  prefix: Generated<string>;
  suffix: Generated<string>;
  padding: Generated<number>;
  step: Generated<number>;
  start_value: Generated<number>;
  reset_period: Generated<SequenceResetPeriod>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysSequenceCountersTable {
  sequence_id: string;
  company_key: string;
  period_key: string;
  current_value: string;
  updated_at: Generated<Date>;
}

export interface SysRecordHistoryTable {
  id: Generated<string>;
  app_id: string;
  model_id: string;
  record_id: string;
  company_id: string | null;
  action: string;
  actor_id: string | null;
  changes: Generated<Record<string, { old: unknown; new: unknown }>>;
  created_at: Generated<Date>;
}

export interface SysRecordArchivesTable {
  model_id: string;
  record_id: string;
  company_key: string;
  archived_at: Generated<Date>;
  archived_by: string | null;
}

export interface SysWorkflowsTable {
  id: string;
  app_id: string;
  model_id: string;
  field_id: string;
  label: string | null;
  is_primary: Generated<boolean>;
  show_in_form: Generated<boolean>;
  position: Generated<number>;
  initial_state: string;
  locked_states: Generated<string[]>;
  transitions: Generated<WorkflowTransition[]>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  sdk_version: SdkVersion | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysScheduledJobsTable {
  id: string;
  app_id: string;
  script_id: string;
  name: string;
  label: string;
  cron_expr: string;
  company_id: string | null;
  payload: Generated<Record<string, unknown>>;
  max_attempts: Generated<number>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  last_run_at: Date | null;
  next_run_at: Date;
  revision: Generated<number>;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysJobsTable {
  id: Generated<string>;
  kind: JobKind;
  app_id: string;
  script_id: string | null;
  scheduled_job_id: string | null;
  company_id: string | null;
  actor_id: string | null;
  payload: Generated<Record<string, unknown>>;
  dedupe_key: string | null;
  status: Generated<JobStatus>;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  run_at: Generated<Date>;
  locked_at: Date | null;
  locked_by: string | null;
  completed_at: Date | null;
  last_error: string | null;
  result: unknown | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysNotificationsTable {
  id: Generated<string>;
  user_id: string;
  company_id: string | null;
  title: string;
  body: string;
  variant: Generated<NotificationVariant>;
  link_path: string | null;
  read_at: Date | null;
  created_at: Generated<Date>;
}

export interface SysAttachmentsTable {
  id: Generated<string>;
  app_id: string;
  model_id: string;
  record_id: string | null;
  field_api_name: string | null;
  company_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  storage_driver: string;
  storage_key: string;
  uploaded_by: string | null;
  created_at: Generated<Date>;
}

export interface SysPrintTemplatesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  paper_size: string;
  orientation: string;
  direction: string;
  html_body: string;
  css: string;
  header_html: Generated<string>;
  footer_html: Generated<string>;
  show_page_numbers: Generated<boolean>;
  design_json: Record<string, unknown> | null;
  package_managed: Generated<boolean>;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysEmailTemplatesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  to_expr: Generated<string>;
  cc_expr: Generated<string>;
  reply_to_expr: Generated<string>;
  subject_template: Generated<string>;
  body_html: Generated<string>;
  print_template_id: string | null;
  package_managed: Generated<boolean>;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysIndexesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  physical_name: string;
  field_ids: string[];
  is_unique: boolean;
  package_managed: Generated<boolean>;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysDashboardsTable {
  id: string;
  app_id: string | null;
  name: string;
  label: string;
  description: string | null;
  widgets: DashboardWidget[];
  allowed_roles: string[];
  package_managed: Generated<boolean>;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysApiKeysTable {
  id: Generated<string>;
  user_id: string;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: ApiKeyScope[];
  expires_at: Date | null;
  revoked_at: Date | null;
  last_used_at: Date | null;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysWebhooksTable {
  id: string;
  app_id: string | null;
  model_id: string | null;
  name: string;
  label: string;
  url: string;
  events: WebhookEvent[];
  signing_secret: string;
  enabled: boolean;
  revision: number;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysPackageInstallsTable {
  id: Generated<string>;
  app_id: string;
  app_api_name: string;
  package_version: string;
  previous_version: string | null;
  mode: PackageInstallMode;
  checksum_sha256: string;
  summary_json: Generated<Record<string, unknown>>;
  installed_by: string | null;
  installed_at: Generated<Date>;
}

export interface SysAppLicensesTable {
  id: string;
  app_id: string;
  app_api_name: string;
  key_id: string;
  licensee: string;
  expires_at: Date | null;
  max_companies: number | null;
  token_json: Record<string, unknown>;
  installed_by: string | null;
  updated_at: Generated<Date>;
}

export interface SysSavedViewsTable {
  id: Generated<string>;
  company_id: string | null;
  model_id: string;
  owner_user_id: string;
  scope: SavedViewScope;
  target_role: string | null;
  name: string;
  is_default: Generated<boolean>;
  config: SavedViewConfig;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysAppSecretsTable {
  id: Generated<string>;
  app_id: string;
  name: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysAppHttpAllowlistTable {
  id: Generated<string>;
  app_id: string;
  hostname: string;
  description: string | null;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysRoleCapabilitiesTable {
  role: string;
  can_use_dev_mode: Generated<boolean>;
  updated_at: Generated<Date>;
}

export interface SysChatterMessagesTable {
  id: Generated<string>;
  app_id: string;
  model_id: string;
  record_id: string;
  company_id: string | null;
  author_id: string | null;
  body: string;
  mentions: Generated<unknown>;
  message_kind: Generated<string>;
  email_meta: Generated<unknown>;
  created_at: Generated<Date>;
}

export interface SysActivityTypesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  icon: Generated<string>;
  color: Generated<string>;
  default_due_days: Generated<number>;
  script_id: string | null;
  is_default: Generated<boolean>;
  enabled: Generated<boolean>;
  position: Generated<number>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysRecordActivitiesTable {
  id: Generated<string>;
  app_id: string;
  model_id: string;
  record_id: string;
  company_id: string | null;
  activity_type_id: string;
  activity_type_name: string;
  activity_type_label: string;
  summary: string;
  note: string | null;
  due_date: string;
  assigned_to: string | null;
  status: Generated<"open" | "done" | "cancelled">;
  done_feedback: string | null;
  done_at: Date | null;
  done_by: string | null;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysAppMenusTable {
  id: string;
  app_id: string;
  parent_id: string | null;
  kind: AppMenuKind;
  label: string;
  label_ar: string | null;
  icon: string | null;
  model_id: string | null;
  dashboard_id: string | null;
  target_url: string | null;
  sequence: Generated<number>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysSettingDefinitionsTable {
  id: string;
  app_id: string;
  model_id: string | null;
  key: string;
  label: string;
  label_ar: string | null;
  description: string | null;
  field_type: SettingFieldType;
  options_json: Generated<SettingOption[]>;
  default_value_json: unknown | null;
  group_name: string | null;
  sequence: Generated<number>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysSettingValuesTable {
  id: Generated<string>;
  definition_id: string;
  company_id: string | null;
  value_json: unknown | null;
  updated_by: string | null;
  updated_at: Generated<Date>;
}

export interface SysCompatNoticesTable {
  id: Generated<string>;
  app_id: string;
  script_id: string | null;
  code: string;
  message: string;
  severity: Generated<CompatNoticeSeverity>;
  hit_count: Generated<number>;
  last_seen_at: Generated<Date>;
}

export interface SysRecordRulesTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  description: string | null;
  role: string | null;
  domain_json: FilterNode;
  perm_read: Generated<boolean>;
  perm_update: Generated<boolean>;
  perm_delete: Generated<boolean>;
  active: Generated<boolean>;
  package_managed: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysCustomViewsTable {
  id: string;
  app_id: string;
  api_name: string;
  label: string;
  description: string | null;
  icon: string | null;
  source_html: Generated<string>;
  source_css: Generated<string>;
  source_ts: Generated<string>;
  compiled_js: Generated<string>;
  allowed_roles: Generated<string[]>;
  full_screen: Generated<boolean>;
  mount_mode: Generated<CustomViewMountMode>;
  target_model_api_name: string | null;
  target_view_type: CustomViewOverrideTarget | null;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysCurrenciesTable {
  code: string;
  name: string;
  symbol: string;
  symbol_position: Generated<CurrencySymbolPosition>;
  decimal_places: Generated<number>;
  is_active: Generated<boolean>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysExchangeRatesTable {
  id: string;
  company_id: string;
  currency_code: string;
  effective_date: string | Date;
  rate: string;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysRecordReversalsTable {
  id: string;
  app_id: string;
  model_id: string;
  company_id: string | null;
  original_record_id: string;
  reversal_record_id: string;
  reason: Generated<string>;
  reversal_date: string | Date;
  reversed_by: string | null;
  created_at: Generated<Date>;
}

export interface SysDocConversionsTable {
  id: string;
  app_id: string;
  source_model_id: string;
  target_model_id: string;
  name: string;
  label: string;
  state_field: string | null;
  allowed_states: Generated<string[]>;
  header_mappings: Generated<DocFieldMapping[]>;
  line_mapping: DocLineMapping | null;
  allow_partial: Generated<boolean>;
  allow_multiple: Generated<boolean>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysDocLinksTable {
  id: string;
  conversion_id: string | null;
  conversion_name: string;
  conversion_label: string;
  company_id: string | null;
  source_model_id: string;
  source_record_id: string;
  target_model_id: string;
  target_record_id: string;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysDocLineLinksTable {
  id: string;
  doc_link_id: string;
  conversion_id: string | null;
  company_id: string | null;
  source_line_id: string;
  target_line_id: string;
  converted_qty: string;
  created_at: Generated<Date>;
}

export interface SysAutomationsTable {
  id: string;
  app_id: string;
  model_id: string;
  name: string;
  label: string;
  trigger: AutomationTrigger;
  watch_fields: Generated<string[]>;
  target_state: string | null;
  condition_filter: FilterNode | null;
  actions: Generated<AutomationActionStep[]>;
  package_managed: Generated<boolean>;
  enabled: Generated<boolean>;
  revision: Generated<number>;
  created_by: string | null;
  updated_by: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SysAutomationRunsTable {
  id: string;
  automation_id: string;
  company_id: string | null;
  record_id: string;
  trigger: AutomationTrigger;
  status: AutomationRunStatus;
  steps_executed: Generated<number>;
  duration_ms: Generated<number>;
  error: string | null;
  actor_id: string | null;
  created_at: Generated<Date>;
}

export interface SysPortalLinksTable {
  id: string;
  token_hash: string;
  token_prefix: string;
  app_id: string;
  model_id: string;
  record_id: string;
  company_id: string | null;
  print_template_name: string;
  lang: Generated<PortalLang>;
  expires_at: Date;
  revoked_at: Date | null;
  allow_action: Generated<boolean>;
  approve_transition: string | null;
  reject_transition: string | null;
  decision: PortalDecision | null;
  signer_name: string | null;
  decision_comment: string | null;
  decided_at: Date | null;
  decision_ip: string | null;
  view_count: Generated<number>;
  last_viewed_at: Date | null;
  created_by: string | null;
  created_at: Generated<Date>;
}

export interface SysModelExtensionsTable {
  id: string;
  extending_app_id: string;
  target_model_id: string;
  owned_field_ids: Generated<unknown>;
  form_layout_patches: Generated<unknown>;
  stat_buttons: Generated<unknown>;
  owned_script_ids: Generated<unknown>;
  owned_action_ids: Generated<unknown>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface Database {
  _sys_meta: SysMetaTable;
  _sys_apps: SysAppsTable;
  _sys_models: SysModelsTable;
  _sys_fields: SysFieldsTable;
  _sys_relations: SysRelationsTable;
  _sys_archives: SysArchivesTable;
  _sys_change_log: SysChangeLogTable;
  _sys_permissions: SysPermissionsTable;
  _sys_users: SysUsersTable;
  _sys_user_roles: SysUserRolesTable;
  _sys_sessions: SysSessionsTable;
  _sys_login_attempts: SysLoginAttemptsTable;
  _sys_auth_events: SysAuthEventsTable;
  _sys_companies: SysCompaniesTable;
  _sys_user_companies: SysUserCompaniesTable;
  _sys_scripts: SysScriptsTable;
  _sys_script_versions: SysScriptVersionsTable;
  _sys_script_logs: SysScriptLogsTable;
  _sys_rules: SysRulesTable;
  _sys_actions: SysActionsTable;
  _sys_wizards: SysWizardsTable;
  _sys_sequences: SysSequencesTable;
  _sys_sequence_counters: SysSequenceCountersTable;
  _sys_record_history: SysRecordHistoryTable;
  _sys_record_archives: SysRecordArchivesTable;
  _sys_workflows: SysWorkflowsTable;
  _sys_scheduled_jobs: SysScheduledJobsTable;
  _sys_jobs: SysJobsTable;
  _sys_notifications: SysNotificationsTable;
  _sys_attachments: SysAttachmentsTable;
  _sys_print_templates: SysPrintTemplatesTable;
  _sys_email_templates: SysEmailTemplatesTable;
  _sys_indexes: SysIndexesTable;
  _sys_dashboards: SysDashboardsTable;
  _sys_api_keys: SysApiKeysTable;
  _sys_webhooks: SysWebhooksTable;
  _sys_package_installs: SysPackageInstallsTable;
  _sys_app_licenses: SysAppLicensesTable;
  _sys_saved_views: SysSavedViewsTable;
  _sys_app_secrets: SysAppSecretsTable;
  _sys_app_http_allowlist: SysAppHttpAllowlistTable;
  _sys_role_capabilities: SysRoleCapabilitiesTable;
  _sys_chatter_messages: SysChatterMessagesTable;
  _sys_activity_types: SysActivityTypesTable;
  _sys_record_activities: SysRecordActivitiesTable;
  _sys_app_menus: SysAppMenusTable;
  _sys_setting_definitions: SysSettingDefinitionsTable;
  _sys_setting_values: SysSettingValuesTable;
  _sys_compat_notices: SysCompatNoticesTable;
  _sys_record_rules: SysRecordRulesTable;
  _sys_custom_views: SysCustomViewsTable;
  _sys_currencies: SysCurrenciesTable;
  _sys_exchange_rates: SysExchangeRatesTable;
  _sys_record_reversals: SysRecordReversalsTable;
  _sys_doc_conversions: SysDocConversionsTable;
  _sys_doc_links: SysDocLinksTable;
  _sys_doc_line_links: SysDocLineLinksTable;
  _sys_automations: SysAutomationsTable;
  _sys_automation_runs: SysAutomationRunsTable;
  _sys_portal_links: SysPortalLinksTable;
  _sys_model_extensions: SysModelExtensionsTable;
}

export type DbClient = Kysely<Database>;

export function createDb(connectionString: string): DbClient {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
  });

  // Prevent unhandled pool error events from crashing the process on transient DB outages.
  pool.on("error", () => {
    // Individual queries surface connection errors to their callers.
  });

  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}

/**
 * Creates an optional dedicated least-privilege `sm_app_user` pool when
 * `DATABASE_APP_URL` is configured. Returns `undefined` when unset so callers
 * fall back to `SET LOCAL ROLE "sm_app_user"` on the primary pool.
 */
export function createDataDb(appConnectionString: string | undefined): DbClient | undefined {
  if (!appConnectionString) {
    return undefined;
  }
  return createDb(appConnectionString);
}
