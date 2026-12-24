import {
  isFormulaField,
  type FieldDto,
  type ModelWithFieldsDto,
  type ScriptTrigger,
} from "@erp/shared";

export type RecipeCategory = "relations" | "ui" | "math" | "workflow" | "documents";

export const RECIPE_CATEGORIES: readonly RecipeCategory[] = [
  "relations",
  "ui",
  "math",
  "workflow",
  "documents",
] as const;

export interface LunarScriptRecipe {
  id: string;
  category: RecipeCategory;
  titleKey: string;
  descriptionKey: string;
  recommendedTriggers: readonly ScriptTrigger[];
  /** Raw template using placeholders: {{app}}, {{model}}, {{m2oField}}, {{o2mField}}, {{numField}}, {{textField}}, {{selectField}}, {{lineNumField}} */
  template: string;
}

export const LUNARSCRIPT_RECIPES: readonly LunarScriptRecipe[] = [
  {
    id: "resolve-m2o",
    category: "relations",
    titleKey: "builder.scripts.recipes.items.resolveM2o.title",
    descriptionKey: "builder.scripts.recipes.items.resolveM2o.description",
    recommendedTriggers: ["before_create", "before_update", "field_change", "on_load"],
    template: [
      'const related = rel("{{m2oField}}");',
      "if (related) {",
      '  log.info("Resolved relation", related);',
      '  return { {{textField}}: String(related.name ?? related.label ?? "") };',
      "}",
      "return {};",
    ].join("\n"),
  },
  {
    id: "sum-o2m-lines",
    category: "relations",
    titleKey: "builder.scripts.recipes.items.sumO2mLines.title",
    descriptionKey: "builder.scripts.recipes.items.sumO2mLines.description",
    recommendedTriggers: ["before_create", "before_update", "after_create", "after_update"],
    template: [
      'const rows = lines("{{o2mField}}");',
      "const subtotal = calc.sum(rows.map((row) => row.{{lineNumField}} ?? 0));",
      "const tax = calc.pct(subtotal, 14);",
      "const total = calc.add(subtotal, tax);",
      'log.info("Computed line totals", { count: rows.length, subtotal, tax, total });',
      "return { {{numField}}: total };",
    ].join("\n"),
  },
  {
    id: "dynamic-ui-chain",
    category: "ui",
    titleKey: "builder.scripts.recipes.items.dynamicUiChain.title",
    descriptionKey: "builder.scripts.recipes.items.dynamicUiChain.description",
    recommendedTriggers: ["on_load", "field_change"],
    template: [
      'const status = String(ctx.record.{{selectField}} ?? "");',
      'if (status === "approved") {',
      "  ui",
      '    .hide("{{textField}}")',
      '    .readonly("{{numField}}")',
      '    .toast("Record is approved and locked", "info");',
      "} else {",
      '  ui.require("{{textField}}").show("{{numField}}");',
      "}",
      "return {};",
    ].join("\n"),
  },
  {
    id: "chatter-note",
    category: "workflow",
    titleKey: "builder.scripts.recipes.items.chatterNote.title",
    descriptionKey: "builder.scripts.recipes.items.chatterNote.description",
    recommendedTriggers: ["after_create", "after_update", "action"],
    template: [
      'chatter.note("Updated record {{textField}}: " + String(ctx.record.{{textField}} ?? ""));',
      "chatter.activity({",
      '  summary: "Follow up on record",',
      '  note: "Scheduled automatically by LunarScript v4.",',
      "});",
      "return {};",
    ].join("\n"),
  },
  {
    id: "workflow-transition",
    category: "workflow",
    titleKey: "builder.scripts.recipes.items.workflowTransition.title",
    descriptionKey: "builder.scripts.recipes.items.workflowTransition.description",
    recommendedTriggers: ["action", "after_update"],
    template: [
      'const transition = workflow.go("approve");',
      'notify.user(String(ctx.user?.id ?? ""), {',
      '  title: "Workflow transitioned",',
      '  body: "Record moved to next stage.",',
      "});",
      'ui.toast("Transition complete", "success");',
      "return { transition };",
    ].join("\n"),
  },
  {
    id: "render-pdf-attachment",
    category: "documents",
    titleKey: "builder.scripts.recipes.items.renderPdfAttachment.title",
    descriptionKey: "builder.scripts.recipes.items.renderPdfAttachment.description",
    recommendedTriggers: ["action", "after_create", "after_update"],
    template: [
      'const pdfFile = pdf.render("default");',
      'ui.toast("PDF generated", "success");',
      'log.info("PDF attachment created", pdfFile.attachmentId);',
      "return { attachmentId: pdfFile.attachmentId };",
    ].join("\n"),
  },
  {
    id: "export-excel-attachment",
    category: "documents",
    titleKey: "builder.scripts.recipes.items.exportExcelAttachment.title",
    descriptionKey: "builder.scripts.recipes.items.exportExcelAttachment.description",
    recommendedTriggers: ["action", "scheduled"],
    template: [
      'const sheet = excel.export("{{app}}.{{model}}");',
      'log.info("Excel export created", { attachmentId: sheet.attachmentId, rows: sheet.rowCount });',
      "return sheet;",
    ].join("\n"),
  },
  {
    id: "orm-upsert",
    category: "relations",
    titleKey: "builder.scripts.recipes.items.ormUpsert.title",
    descriptionKey: "builder.scripts.recipes.items.ormUpsert.description",
    recommendedTriggers: ["action", "after_create", "after_update", "scheduled"],
    template: [
      "const saved = env.{{app}}.{{model}}.upsert(",
      "  { {{textField}}: ctx.record.{{textField}} },",
      "  { {{textField}}: ctx.record.{{textField}}, {{numField}}: ctx.record.{{numField}} ?? 0 },",
      ");",
      'log.info("Upserted record", saved);',
      "return { id: saved?.id ?? null };",
    ].join("\n"),
  },
  {
    id: "http-webhook-secret",
    category: "workflow",
    titleKey: "builder.scripts.recipes.items.httpWebhookSecret.title",
    descriptionKey: "builder.scripts.recipes.items.httpWebhookSecret.description",
    recommendedTriggers: ["action", "scheduled", "after_create", "after_update"],
    template: [
      'const apiKey = secrets.get("WEBHOOK_API_KEY");',
      `const response = http.fet${"ch"}("https://api.example.com/webhooks/lunar", {`,
      '  method: "POST",',
      "  headers: {",
      '    "Content-Type": "application/json",',
      '    "X-API-Key": apiKey,',
      "  },",
      '  body: JSON.stringify({ model: "{{app}}.{{model}}", record: ctx.record }),',
      "});",
      'log.info("Webhook status", response.status);',
      "return { status: response.status };",
    ].join("\n"),
  },
  {
    id: "decimal-discount-check",
    category: "math",
    titleKey: "builder.scripts.recipes.items.decimalDiscountCheck.title",
    descriptionKey: "builder.scripts.recipes.items.decimalDiscountCheck.description",
    recommendedTriggers: ["before_create", "before_update", "field_change"],
    template: [
      "const baseAmount = ctx.record.{{numField}} ?? 0;",
      "const discount = calc.pct(baseAmount, 10);",
      "const rounded = calc.round(calc.sub(baseAmount, discount), 2);",
      "if (Number(rounded) < 0) {",
      '  abort("INVALID_AMOUNT", "Discounted amount cannot be negative.");',
      "}",
      "return { {{numField}}: rounded };",
    ].join("\n"),
  },
] as const;

export interface RenderRecipeContext {
  appApiName?: string | undefined;
  modelApiName?: string | undefined;
  modelDetail?: ModelWithFieldsDto | undefined;
}

function firstFieldApiName(
  fields: readonly FieldDto[],
  types: readonly string[],
  fallback: string,
): string {
  const match = fields.find((f) => types.includes(f.type));
  return match?.apiName ?? fallback;
}

function isModelWithFields(
  value: ModelWithFieldsDto | RenderRecipeContext | undefined,
): value is ModelWithFieldsDto {
  return value !== undefined && "fields" in value && Array.isArray(value.fields);
}

export function renderRecipeSource(
  recipe: LunarScriptRecipe,
  contextOrModel?: ModelWithFieldsDto | RenderRecipeContext,
): string {
  const modelDetail = isModelWithFields(contextOrModel)
    ? contextOrModel
    : contextOrModel?.modelDetail;
  const appApiName =
    !isModelWithFields(contextOrModel) && contextOrModel?.appApiName
      ? contextOrModel.appApiName
      : "app";
  const modelApiName =
    !isModelWithFields(contextOrModel) && contextOrModel?.modelApiName
      ? contextOrModel.modelApiName
      : (modelDetail?.apiName ?? "model");

  const fields = modelDetail?.fields ?? [];
  const m2oField = firstFieldApiName(fields, ["many_to_one"], "partner_id");
  const o2mField = firstFieldApiName(fields, ["one_to_many"], "lines");
  const numField = firstFieldApiName(fields, ["decimal", "number"], "total");
  const textField = firstFieldApiName(fields, ["text"], "name");
  const selectField = firstFieldApiName(fields, ["select"], "status");

  return recipe.template
    .replaceAll("{{app}}", appApiName)
    .replaceAll("{{model}}", modelApiName)
    .replaceAll("{{m2oField}}", m2oField)
    .replaceAll("{{o2mField}}", o2mField)
    .replaceAll("{{numField}}", numField)
    .replaceAll("{{textField}}", textField)
    .replaceAll("{{selectField}}", selectField)
    .replaceAll("{{lineNumField}}", "amount");
}

function sampleValueForField(field: FieldDto): unknown {
  switch (field.type) {
    case "text":
      return `sample_${field.apiName}`;
    case "number":
      return 10;
    case "decimal":
      return "100.00";
    case "boolean":
      return false;
    case "date":
      return "2026-01-15";
    case "datetime":
      return "2026-01-15T09:00:00Z";
    case "select": {
      const opts = field.config?.options;
      if (Array.isArray(opts) && opts.length > 0) {
        const first = opts[0] as unknown;
        if (typeof first === "string") return first;
        if (typeof first === "object" && first !== null && "value" in first) {
          return (first as { value: unknown }).value;
        }
      }
      return "draft";
    }
    case "many_to_one":
      return "00000000-0000-0000-0000-000000000001";
    default:
      return null;
  }
}

const SKIPPED_SAMPLE_TYPES = new Set(["one_to_many", "many_to_many", "image", "file"]);

export function buildSampleRecordFromModel(
  modelDetail: ModelWithFieldsDto,
): Record<string, unknown> {
  const sample: Record<string, unknown> = {};
  for (const field of modelDetail.fields) {
    if (isFormulaField(field)) continue;
    if (SKIPPED_SAMPLE_TYPES.has(field.type)) continue;
    sample[field.apiName] = sampleValueForField(field);
  }
  return sample;
}

export type RecordDiffKind = "added" | "changed" | "removed";

export interface RecordDiffEntry {
  field: string;
  kind: RecordDiffKind;
  before: unknown;
  after: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stableStringify(value: unknown): string {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function computeRecordDiff(
  inputRecord: Record<string, unknown>,
  outputResult: unknown,
): RecordDiffEntry[] {
  if (!isPlainObject(outputResult)) {
    return [];
  }

  const keys = Array.from(
    new Set([...Object.keys(inputRecord), ...Object.keys(outputResult)]),
  ).sort();
  const entries: RecordDiffEntry[] = [];

  for (const field of keys) {
    const hasBefore = Object.prototype.hasOwnProperty.call(inputRecord, field);
    const hasAfter = Object.prototype.hasOwnProperty.call(outputResult, field);
    const before = hasBefore ? inputRecord[field] : undefined;
    const after = hasAfter ? outputResult[field] : undefined;

    if (!hasBefore && hasAfter) {
      entries.push({ field, kind: "added", before: undefined, after });
    } else if (hasBefore && !hasAfter) {
      entries.push({ field, kind: "removed", before, after: undefined });
    } else if (stableStringify(before) !== stableStringify(after)) {
      entries.push({ field, kind: "changed", before, after });
    }
  }

  return entries;
}
