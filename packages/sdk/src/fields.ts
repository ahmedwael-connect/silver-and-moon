import type { FieldType, SmappFieldRelation, SmappSequence } from "@erp/shared";

export interface SelectOptionDef {
  readonly value: string;
  readonly label: string;
  readonly color?: string;
}

export interface InlineSequenceSpec {
  readonly format?: string;
  readonly name?: string;
  readonly label?: string;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly padding?: number;
  readonly step?: number;
  readonly startValue?: number;
  readonly resetPeriod?: SmappSequence["resetPeriod"];
  readonly enabled?: boolean;
}

export type InlineSequenceOption = string | InlineSequenceSpec;

export interface BaseFieldOptions {
  readonly label?: string;
  readonly required?: boolean;
  readonly unique?: boolean;
  readonly defaultValue?: unknown;
  readonly default?: unknown;
  readonly helpText?: string;
  readonly formula?: string;
  readonly readonly?: boolean;
  readonly searchable?: boolean;
  readonly filterable?: boolean;
  readonly sortable?: boolean;
  readonly readableRoles?: readonly string[] | null;
  readonly writableRoles?: readonly string[] | null;
  readonly config?: Readonly<Record<string, unknown>>;
}

export interface StringFieldOptions extends BaseFieldOptions {
  readonly sequence?: InlineSequenceOption;
  readonly multiline?: boolean;
  readonly maxLength?: number;
  readonly placeholder?: string;
}

export interface NumberFieldOptions extends BaseFieldOptions {
  readonly min?: number;
  readonly max?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly currency?: string;
  readonly unit?: string;
}

export interface SelectFieldOptions<T extends string = string> extends BaseFieldOptions {
  readonly options: readonly (T | SelectOptionDef)[];
  readonly widget?: string;
}

export interface RelationFieldOptions extends BaseFieldOptions {
  readonly targetAppApiName?: string;
  readonly targetModelApiName?: string;
  readonly onDelete?: SmappFieldRelation["onDelete"];
  readonly kind?: SmappFieldRelation["kind"];
  readonly inverseFieldApiName?: string;
  readonly columns?: readonly string[];
  readonly sumColumns?: readonly string[];
  readonly domain?: SmappFieldRelation["domain"];
  readonly allowLinkExisting?: boolean;
  readonly allowCreateNew?: boolean;
  readonly allowReassign?: boolean;
  readonly relation?: SmappFieldRelation;
}

export interface RelatedFieldOptions extends BaseFieldOptions {
  readonly path?: string;
  readonly type?: FieldType;
  readonly store?: boolean;
}

export interface FieldDefinition<TValue = unknown> {
  readonly _tsType?: TValue;
  readonly type: FieldType;
  readonly label?: string;
  readonly required?: boolean;
  readonly unique?: boolean;
  readonly config: Record<string, unknown>;
  readonly readableRoles?: readonly string[] | null;
  readonly writableRoles?: readonly string[] | null;
  readonly relation?: SmappFieldRelation;
  readonly inlineSequence?: InlineSequenceOption;
}

function buildConfig(
  base: Record<string, unknown>,
  options?: BaseFieldOptions,
): Record<string, unknown> {
  const cfg: Record<string, unknown> = { ...(options?.config ?? {}), ...base };
  const def = options?.defaultValue !== undefined ? options.defaultValue : options?.default;
  if (def !== undefined) cfg.defaultValue = def;
  if (options?.helpText !== undefined) cfg.helpText = options.helpText;
  if (options?.formula !== undefined) cfg.formula = options.formula;
  if (options?.readonly !== undefined) cfg.readonly = options.readonly;
  if (options?.searchable !== undefined) cfg.searchable = options.searchable;
  if (options?.filterable !== undefined) cfg.filterable = options.filterable;
  if (options?.sortable !== undefined) cfg.sortable = options.sortable;
  return cfg;
}

function makeField<TValue>(
  type: FieldType,
  config: Record<string, unknown>,
  options?: BaseFieldOptions,
  extra?: {
    relation?: SmappFieldRelation;
    inlineSequence?: InlineSequenceOption;
  },
): FieldDefinition<TValue> {
  return {
    type,
    ...(options?.label !== undefined ? { label: options.label } : {}),
    ...(options?.required !== undefined ? { required: options.required } : {}),
    ...(options?.unique !== undefined ? { unique: options.unique } : {}),
    config,
    ...(options?.readableRoles !== undefined ? { readableRoles: options.readableRoles } : {}),
    ...(options?.writableRoles !== undefined ? { writableRoles: options.writableRoles } : {}),
    ...(extra?.relation !== undefined ? { relation: extra.relation } : {}),
    ...(extra?.inlineSequence !== undefined ? { inlineSequence: extra.inlineSequence } : {}),
  };
}

function normalizeStringOptions(
  labelOrOptions?: string | StringFieldOptions,
  maybeOptions?: StringFieldOptions,
): StringFieldOptions {
  if (typeof labelOrOptions === "string") {
    return { ...maybeOptions, label: labelOrOptions };
  }
  return labelOrOptions ?? {};
}

function parseRelationTarget(target: string, options?: RelationFieldOptions): SmappFieldRelation {
  if (options?.relation) {
    return options.relation;
  }
  const dotIdx = target.indexOf(".");
  const parsedApp = dotIdx > 0 ? target.slice(0, dotIdx) : undefined;
  const parsedModel = dotIdx > 0 ? target.slice(dotIdx + 1) : target;
  const targetAppApiName = options?.targetAppApiName ?? parsedApp ?? "";
  const targetModelApiName = options?.targetModelApiName ?? parsedModel;
  return {
    targetAppApiName,
    targetModelApiName,
    onDelete: options?.onDelete ?? "restrict",
    ...(options?.kind !== undefined ? { kind: options.kind } : {}),
    ...(options?.inverseFieldApiName !== undefined
      ? { inverseFieldApiName: options.inverseFieldApiName }
      : {}),
    ...(options?.columns !== undefined ? { columns: [...options.columns] } : {}),
    ...(options?.sumColumns !== undefined ? { sumColumns: [...options.sumColumns] } : {}),
    ...(options?.domain !== undefined ? { domain: options.domain } : {}),
    ...(options?.allowLinkExisting !== undefined
      ? { allowLinkExisting: options.allowLinkExisting }
      : {}),
    ...(options?.allowCreateNew !== undefined ? { allowCreateNew: options.allowCreateNew } : {}),
    ...(options?.allowReassign !== undefined ? { allowReassign: options.allowReassign } : {}),
  };
}

function stringBuilder(
  labelOrOptions?: string | StringFieldOptions,
  maybeOptions?: StringFieldOptions,
): FieldDefinition<string> {
  const opts = normalizeStringOptions(labelOrOptions, maybeOptions);
  const extra: Record<string, unknown> = {};
  if (opts.multiline !== undefined) extra.multiline = opts.multiline;
  if (opts.maxLength !== undefined) extra.maxLength = opts.maxLength;
  if (opts.placeholder !== undefined) extra.placeholder = opts.placeholder;
  return makeField<string>("text", buildConfig(extra, opts), opts, {
    ...(opts.sequence !== undefined ? { inlineSequence: opts.sequence } : {}),
  });
}

function textBuilder(
  labelOrOptions?: string | StringFieldOptions,
  maybeOptions?: StringFieldOptions,
): FieldDefinition<string> {
  const opts = normalizeStringOptions(labelOrOptions, maybeOptions);
  const extra: Record<string, unknown> = {};
  if (opts.multiline !== undefined) extra.multiline = opts.multiline;
  if (opts.maxLength !== undefined) extra.maxLength = opts.maxLength;
  if (opts.placeholder !== undefined) extra.placeholder = opts.placeholder;
  return makeField<string>("text", buildConfig(extra, opts), opts, {
    ...(opts.sequence !== undefined ? { inlineSequence: opts.sequence } : {}),
  });
}

function numberCfg(opts: NumberFieldOptions): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  if (opts.min !== undefined) extra.min = opts.min;
  if (opts.max !== undefined) extra.max = opts.max;
  if (opts.precision !== undefined) extra.precision = opts.precision;
  if (opts.scale !== undefined) extra.scale = opts.scale;
  if (opts.currency !== undefined) extra.currency = opts.currency;
  if (opts.unit !== undefined) extra.unit = opts.unit;
  return extra;
}

function normalizeOptions<TOpts extends BaseFieldOptions>(
  labelOrOptions?: string | TOpts,
  maybeOptions?: TOpts,
): TOpts {
  if (typeof labelOrOptions === "string") {
    return { ...(maybeOptions ?? ({} as TOpts)), label: labelOrOptions };
  }
  return labelOrOptions ?? ({} as TOpts);
}

export const field = {
  string: stringBuilder,
  text: textBuilder,

  integer(
    labelOrOptions?: string | NumberFieldOptions,
    maybeOptions?: NumberFieldOptions,
  ): FieldDefinition<number> {
    const opts = normalizeOptions<NumberFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<number>("number", buildConfig(numberCfg(opts), opts), opts);
  },

  decimal(
    labelOrOptions?: string | NumberFieldOptions,
    maybeOptions?: NumberFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<NumberFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("decimal", buildConfig(numberCfg(opts), opts), opts);
  },

  currency(
    labelOrOptions?: string | NumberFieldOptions,
    maybeOptions?: NumberFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<NumberFieldOptions>(labelOrOptions, maybeOptions);
    const extra = numberCfg(opts);
    return makeField<string>("decimal", buildConfig(extra, opts), opts);
  },

  boolean(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<boolean> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<boolean>("boolean", buildConfig({}, opts), opts);
  },

  date(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("date", buildConfig({}, opts), opts);
  },

  datetime(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("datetime", buildConfig({}, opts), opts);
  },

  select<T extends string = string>(
    labelOrOptions: string | SelectFieldOptions<T>,
    maybeOptions?: SelectFieldOptions<T>,
  ): FieldDefinition<T> {
    const opts = normalizeOptions<SelectFieldOptions<T>>(labelOrOptions, maybeOptions);
    const normalizedOptions = opts.options.map((o) =>
      typeof o === "string" ? { value: o, label: o } : { ...o },
    );
    const extra: Record<string, unknown> = { options: normalizedOptions };
    if (opts.widget !== undefined) extra.widget = opts.widget;
    return makeField<T>("select", buildConfig(extra, opts), opts);
  },

  email(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("text", buildConfig({ format: "email" }, opts), opts);
  },

  url(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("text", buildConfig({ format: "url" }, opts), opts);
  },

  phone(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("text", buildConfig({ format: "phone" }, opts), opts);
  },

  json(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<Record<string, unknown>> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<Record<string, unknown>>("text", buildConfig({ format: "json" }, opts), opts);
  },

  file(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("file", buildConfig({}, opts), opts);
  },

  image(
    labelOrOptions?: string | BaseFieldOptions,
    maybeOptions?: BaseFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<BaseFieldOptions>(labelOrOptions, maybeOptions);
    return makeField<string>("image", buildConfig({}, opts), opts);
  },

  manyToOne(
    target: string,
    labelOrOptions?: string | RelationFieldOptions,
    maybeOptions?: RelationFieldOptions,
  ): FieldDefinition<string> {
    const opts = normalizeOptions<RelationFieldOptions>(labelOrOptions, maybeOptions);
    const relation = parseRelationTarget(target, { ...opts, kind: opts.kind ?? "many_to_one" });
    return makeField<string>("many_to_one", buildConfig({}, opts), opts, { relation });
  },

  oneToMany(
    target: string,
    labelOrOptions?: string | RelationFieldOptions,
    maybeOptions?: RelationFieldOptions,
  ): FieldDefinition<string[]> {
    const opts = normalizeOptions<RelationFieldOptions>(labelOrOptions, maybeOptions);
    const relation = parseRelationTarget(target, { ...opts, kind: opts.kind ?? "one_to_many" });
    return makeField<string[]>("one_to_many", buildConfig({}, opts), opts, { relation });
  },

  manyToMany(
    target: string,
    labelOrOptions?: string | RelationFieldOptions,
    maybeOptions?: RelationFieldOptions,
  ): FieldDefinition<string[]> {
    const opts = normalizeOptions<RelationFieldOptions>(labelOrOptions, maybeOptions);
    const relation = parseRelationTarget(target, { ...opts, kind: opts.kind ?? "many_to_many" });
    return makeField<string[]>("many_to_many", buildConfig({}, opts), opts, { relation });
  },

  related(
    labelOrOptions?: string | RelatedFieldOptions,
    maybeOptions?: RelatedFieldOptions,
  ): FieldDefinition<unknown> {
    const opts = normalizeOptions<RelatedFieldOptions>(labelOrOptions, maybeOptions);
    const extra: Record<string, unknown> = {};
    if (opts.path !== undefined) extra.relatedPath = opts.path;
    if (opts.store !== undefined) extra.store = opts.store;
    return makeField<unknown>(opts.type ?? "text", buildConfig(extra, opts), opts);
  },

  /**
   * Low-level escape hatch used by the decompiler or advanced definitions to
   * emit an exact raw `SmappField` shape without losing any config keys.
   */
  raw(
    type: FieldType,
    spec: {
      readonly label?: string;
      readonly required?: boolean;
      readonly unique?: boolean;
      readonly config?: Record<string, unknown>;
      readonly readableRoles?: readonly string[] | null;
      readonly writableRoles?: readonly string[] | null;
      readonly relation?: SmappFieldRelation;
    },
  ): FieldDefinition<unknown> {
    return {
      type,
      ...(spec.label !== undefined ? { label: spec.label } : {}),
      ...(spec.required !== undefined ? { required: spec.required } : {}),
      ...(spec.unique !== undefined ? { unique: spec.unique } : {}),
      config: spec.config ? { ...spec.config } : {},
      ...(spec.readableRoles !== undefined ? { readableRoles: spec.readableRoles } : {}),
      ...(spec.writableRoles !== undefined ? { writableRoles: spec.writableRoles } : {}),
      ...(spec.relation !== undefined ? { relation: spec.relation } : {}),
    };
  },
} as const;

export type FieldRecord = Record<string, FieldDefinition<unknown>>;

export type InferModelFields<TFields extends FieldRecord> = {
  [K in keyof TFields]: TFields[K] extends FieldDefinition<infer V> ? V : unknown;
};
