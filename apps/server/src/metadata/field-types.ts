import {
  AutoFillFieldConfigSchema,
  FieldDisplayStyleSchema,
  FieldFormulaSchema,
  type FieldType,
  FieldUiConditionsSchema,
  type FieldWidget,
  FieldWidgetSchema,
  ImageFieldShapeSchema,
  ManyToManyFieldConfigSchema,
  ManyToOneFieldConfigSchema,
  type OnDeleteAction,
  OneToManyFieldConfigSchema,
  type ParsedCreateFieldInput,
  RelatedFieldConfigSchema,
  type RelationKind,
  SelectOptionSchema,
  TextFieldConfigSchema,
  WIDGETS_BY_FIELD_TYPE,
  parseFieldAutoFillConfig,
  parseFieldRelatedConfig,
  validateBooleanValue,
  validateCalendarDate,
  validateDecimalString,
  validateIsoDatetime,
  validateModelFormulas,
  validateSafeInteger,
  validateSelectOption,
  validateTextValue,
} from "@erp/shared";
import type { Kysely } from "kysely";
import { z } from "zod";
import type { Database } from "../db/client.js";
import { MetadataError } from "./errors.js";

export interface ValidatedFieldSpec {
  type: FieldType;
  config: Record<string, unknown>;
  sqlType: string;
  relation?: {
    kind: RelationKind;
    targetModelId: string;
    onDelete: OnDeleteAction;
    inverseFieldId?: string;
  };
}

export interface FieldTypeEntry {
  validateAndPlan: (field: ParsedCreateFieldInput) => ValidatedFieldSpec;
}

function assertValidDefaultValue(
  fieldApiName: string,
  fieldType: FieldType,
  result: { ok: true; value: unknown } | { ok: false; code: string; message: string },
): void {
  if (!result.ok) {
    throw new MetadataError(
      "INVALID_FIELD_CONFIG",
      `Invalid defaultValue for field "${fieldApiName}" (${fieldType}): ${result.message}`,
    );
  }
}

function defineFieldType<TConfig extends Record<string, unknown>>(options: {
  type: FieldType;
  configSchema: z.ZodType<TConfig>;
  sqlType: (config: TConfig) => string;
  validateFlags?: (field: ParsedCreateFieldInput, config: TConfig) => void;
  extractRelation?: (config: TConfig) => ValidatedFieldSpec["relation"];
}): FieldTypeEntry {
  return {
    validateAndPlan(field: ParsedCreateFieldInput): ValidatedFieldSpec {
      const parsed = options.configSchema.safeParse(field.config ?? {});
      if (!parsed.success) {
        const details = parsed.error.issues.map((i) => i.message).join("; ");
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Invalid config for field "${field.apiName}" (${options.type}): ${details}`,
        );
      }

      const rawWidget = parsed.data.widget;
      if (typeof rawWidget === "string") {
        const allowed = WIDGETS_BY_FIELD_TYPE[options.type];
        if (!allowed.includes(rawWidget as FieldWidget)) {
          throw new MetadataError(
            "INVALID_FIELD_CONFIG",
            `Widget "${rawWidget}" is not valid for field type "${options.type}"`,
          );
        }
      }

      if (
        parsed.data.related !== undefined &&
        parsed.data.related !== null &&
        parsed.data.autoFill !== undefined &&
        parsed.data.autoFill !== null
      ) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" cannot have both "related" and "autoFill" configured`,
        );
      }

      if (options.validateFlags) {
        options.validateFlags(field, parsed.data);
      }

      const sqlType = options.sqlType(parsed.data);
      const relation = options.extractRelation ? options.extractRelation(parsed.data) : undefined;

      return {
        type: options.type,
        config: parsed.data,
        sqlType,
        ...(relation ? { relation } : {}),
      };
    },
  };
}

const textConfigSchema = TextFieldConfigSchema.extend({
  formula: FieldFormulaSchema.nullable().optional(),
  uiConditions: FieldUiConditionsSchema.nullable().optional(),
  related: RelatedFieldConfigSchema.nullable().optional(),
  autoFill: AutoFillFieldConfigSchema.nullable().optional(),
})
  .strict()
  .default({});

const defaultOnlyConfigSchema = z
  .object({
    defaultValue: z.unknown().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
    related: RelatedFieldConfigSchema.nullable().optional(),
    autoFill: AutoFillFieldConfigSchema.nullable().optional(),
  })
  .strict()
  .default({});

const formulaCapableDefaultConfigSchema = z
  .object({
    defaultValue: z.unknown().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    formula: FieldFormulaSchema.nullable().optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
    related: RelatedFieldConfigSchema.nullable().optional(),
    autoFill: AutoFillFieldConfigSchema.nullable().optional(),
  })
  .strict()
  .default({});

const decimalConfigSchema = z
  .object({
    precision: z.number().int().min(1).max(38),
    scale: z.number().int().min(0).max(38),
    defaultValue: z.unknown().optional(),
    widget: FieldWidgetSchema.optional(),
    currencyCode: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, "currencyCode must be a 3-letter uppercase ISO 4217 code")
      .optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    formula: FieldFormulaSchema.nullable().optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
    related: RelatedFieldConfigSchema.nullable().optional(),
    autoFill: AutoFillFieldConfigSchema.nullable().optional(),
  })
  .strict()
  .refine((c) => c.scale <= c.precision, {
    message: "scale must be less than or equal to precision",
  });

const imageConfigSchema = z
  .object({
    shape: ImageFieldShapeSchema.optional(),
    maxSizeBytes: z
      .number()
      .int()
      .min(1)
      .max(25 * 1024 * 1024)
      .optional(),
    allowedMimeTypes: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
  })
  .strict()
  .default({});

const fileConfigSchema = z
  .object({
    maxSizeBytes: z
      .number()
      .int()
      .min(1)
      .max(50 * 1024 * 1024)
      .optional(),
    allowedMimeTypes: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
  })
  .strict()
  .default({});

const selectConfigSchema = z
  .object({
    options: z
      .array(SelectOptionSchema)
      .min(1, "select options must be a non-empty array")
      .refine(
        (opts) => new Set(opts.map((o) => o.value)).size === opts.length,
        "select option values must be unique",
      ),
    defaultValue: z.unknown().optional(),
    widget: FieldWidgetSchema.optional(),
    displayStyle: FieldDisplayStyleSchema.optional(),
    uiConditions: FieldUiConditionsSchema.nullable().optional(),
    related: RelatedFieldConfigSchema.nullable().optional(),
    autoFill: AutoFillFieldConfigSchema.nullable().optional(),
  })
  .strict();

const manyToOneConfigSchema = ManyToOneFieldConfigSchema.extend({
  uiConditions: FieldUiConditionsSchema.nullable().optional(),
}).strict();

const oneToManyConfigSchema = OneToManyFieldConfigSchema.extend({
  uiConditions: FieldUiConditionsSchema.nullable().optional(),
}).strict();

const manyToManyConfigSchema = ManyToManyFieldConfigSchema.extend({
  uiConditions: FieldUiConditionsSchema.nullable().optional(),
}).strict();

export const FIELD_TYPE_REGISTRY: Record<FieldType, FieldTypeEntry> = {
  text: defineFieldType({
    type: "text",
    configSchema: textConfigSchema,
    sqlType: () => "text",
    validateFlags: (field, config) => {
      if (
        config.sequenceId !== undefined &&
        config.defaultValue !== undefined &&
        config.defaultValue !== null
      ) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" cannot have both defaultValue and sequenceId`,
        );
      }
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(field.apiName, "text", validateTextValue(config.defaultValue));
      }
    },
  }),

  number: defineFieldType({
    type: "number",
    configSchema: formulaCapableDefaultConfigSchema,
    sqlType: () => "bigint",
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(field.apiName, "number", validateSafeInteger(config.defaultValue));
      }
    },
  }),

  decimal: defineFieldType({
    type: "decimal",
    configSchema: decimalConfigSchema,
    sqlType: (config) => `numeric(${config.precision}, ${config.scale})`,
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(
          field.apiName,
          "decimal",
          validateDecimalString(config.defaultValue, {
            precision: config.precision,
            scale: config.scale,
          }),
        );
      }
    },
  }),

  boolean: defineFieldType({
    type: "boolean",
    configSchema: formulaCapableDefaultConfigSchema,
    sqlType: () => "boolean",
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(
          field.apiName,
          "boolean",
          validateBooleanValue(config.defaultValue),
        );
      }
    },
  }),

  date: defineFieldType({
    type: "date",
    configSchema: defaultOnlyConfigSchema,
    sqlType: () => "date",
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(field.apiName, "date", validateCalendarDate(config.defaultValue));
      }
    },
  }),

  datetime: defineFieldType({
    type: "datetime",
    configSchema: defaultOnlyConfigSchema,
    sqlType: () => "timestamptz",
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        assertValidDefaultValue(
          field.apiName,
          "datetime",
          validateIsoDatetime(config.defaultValue),
        );
      }
    },
  }),

  select: defineFieldType({
    type: "select",
    configSchema: selectConfigSchema,
    sqlType: () => "text",
    validateFlags: (field, config) => {
      if (config.defaultValue !== undefined && config.defaultValue !== null) {
        const allowed = new Set(config.options.map((o) => o.value));
        assertValidDefaultValue(
          field.apiName,
          "select",
          validateSelectOption(config.defaultValue, allowed),
        );
      }
    },
  }),

  image: defineFieldType({
    type: "image",
    configSchema: imageConfigSchema,
    sqlType: () => "uuid",
    validateFlags: (field) => {
      if (field.unique) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" (image) cannot be unique`,
        );
      }
    },
  }),

  file: defineFieldType({
    type: "file",
    configSchema: fileConfigSchema,
    sqlType: () => "uuid",
    validateFlags: (field) => {
      if (field.unique) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" (file) cannot be unique`,
        );
      }
    },
  }),

  many_to_one: defineFieldType({
    type: "many_to_one",
    configSchema: manyToOneConfigSchema,
    sqlType: () => "uuid",
    validateFlags: (field, config) => {
      if (config.onDelete === "set_null" && field.required) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" cannot have onDelete "set_null" when required is true`,
        );
      }
    },
    extractRelation: (config) => ({
      kind: "many_to_one",
      targetModelId: config.targetModelId,
      onDelete: config.onDelete,
    }),
  }),

  one_to_many: defineFieldType({
    type: "one_to_many",
    configSchema: oneToManyConfigSchema,
    sqlType: () => "",
    validateFlags: (field) => {
      if (field.required || field.unique) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" (one_to_many) cannot be required or unique`,
        );
      }
    },
    extractRelation: (config) => ({
      kind: "one_to_many",
      targetModelId: config.targetModelId,
      onDelete: "restrict",
      inverseFieldId: config.inverseFieldId,
    }),
  }),

  many_to_many: defineFieldType({
    type: "many_to_many",
    configSchema: manyToManyConfigSchema,
    sqlType: () => "",
    validateFlags: (field) => {
      if (field.required || field.unique) {
        throw new MetadataError(
          "INVALID_FIELD_CONFIG",
          `Field "${field.apiName}" (many_to_many) cannot be required or unique`,
        );
      }
    },
    extractRelation: (config) => ({
      kind: "many_to_many",
      targetModelId: config.targetModelId,
      onDelete: "cascade",
    }),
  }),
};

export function validateFieldDefinition(field: ParsedCreateFieldInput): ValidatedFieldSpec {
  return FIELD_TYPE_REGISTRY[field.type].validateAndPlan(field);
}

/**
 * Validates all formula definitions across a model's field list (syntax, unknown field refs,
 * and dependency cycles). Throws `400 VALIDATION_FAILED` if any formula issue is found.
 */
export function assertValidModelFormulas(
  fields: ReadonlyArray<{
    apiName: string;
    type: FieldType;
    config?: Record<string, unknown>;
  }>,
): void {
  const result = validateModelFormulas(fields);
  if (!result.valid) {
    const firstMsg = result.issues[0]?.message ?? "Invalid formula definition";
    throw new MetadataError(
      "VALIDATION_FAILED",
      firstMsg,
      result.issues.map((issue) => ({
        field: issue.fieldApiName,
        code: issue.code,
        message: issue.message,
      })),
    );
  }
}

/**
 * Validates that every `config.related` and `config.autoFill` references an existing
 * `many_to_one` field on the same model, and that no field sets both.
 */
export function assertValidModelRelatedFields(
  fields: ReadonlyArray<{
    apiName: string;
    type: FieldType;
    config?: Record<string, unknown>;
  }>,
): void {
  const byApiName = new Map(fields.map((f) => [f.apiName, f]));
  for (const field of fields) {
    const related = parseFieldRelatedConfig(field.config);
    const autoFill = parseFieldAutoFillConfig(field.config);
    if (related && autoFill) {
      throw new MetadataError(
        "INVALID_FIELD_CONFIG",
        `Field "${field.apiName}" cannot have both "related" and "autoFill" configured`,
      );
    }
    const spec = related ?? autoFill;
    if (!spec) continue;
    const key = related ? "related" : "autoFill";
    const via = byApiName.get(spec.viaField);
    if (!via) {
      throw new MetadataError(
        "INVALID_FIELD_CONFIG",
        `Field "${field.apiName}" ${key}.viaField "${spec.viaField}" does not exist on this model`,
      );
    }
    if (via.type !== "many_to_one") {
      throw new MetadataError(
        "INVALID_FIELD_CONFIG",
        `Field "${field.apiName}" ${key}.viaField "${spec.viaField}" must be a many_to_one field`,
      );
    }
  }
}

/**
 * Verifies that every `config.sequenceId` referenced by fields exists in `_sys_sequences`
 * for the given `appId`.
 */
export async function verifyFieldSequences(
  db: Kysely<Database>,
  appId: string,
  fields: ReadonlyArray<{ apiName: string; config: Record<string, unknown> }>,
): Promise<void> {
  for (const field of fields) {
    const seqId = field.config.sequenceId;
    if (typeof seqId !== "string" || seqId.length === 0) {
      continue;
    }
    const seq = await db
      .selectFrom("_sys_sequences")
      .select("id")
      .where("id", "=", seqId)
      .where("app_id", "=", appId)
      .executeTakeFirst();
    if (!seq) {
      throw new MetadataError(
        "INVALID_FIELD_CONFIG",
        `Sequence "${seqId}" for field "${field.apiName}" was not found in this app`,
      );
    }
  }
}
