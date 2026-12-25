import type { ScriptTrigger } from "@erp/shared";
import type { DbClient } from "../db/client.js";

export interface TypegenFieldInput {
  apiName: string;
  type: string;
  required: boolean;
  config: Record<string, unknown>;
}

export interface TypegenModelInput {
  id: string;
  apiName: string;
  scope: "shared" | "company";
  fields: TypegenFieldInput[];
}

export interface TypegenLibraryInput {
  name: string;
  sourceTs: string;
}

export interface TypegenAppInput {
  id: string;
  apiName: string;
  models: TypegenModelInput[];
  libraries?: TypegenLibraryInput[];
}

export interface TypegenTargetContext {
  appId?: string;
  modelId?: string;
  trigger?: ScriptTrigger;
}

const VALID_IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function quotePropKey(key: string): string {
  return VALID_IDENT_RE.test(key) ? key : JSON.stringify(key);
}

function toSafeInterfaceName(appApiName: string, modelApiName: string): string {
  const raw = `Model_${appApiName}_${modelApiName}`.replace(/[^A-Za-z0-9_$]/g, "_");
  return VALID_IDENT_RE.test(raw) ? raw : `_${raw}`;
}

function extractSelectOptionValues(config: Record<string, unknown>): string[] {
  const options = config.options;
  if (!Array.isArray(options)) {
    return [];
  }
  const values: string[] = [];
  for (const item of options) {
    if (typeof item === "string" && item.length > 0) {
      values.push(item);
    } else if (
      typeof item === "object" &&
      item !== null &&
      "value" in item &&
      typeof (item as { value?: unknown }).value === "string"
    ) {
      const val = (item as { value: string }).value;
      if (val.length > 0) {
        values.push(val);
      }
    }
  }
  return values;
}

function fieldTypeToTs(field: TypegenFieldInput): string {
  let baseType: string;
  switch (field.type) {
    case "number":
      baseType = "number";
      break;
    case "boolean":
      baseType = "boolean";
      break;
    case "select": {
      const opts = extractSelectOptionValues(field.config);
      baseType = opts.length > 0 ? opts.map((v) => JSON.stringify(v)).join(" | ") : "string";
      break;
    }
    case "text":
    case "decimal":
    case "date":
    case "datetime":
    case "many_to_one":
    default:
      baseType = "string";
      break;
  }
  return field.required ? baseType : `${baseType} | null`;
}

/**
 * Generates ambient TypeScript `.d.ts` declarations for the Silver & Moon
 * scripting sandbox from active catalog metadata using logical API names only.
 */
export function generateScriptTypeDefinitions(
  apps: TypegenAppInput[],
  targetContext?: TypegenTargetContext,
): string {
  const lines: string[] = [
    "// Silver & Moon Scripting SDK — Live Catalog Type Definitions",
    "// Generated using logical API names only.",
    "",
    "type DecimalInput = Decimal | string | number | bigint;",
    "type DecimalRoundingMode = 'HALF_UP' | 'HALF_EVEN' | 'UP' | 'DOWN';",
    "",
    "declare class Decimal {",
    "  static from(value: DecimalInput): Decimal;",
    "  add(other: DecimalInput): Decimal;",
    "  sub(other: DecimalInput): Decimal;",
    "  mul(other: DecimalInput): Decimal;",
    "  div(other: DecimalInput, scale?: number, mode?: DecimalRoundingMode): Decimal;",
    "  round(scale?: number, mode?: DecimalRoundingMode): Decimal;",
    "  eq(other: DecimalInput): boolean;",
    "  lt(other: DecimalInput): boolean;",
    "  lte(other: DecimalInput): boolean;",
    "  gt(other: DecimalInput): boolean;",
    "  gte(other: DecimalInput): boolean;",
    "  isZero(): boolean;",
    "  isNegative(): boolean;",
    "  toString(): string;",
    "}",
    "",
    "declare const log: {",
    "  info(...args: unknown[]): void;",
    "  warn(...args: unknown[]): void;",
    "  error(...args: unknown[]): void;",
    "};",
    "",
    "interface ScriptFieldErrorInput {",
    "  field?: string;",
    "  code?: string;",
    "  message: string;",
    "}",
    "",
    "declare function abort(code: string, message: string, fieldErrors?: ScriptFieldErrorInput[]): never;",
    "",
    "interface UiApi {",
    "  toast(message: string, variant?: 'info' | 'success' | 'warning' | 'error'): UiApi;",
    "  notify(message: string): UiApi;",
    "  navigate(path: string): UiApi;",
    "  redirect(path: string): UiApi;",
    "  refresh(): UiApi;",
    "  highlightField(field: string, message?: string): UiApi;",
    "  confirm(title: string, message: string): UiApi;",
    "  openWizard(wizard: string, initialValues?: Record<string, unknown>): UiApi;",
    "  setOptions(field: string, options: Array<{ value: string; label: string }>): UiApi;",
    "  setDomain(field: string, filter: Record<string, unknown> | null): UiApi;",
    "  setFieldProps(field: string, props: { hidden?: boolean; readOnly?: boolean; required?: boolean; label?: string; value?: unknown }): UiApi;",
    "  setFieldOverride(field: string, override: { options?: Array<{ value: string; label: string }>; domain?: Record<string, unknown> | null; hidden?: boolean; readOnly?: boolean; required?: boolean; label?: string }): UiApi;",
    "  setField(field: string, value: unknown): UiApi;",
    "  hide(field: string): UiApi;",
    "  show(field: string): UiApi;",
    "  readonly(field: string, flag?: boolean): UiApi;",
    "  editable(field: string): UiApi;",
    "  require(field: string, flag?: boolean): UiApi;",
    "  optional(field: string): UiApi;",
    "  label(field: string, text: string): UiApi;",
    "  value(field: string, val: unknown): UiApi;",
    "}",
    "",
    "declare const ui: UiApi;",
    "",
    "declare const date: {",
    "  today(): string;",
    "  addDays(dateStr: string, days: number): string;",
    "  addMonths(dateStr: string, months: number): string;",
    "  diffDays(a: string, b: string): number;",
    "};",
    "",
    "declare const secrets: {",
    "  get(name: string): string | null;",
    "};",
    "",
    "declare const settings: {",
    "  get(key: string, modelSlug?: string): unknown;",
    "};",
    "",
    "interface CurrencyConversionResult {",
    "  amount: string;",
    "  from: string;",
    "  to: string;",
    "  date: string;",
    "  rateFromToBase: string;",
    "  rateToToBase: string;",
    "  convertedAmount: string;",
    "  formatted: string;",
    "}",
    "",
    "declare const currency: {",
    "  base(): string;",
    "  rate(code: string, date?: string): string;",
    "  convert(amount: string | number, from: string, to?: string, date?: string): CurrencyConversionResult;",
    "};",
    "",
    "interface LedgerReverseResult {",
    "  reversalRecord: Record<string, unknown>;",
    "  reversal: {",
    "    id: string;",
    "    appId: string;",
    "    modelId: string;",
    "    companyId: string | null;",
    "    originalRecordId: string;",
    "    reversalRecordId: string;",
    "    reason: string;",
    "    reversalDate: string;",
    "    reversedBy: string | null;",
    "    createdAt: string;",
    "  };",
    "}",
    "",
    "declare const ledger: {",
    "  reverse(args: { app: string; model: string; recordId: string; reversalDate?: string; reason?: string }): LedgerReverseResult;",
    "};",
    "",
    "interface DocConvertLineInput {",
    "  sourceLineId: string;",
    "  qty: string | number;",
    "  overrides?: Record<string, unknown>;",
    "}",
    "",
    "interface DocConvertResult {",
    "  docLinkId: string;",
    "  conversionId: string;",
    "  conversionName: string;",
    "  conversionLabel: string;",
    "  sourceAppApiName: string;",
    "  sourceModelApiName: string;",
    "  sourceRecordId: string;",
    "  targetAppApiName: string;",
    "  targetModelApiName: string;",
    "  targetRecordId: string;",
    "  convertedLineCount: number;",
    "  targetRecord: Record<string, unknown>;",
    "}",
    "",
    "declare const doc: {",
    "  convert(args: { app: string; model: string; recordId: string; rule: string; lines?: DocConvertLineInput[]; overrides?: Record<string, unknown> }): DocConvertResult;",
    "};",
    "",
    "interface PortalCreateLinkResult {",
    "  link: Record<string, unknown>;",
    "  token: string;",
    "  portalPath: string;",
    "}",
    "",
    "declare const portal: {",
    "  createLink(args: { app: string; model: string; recordId: string; printTemplateName: string; expiresInDays?: number; allowAction?: boolean; approveTransition?: string | null; rejectTransition?: string | null; lang?: 'en' | 'ar' }): PortalCreateLinkResult;",
    "};",
    "",
    "interface HttpFetchResponse {",
    "  ok: boolean;",
    "  status: number;",
    "  headers: Record<string, string>;",
    "  text: string;",
    "  json: unknown | null;",
    "}",
    "",
    "declare const http: {",
    "  fetch(",
    "    url: string,",
    "    options?: {",
    "      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';",
    "      headers?: Record<string, string>;",
    "      body?: string | Record<string, unknown>;",
    "      timeoutMs?: number;",
    "    },",
    "  ): HttpFetchResponse;",
    "};",
    "",
    "declare const seq: {",
    "  next(name: string): string;",
    "};",
    "",
    "declare const jobs: {",
    "  enqueue(",
    "    scriptName: string,",
    "    payload?: Record<string, unknown>,",
    "    options?: { delaySeconds?: number; dedupeKey?: string; maxAttempts?: number },",
    "  ): string;",
    "};",
    "",
    "declare const notify: {",
    "  send(input: {",
    "    userId?: string;",
    "    role?: string;",
    "    title: string;",
    "    body: string;",
    '    variant?: "info" | "success" | "warning" | "error";',
    "    linkPath?: string;",
    "  }): number;",
    "  email(input: {",
    "    to: string;",
    "    subject: string;",
    "    text: string;",
    "    html?: string;",
    "    dedupeKey?: string;",
    "  }): string;",
    "  sendTemplate(input: {",
    "    template: string;",
    "    recordId: string;",
    "    app: string;",
    "    model: string;",
    "    to?: string;",
    "    cc?: string;",
    "    replyTo?: string;",
    "    attachPdf?: boolean;",
    "    logToChatter?: boolean;",
    '    lang?: "en" | "ar";',
    '  }): { jobId: string; chatterMessageId: string | null; status: "queued" };',
    "  user(userId: string, title: string, body: string, linkPath?: string): number;",
    "};",
    "",
  ];

  const usedInterfaceNames = new Set<string>();
  const modelInterfaceByAppModel = new Map<string, string>();
  const modelInterfaceById = new Map<string, string>();
  let targetModel: TypegenModelInput | null = null;
  let targetRecordType = "Record<string, unknown>";

  const sortedApps = [...apps].sort((a, b) => a.apiName.localeCompare(b.apiName));
  for (const app of sortedApps) {
    const sortedModels = [...app.models].sort((a, b) => a.apiName.localeCompare(b.apiName));
    for (const model of sortedModels) {
      let ifaceName = toSafeInterfaceName(app.apiName, model.apiName);
      let suffix = 2;
      while (usedInterfaceNames.has(ifaceName)) {
        ifaceName = `${toSafeInterfaceName(app.apiName, model.apiName)}_${suffix}`;
        suffix += 1;
      }
      usedInterfaceNames.add(ifaceName);
      modelInterfaceByAppModel.set(`${app.apiName}.${model.apiName}`, ifaceName);
      modelInterfaceById.set(model.id, ifaceName);

      if (targetContext?.modelId && model.id === targetContext.modelId) {
        targetModel = model;
        targetRecordType = ifaceName;
      }

      lines.push(`interface ${ifaceName} {`);
      lines.push("  id: string;");
      if (model.scope === "company") {
        lines.push("  company_id: string;");
      }
      lines.push("  created_at: string;");
      lines.push("  updated_at: string;");
      lines.push("  created_by: string | null;");
      lines.push("  updated_by: string | null;");
      for (const field of model.fields) {
        lines.push(`  ${quotePropKey(field.apiName)}: ${fieldTypeToTs(field)};`);
      }
      lines.push("}");
      lines.push("");
    }
  }

  lines.push("interface ScriptModelMap {");
  for (const [key, ifaceName] of modelInterfaceByAppModel.entries()) {
    lines.push(`  ${JSON.stringify(key)}: ${ifaceName};`);
  }
  lines.push("}");
  lines.push("");
  lines.push("type ScriptModelKey = keyof ScriptModelMap | (string & {});");
  lines.push(
    "type ScriptModelRecord<K extends string> = K extends keyof ScriptModelMap ? ScriptModelMap[K] : Record<string, unknown>;",
  );
  lines.push("");
  lines.push("interface DbQueryOptions {");
  lines.push("  filter?: Record<string, unknown>;");
  lines.push("  sort?: string;");
  lines.push("  limit?: number;");
  lines.push("  offset?: number;");
  lines.push("  fields?: string[];");
  lines.push("  withTotal?: boolean;");
  lines.push("}");
  lines.push("");
  lines.push("interface DbQueryResult<T = Record<string, unknown>> {");
  lines.push("  data: T[];");
  lines.push("  page: { limit: number; offset: number; hasMore: boolean; total?: number };");
  lines.push("}");
  lines.push("");
  lines.push("declare const db: {");
  lines.push("  get(app: string, model: string, id: string): Record<string, unknown> | null;");
  lines.push(
    "  getMany(app: string, model: string, ids: string[]): Array<Record<string, unknown>>;",
  );
  lines.push(
    "  query(app: string, model: string, options?: DbQueryOptions): DbQueryResult<Record<string, unknown>>;",
  );
  lines.push(
    "  create(app: string, model: string, data: Record<string, unknown>): Record<string, unknown>;",
  );
  lines.push(
    "  update(app: string, model: string, id: string, data: Record<string, unknown>): Record<string, unknown>;",
  );
  lines.push("  delete(app: string, model: string, id: string): void;");
  lines.push("  count(app: string, model: string, filter?: Record<string, unknown>): number;");
  lines.push(
    "  aggregate(app: string, model: string, options: Record<string, unknown>): { rows: Array<Record<string, unknown>>; totalGroups: number };",
  );
  lines.push(
    "  bulkUpdate(app: string, model: string, updates: Array<{ id: string; data: Record<string, unknown> }>): Array<Record<string, unknown>>;",
  );
  lines.push(
    "  getLines(app: string, model: string, foreignKeyField: string, parentId: string, options?: DbQueryOptions): Array<Record<string, unknown>>;",
  );
  lines.push("};");
  lines.push("");

  // Fluent ORM SDK v3 (env.<app>.<model>)
  lines.push("interface OrmOperatorMap<V = unknown> {");
  lines.push("  eq?: V;");
  lines.push("  neq?: V;");
  lines.push("  gt?: V;");
  lines.push("  gte?: V;");
  lines.push("  lt?: V;");
  lines.push("  lte?: V;");
  lines.push("  in?: V[];");
  lines.push("  notIn?: V[];");
  lines.push("  contains?: string;");
  lines.push("  startsWith?: string;");
  lines.push("  isNull?: boolean;");
  lines.push("}");
  lines.push("");
  lines.push("type OrmWhereFilter<TModel> = {");
  lines.push("  [K in keyof TModel]?: TModel[K] | OrmOperatorMap<TModel[K]>;");
  lines.push("} & Record<string, unknown>;");
  lines.push("");
  lines.push("interface OrmScheduleActivityInput {");
  lines.push("  type: string;");
  lines.push("  summary: string;");
  lines.push("  note?: string;");
  lines.push("  dueDays?: number;");
  lines.push("  dueDate?: string;");
  lines.push("  assignedTo?: string;");
  lines.push("}");
  lines.push("");
  lines.push("interface OrmQueryBuilder<TModel = Record<string, unknown>> {");
  lines.push("  where(filter: OrmWhereFilter<TModel>): OrmQueryBuilder<TModel>;");
  lines.push("  orWhere(filter: OrmWhereFilter<TModel>): OrmQueryBuilder<TModel>;");
  lines.push(
    "  include(...fields: Array<(keyof TModel & string) | (string & {})>): OrmQueryBuilder<TModel>;",
  );
  lines.push(
    "  orderBy(field: (keyof TModel & string) | (string & {}), dir?: 'asc' | 'desc'): OrmQueryBuilder<TModel>;",
  );
  lines.push("  limit(n: number): OrmQueryBuilder<TModel>;");
  lines.push("  offset(n: number): OrmQueryBuilder<TModel>;");
  lines.push(
    "  select(...fields: Array<(keyof TModel & string) | (string & {})>): OrmQueryBuilder<TModel>;",
  );
  lines.push("  all(): TModel[];");
  lines.push("  first(): TModel | null;");
  lines.push("  find(id: string): TModel | null;");
  lines.push("  findMany(ids: string[]): TModel[];");
  lines.push("  count(): number;");
  lines.push("  exists(): boolean;");
  lines.push("  sum(field: (keyof TModel & string) | (string & {})): string | number | null;");
  lines.push("  avg(field: (keyof TModel & string) | (string & {})): string | number | null;");
  lines.push("  min(field: (keyof TModel & string) | (string & {})): string | number | null;");
  lines.push("  max(field: (keyof TModel & string) | (string & {})): string | number | null;");
  lines.push("  updateWhere(patch: Partial<TModel>): TModel[];");
  lines.push("}");
  lines.push("");
  lines.push(
    "interface OrmModelHandle<TModel = Record<string, unknown>> extends OrmQueryBuilder<TModel> {",
  );
  lines.push("  create(data: Partial<TModel>): TModel;");
  lines.push("  update(id: string, data: Partial<TModel>): TModel;");
  lines.push("  delete(id: string): void;");
  lines.push("  upsert(match: Partial<TModel>, data: Partial<TModel>): TModel;");
  lines.push("  logNote(id: string, body: string): Record<string, unknown>;");
  lines.push(
    "  scheduleActivity(id: string, input: OrmScheduleActivityInput): Record<string, unknown>;",
  );
  lines.push("  transition(id: string, transitionName: string): TModel;");
  lines.push("}");
  lines.push("");

  const appInterfaceByApiName = new Map<string, string>();
  let currentAppInterface: string | null = null;
  for (const app of sortedApps) {
    const appIfaceName = `EnvApp_${app.apiName.replace(/[^A-Za-z0-9_$]/g, "_")}`;
    appInterfaceByApiName.set(app.apiName, appIfaceName);
    if (targetContext?.appId && app.id === targetContext.appId) {
      currentAppInterface = appIfaceName;
    }
    lines.push(`interface ${appIfaceName} {`);
    const sortedModels = [...app.models].sort((a, b) => a.apiName.localeCompare(b.apiName));
    for (const model of sortedModels) {
      const modelIface =
        modelInterfaceByAppModel.get(`${app.apiName}.${model.apiName}`) ??
        "Record<string, unknown>";
      lines.push(`  ${quotePropKey(model.apiName)}: OrmModelHandle<${modelIface}>;`);
    }
    lines.push("}");
    lines.push("");
  }

  if (currentAppInterface) {
    lines.push(`type EnvCurrentApi = ${currentAppInterface};`);
  } else {
    lines.push("type EnvCurrentApi = Record<string, OrmModelHandle<Record<string, unknown>>>;");
  }
  lines.push("");
  lines.push("interface EnvApi {");
  lines.push("  current: EnvCurrentApi;");
  lines.push("  model<K extends keyof EnvCurrentApi>(modelApiName: K): EnvCurrentApi[K];");
  lines.push("  model(modelApiName: string): OrmModelHandle<Record<string, unknown>>;");
  for (const [appApiName, appIfaceName] of appInterfaceByApiName.entries()) {
    lines.push(`  ${quotePropKey(appApiName)}: ${appIfaceName};`);
  }
  lines.push("}");
  lines.push("");
  lines.push("declare const env: EnvApi;");
  lines.push("");

  const triggerType = targetContext?.trigger
    ? JSON.stringify(targetContext.trigger)
    : "'before_create' | 'after_create' | 'before_update' | 'after_update' | 'before_delete' | 'after_delete' | 'field_change' | 'action' | 'scheduled' | 'library' | 'on_load'";

  const changedFieldLine =
    targetContext?.trigger === "field_change"
      ? "  changedField: string;"
      : "  changedField?: string;";

  lines.push("interface ScriptContext {");
  lines.push(`  trigger: ${triggerType};`);
  lines.push("  dryRun: boolean;");
  lines.push(`  record: ${targetRecordType};`);
  lines.push(`  previous: ${targetRecordType} | null;`);
  lines.push("  user: { id: string; roles: string[] } | null;");
  lines.push("  companyId: string | null;");
  lines.push(
    "  readonly runtime: { readonly sdkVersion: '1.0' | '1.5' | '2.0'; readonly platformVersion: string };",
  );
  lines.push(changedFieldLine);
  lines.push("}");
  lines.push("");
  lines.push("declare const ctx: ScriptContext;");
  lines.push("");

  // LunarScript v4 declarations (rel, lines, relOf, chatter, workflow, pdf, excel, calc)
  lines.push("type ScriptModelRef = string | OrmModelHandle<Record<string, unknown>>;");
  lines.push("");
  lines.push("interface RelLinesOptions {");
  lines.push("  id?: string;");
  lines.push("  limit?: number;");
  lines.push("  filter?: Record<string, unknown>;");
  lines.push("  sort?: string | string[];");
  lines.push("  fields?: string[];");
  lines.push("}");
  lines.push("");
  if (targetModel) {
    for (const field of targetModel.fields) {
      const rawTargetModelId =
        typeof field.config.targetModelId === "string"
          ? field.config.targetModelId
          : typeof field.config.relation === "object" &&
              field.config.relation !== null &&
              "targetModelId" in field.config.relation &&
              typeof (field.config.relation as { targetModelId?: unknown }).targetModelId ===
                "string"
            ? (field.config.relation as { targetModelId: string }).targetModelId
            : null;
      const targetIface = rawTargetModelId ? modelInterfaceById.get(rawTargetModelId) : undefined;
      if (field.type === "many_to_one" && targetIface) {
        lines.push(
          `declare function rel(fieldApiName: ${JSON.stringify(field.apiName)}): ${targetIface} | null;`,
        );
      }
      if (field.type === "one_to_many" && targetIface) {
        lines.push(
          `declare function lines(fieldApiName: ${JSON.stringify(field.apiName)}, opts?: RelLinesOptions): ${targetIface}[];`,
        );
      }
    }
  }
  lines.push("declare function rel(fieldApiName: string): Record<string, unknown> | null;");
  lines.push(
    "declare function lines(fieldApiName: string, opts?: RelLinesOptions): Array<Record<string, unknown>>;",
  );
  lines.push(
    "declare function relOf(modelRef: ScriptModelRef, record: Record<string, unknown> | string, fieldApiName: string): Record<string, unknown> | null;",
  );
  lines.push("");
  lines.push("interface ChatterActivityOptions {");
  lines.push("  type?: string;");
  lines.push("  note?: string;");
  lines.push("  dueDays?: number;");
  lines.push("  dueDate?: string;");
  lines.push("  assignedTo?: string;");
  lines.push("  app?: string;");
  lines.push("  model?: string;");
  lines.push("  id?: string;");
  lines.push("}");
  lines.push("");
  lines.push("declare const chatter: {");
  lines.push(
    "  note(body: string, opts?: { app?: string; model?: string; id?: string }): Record<string, unknown>;",
  );
  lines.push(
    "  log(modelRef: ScriptModelRef, id: string, body: string, opts?: Record<string, unknown>): Record<string, unknown>;",
  );
  lines.push(
    "  activity(summary: string, opts?: ChatterActivityOptions): Record<string, unknown>;",
  );
  lines.push(
    "  schedule(modelRef: ScriptModelRef, id: string, opts: OrmScheduleActivityInput): Record<string, unknown>;",
  );
  lines.push("};");
  lines.push("");
  lines.push("declare const workflow: {");
  lines.push("  go(transitionName: string): Record<string, unknown>;");
  lines.push(
    "  transition(modelRef: ScriptModelRef, id: string, transitionName: string): Record<string, unknown>;",
  );
  lines.push("};");
  lines.push("");
  lines.push("interface PdfRenderResult {");
  lines.push("  attachmentId: string;");
  lines.push("  fileName: string;");
  lines.push("  sizeBytes: number;");
  lines.push("}");
  lines.push("");
  lines.push("declare const pdf: {");
  lines.push(
    "  render(templateKey: string, opts?: { app?: string; model?: string; recordId?: string; fileName?: string; lang?: 'en' | 'ar' }): PdfRenderResult;",
  );
  lines.push("};");
  lines.push("");
  lines.push("interface ExcelExportOptions {");
  lines.push("  filter?: Record<string, unknown>;");
  lines.push("  sort?: string | string[];");
  lines.push("  fields?: string[];");
  lines.push("  limit?: number;");
  lines.push("  fileName?: string;");
  lines.push("  sheetName?: string;");
  lines.push("  attachToApp?: string;");
  lines.push("  attachToModel?: string;");
  lines.push("  attachToRecordId?: string;");
  lines.push("}");
  lines.push("");
  lines.push("interface ExcelExportResult {");
  lines.push("  attachmentId: string;");
  lines.push("  fileName: string;");
  lines.push("  sizeBytes: number;");
  lines.push("  rowCount: number;");
  lines.push("}");
  lines.push("");
  lines.push("declare const excel: {");
  lines.push("  export(modelRef: ScriptModelRef, opts?: ExcelExportOptions): ExcelExportResult;");
  lines.push("};");
  lines.push("");
  lines.push("declare const calc: {");
  lines.push(
    "  sum(rows: ReadonlyArray<Record<string, unknown> | DecimalInput>, field?: string): string;",
  );
  lines.push(
    "  avg(rows: ReadonlyArray<Record<string, unknown> | DecimalInput>, field?: string): string | null;",
  );
  lines.push(
    "  min(rows: ReadonlyArray<Record<string, unknown> | DecimalInput>, field?: string): string | null;",
  );
  lines.push(
    "  max(rows: ReadonlyArray<Record<string, unknown> | DecimalInput>, field?: string): string | null;",
  );
  lines.push("  pct(amount: DecimalInput, rate: DecimalInput, scale?: number): string;");
  lines.push("  round(value: DecimalInput, scale?: number, mode?: DecimalRoundingMode): string;");
  lines.push("  money(value: DecimalInput): string;");
  lines.push("};");
  lines.push("");

  // Emit ambient module declarations for same-app library scripts
  const targetAppsForLibs = targetContext?.appId
    ? sortedApps.filter((a) => a.id === targetContext.appId)
    : sortedApps;
  for (const app of targetAppsForLibs) {
    for (const lib of app.libraries ?? []) {
      lines.push(`declare module ${JSON.stringify(`lib:${lib.name}`)} {`);
      const exportFnRe =
        /export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(([^)]*)\)(?:\s*:\s*([^{;]+))?/g;
      const exportConstRe = /export\s+const\s+([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*:\s*([^=;]+))?/g;
      let matchedAny = false;
      let fnMatch: RegExpExecArray | null;
      while ((fnMatch = exportFnRe.exec(lib.sourceTs)) !== null) {
        const fnName = fnMatch[1];
        const params = (fnMatch[2] ?? "").trim();
        const ret = (fnMatch[3] ?? "unknown").trim();
        lines.push(`  export function ${fnName}(${params}): ${ret};`);
        matchedAny = true;
      }
      let constMatch: RegExpExecArray | null;
      while ((constMatch = exportConstRe.exec(lib.sourceTs)) !== null) {
        const constName = constMatch[1];
        const constType = (constMatch[2] ?? "unknown").trim();
        lines.push(`  export const ${constName}: ${constType};`);
        matchedAny = true;
      }
      if (!matchedAny) {
        lines.push("  export const _exports: Record<string, unknown>;");
      }
      lines.push("}");
      lines.push("");
    }
  }

  return lines.join("\n");
}

export async function loadCatalogTypeDefinitions(
  db: DbClient,
  options?: TypegenTargetContext,
): Promise<{ dts: string; generatedAt: string }> {
  const [apps, models, fields, libraries] = await Promise.all([
    db.selectFrom("_sys_apps").select(["id", "api_name"]).orderBy("api_name", "asc").execute(),
    db
      .selectFrom("_sys_models")
      .select(["id", "app_id", "api_name", "scope"])
      .where("status", "=", "active")
      .orderBy("api_name", "asc")
      .execute(),
    db
      .selectFrom("_sys_fields")
      .select(["model_id", "api_name", "type", "required", "config", "position"])
      .where("status", "=", "active")
      .orderBy("position", "asc")
      .orderBy("api_name", "asc")
      .execute(),
    db
      .selectFrom("_sys_scripts")
      .select(["app_id", "name", "source_ts"])
      .where("trigger", "=", "library")
      .where("enabled", "=", true)
      .orderBy("name", "asc")
      .execute(),
  ]);

  const librariesByApp = new Map<string, TypegenLibraryInput[]>();
  for (const lib of libraries) {
    const list = librariesByApp.get(lib.app_id) ?? [];
    list.push({ name: lib.name, sourceTs: lib.source_ts });
    librariesByApp.set(lib.app_id, list);
  }

  const fieldsByModel = new Map<string, TypegenFieldInput[]>();
  for (const f of fields) {
    const list = fieldsByModel.get(f.model_id) ?? [];
    list.push({
      apiName: f.api_name,
      type: f.type,
      required: f.required,
      config:
        typeof f.config === "object" && f.config !== null
          ? (f.config as Record<string, unknown>)
          : {},
    });
    fieldsByModel.set(f.model_id, list);
  }

  const modelsByApp = new Map<string, TypegenModelInput[]>();
  for (const m of models) {
    const list = modelsByApp.get(m.app_id) ?? [];
    list.push({
      id: m.id,
      apiName: m.api_name,
      scope: m.scope,
      fields: fieldsByModel.get(m.id) ?? [],
    });
    modelsByApp.set(m.app_id, list);
  }

  const catalogApps: TypegenAppInput[] = apps.map((a) => ({
    id: a.id,
    apiName: a.api_name,
    models: modelsByApp.get(a.id) ?? [],
    libraries: librariesByApp.get(a.id) ?? [],
  }));

  return {
    dts: generateScriptTypeDefinitions(catalogApps, options),
    generatedAt: new Date().toISOString(),
  };
}
