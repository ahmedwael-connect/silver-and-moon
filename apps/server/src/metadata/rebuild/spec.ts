import {
  type DesiredModelSpec,
  DesiredModelSpecSchema,
  type ModelScope,
  type ModelWithFieldsDto,
  type ParsedDesiredFieldSpec,
} from "@erp/shared";
import { createHash } from "node:crypto";
import { MetadataError } from "../errors.js";
import {
  assertValidModelFormulas,
  assertValidModelRelatedFields,
  type ValidatedFieldSpec,
  validateFieldDefinition,
} from "../field-types.js";
import { validateApiName } from "../names.js";

/**
 * Deterministic 16-hex ID for a new field so plan and apply compute the exact same ID and hash.
 */
export function deriveNewFieldId(modelId: string, baseRevision: number, clientKey: string): string {
  return createHash("sha256")
    .update(`${modelId}|${baseRevision}|${clientKey}`)
    .digest("hex")
    .slice(0, 16);
}

export interface ValidatedDesiredField {
  id: string;
  isNew: boolean;
  position: number;
  input: ParsedDesiredFieldSpec;
  validated: ValidatedFieldSpec;
}

export type ValidatedDesiredSpec =
  | { kind: "archive" }
  | {
      kind: "update";
      apiName: string;
      label: string;
      scope?: ModelScope;
      fields: ValidatedDesiredField[];
    };

export function validateDesiredModelSpec(
  currentModel: ModelWithFieldsDto,
  rawSpec: DesiredModelSpec,
): ValidatedDesiredSpec {
  const parsed = DesiredModelSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join(".") || "spec"}: ${i.message}`)
      .join("; ");
    throw new MetadataError("INVALID_INPUT", details);
  }

  if ("archive" in parsed.data && parsed.data.archive === true) {
    return { kind: "archive" };
  }

  const updateSpec = parsed.data as Exclude<typeof parsed.data, { archive: true }>;
  validateApiName(updateSpec.apiName, "model");

  const existingById = new Map(currentModel.fields.map((f) => [f.id, f]));
  const seenIds = new Set<string>();
  const seenClientKeys = new Set<string>();
  const seenApiNames = new Set<string>();

  const fields: ValidatedDesiredField[] = updateSpec.fields.map((field, position) => {
    validateApiName(field.apiName, "field");

    if (seenApiNames.has(field.apiName)) {
      throw new MetadataError(
        "FIELD_NAME_TAKEN",
        `Duplicate field api_name "${field.apiName}" in desired spec`,
      );
    }
    seenApiNames.add(field.apiName);

    const validated = validateFieldDefinition({
      apiName: field.apiName,
      label: field.label,
      type: field.type,
      required: field.required,
      unique: field.unique,
      config: field.config,
    });

    if (field.id !== undefined) {
      if (!existingById.has(field.id)) {
        throw new MetadataError(
          "INVALID_INPUT",
          `Unknown field id "${field.id}" on model "${currentModel.apiName}"`,
        );
      }
      if (seenIds.has(field.id)) {
        throw new MetadataError(
          "INVALID_INPUT",
          `Duplicate field id "${field.id}" in desired spec`,
        );
      }
      seenIds.add(field.id);

      return {
        id: field.id,
        isNew: false,
        position,
        input: field,
        validated,
      };
    }

    const clientKey = field.clientKey;
    if (!clientKey) {
      throw new MetadataError("INVALID_INPUT", `New field "${field.apiName}" requires clientKey`);
    }
    if (seenClientKeys.has(clientKey)) {
      throw new MetadataError(
        "INVALID_INPUT",
        `Duplicate clientKey "${clientKey}" in desired spec`,
      );
    }
    seenClientKeys.add(clientKey);

    return {
      id: deriveNewFieldId(currentModel.id, currentModel.revision, clientKey),
      isNew: true,
      position,
      input: field,
      validated,
    };
  });

  assertValidModelFormulas(
    fields.map((f) => ({
      apiName: f.input.apiName,
      type: f.validated.type,
      config: f.validated.config,
    })),
  );
  assertValidModelRelatedFields(
    fields.map((f) => ({
      apiName: f.input.apiName,
      type: f.validated.type,
      config: f.validated.config,
    })),
  );

  return {
    kind: "update",
    apiName: updateSpec.apiName,
    label: updateSpec.label,
    ...(updateSpec.scope !== undefined ? { scope: updateSpec.scope } : {}),
    fields,
  };
}
