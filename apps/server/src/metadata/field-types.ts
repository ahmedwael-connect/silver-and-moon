import {
  type FieldType,
  type OnDeleteAction,
  OnDeleteSchema,
  type ParsedCreateFieldInput,
  SelectOptionSchema,
} from "@erp/shared";
import { z } from "zod";
import { MetadataError } from "./errors.js";

export interface ValidatedFieldSpec {
  type: FieldType;
  config: Record<string, unknown>;
  sqlType: string;
  relation?: {
    targetModelId: string;
    onDelete: OnDeleteAction;
  };
}

export interface FieldTypeEntry {
  validateAndPlan: (field: ParsedCreateFieldInput) => ValidatedFieldSpec;
}

function defineFieldType<TConfig extends Record<string, unknown>>(options: {
  type: FieldType;
  configSchema: z.ZodType<TConfig>;
  sqlType: (config: TConfig) => string;
  validateFlags?: (field: ParsedCreateFieldInput, config: TConfig) => void;
  extractRelation?: (config: TConfig) => { targetModelId: string; onDelete: OnDeleteAction };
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

const emptyConfigSchema = z.object({}).strict().default({});

const decimalConfigSchema = z
  .object({
    precision: z.number().int().min(1).max(38),
    scale: z.number().int().min(0).max(38),
  })
  .strict()
  .refine((c) => c.scale <= c.precision, {
    message: "scale must be less than or equal to precision",
  });

const selectConfigSchema = z
  .object({
    options: z
      .array(SelectOptionSchema)
      .min(1, "select options must be a non-empty array")
      .refine(
        (opts) => new Set(opts.map((o) => o.value)).size === opts.length,
        "select option values must be unique",
      ),
  })
  .strict();

const manyToOneConfigSchema = z
  .object({
    targetModelId: z.string().min(1, "targetModelId is required"),
    onDelete: OnDeleteSchema.default("restrict"),
  })
  .strict();

export const FIELD_TYPE_REGISTRY: Record<FieldType, FieldTypeEntry> = {
  text: defineFieldType({
    type: "text",
    configSchema: emptyConfigSchema,
    sqlType: () => "text",
  }),

  number: defineFieldType({
    type: "number",
    configSchema: emptyConfigSchema,
    sqlType: () => "bigint",
  }),

  decimal: defineFieldType({
    type: "decimal",
    configSchema: decimalConfigSchema,
    sqlType: (config) => `numeric(${config.precision}, ${config.scale})`,
  }),

  boolean: defineFieldType({
    type: "boolean",
    configSchema: emptyConfigSchema,
    sqlType: () => "boolean",
  }),

  date: defineFieldType({
    type: "date",
    configSchema: emptyConfigSchema,
    sqlType: () => "date",
  }),

  datetime: defineFieldType({
    type: "datetime",
    configSchema: emptyConfigSchema,
    sqlType: () => "timestamptz",
  }),

  select: defineFieldType({
    type: "select",
    configSchema: selectConfigSchema,
    sqlType: () => "text",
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
      targetModelId: config.targetModelId,
      onDelete: config.onDelete,
    }),
  }),
};

export function validateFieldDefinition(field: ParsedCreateFieldInput): ValidatedFieldSpec {
  return FIELD_TYPE_REGISTRY[field.type].validateAndPlan(field);
}
