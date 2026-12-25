import { z } from "zod";
import { evaluateFilterNodeOnRecord, type FilterNode, FilterNodeSchema } from "./filter-ast.js";

const VIEW_CONFIG_API_NAME_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

const ViewConfigApiNameSchema = z
  .string()
  .regex(
    VIEW_CONFIG_API_NAME_PATTERN,
    "Must start with a lowercase letter, contain only [a-z0-9_], and be 1-40 characters",
  );

export const DECORATION_TONES = ["danger", "warning", "success", "info", "muted"] as const;
export const DecorationToneSchema = z.enum(DECORATION_TONES);
export type DecorationTone = z.infer<typeof DecorationToneSchema>;

export const MODEL_DEFAULT_VIEWS = ["table", "kanban", "calendar", "pivot"] as const;
export const ModelDefaultViewSchema = z.enum(MODEL_DEFAULT_VIEWS);
export type ModelDefaultView = z.infer<typeof ModelDefaultViewSchema>;

export const MAX_ROW_DECORATIONS = 10;
export const MAX_KANBAN_CARD_FIELDS = 4;
export const MAX_ROW_DECORATION_LABEL_LENGTH = 80;

export const RowDecorationRuleSchema = z
  .object({
    label: z.string().trim().min(1).max(MAX_ROW_DECORATION_LABEL_LENGTH).optional(),
    condition: FilterNodeSchema,
    tone: DecorationToneSchema,
    bold: z.boolean().optional(),
    strikethrough: z.boolean().optional(),
  })
  .strict();
export type RowDecorationRule = z.infer<typeof RowDecorationRuleSchema>;

export const KanbanViewConfigSchema = z
  .object({
    groupByField: ViewConfigApiNameSchema.optional(),
    cardTitleField: ViewConfigApiNameSchema.optional(),
    cardSubtitleField: ViewConfigApiNameSchema.optional(),
    cardFields: z.array(ViewConfigApiNameSchema).max(MAX_KANBAN_CARD_FIELDS).optional(),
    subtotalField: ViewConfigApiNameSchema.optional(),
  })
  .strict();
export type KanbanViewConfig = z.infer<typeof KanbanViewConfigSchema>;

export const CalendarViewConfigSchema = z
  .object({
    dateField: ViewConfigApiNameSchema.optional(),
    endDateField: ViewConfigApiNameSchema.optional(),
    titleField: ViewConfigApiNameSchema.optional(),
    colorField: ViewConfigApiNameSchema.optional(),
  })
  .strict();
export type CalendarViewConfig = z.infer<typeof CalendarViewConfigSchema>;

const DefaultSortFieldSchema = z.union([
  z.enum(["createdAt", "updatedAt"]),
  ViewConfigApiNameSchema,
]);

export const ModelViewConfigSchema = z
  .object({
    defaultView: ModelDefaultViewSchema.optional(),
    defaultSortField: DefaultSortFieldSchema.optional(),
    defaultSortDir: z.enum(["asc", "desc"]).optional(),
    defaultGroupBy: ViewConfigApiNameSchema.optional(),
    rowDecorations: z.array(RowDecorationRuleSchema).max(MAX_ROW_DECORATIONS).optional(),
    kanban: KanbanViewConfigSchema.optional(),
    calendar: CalendarViewConfigSchema.optional(),
  })
  .strict();
export type ModelViewConfig = z.infer<typeof ModelViewConfigSchema>;

/**
 * Evaluates row decoration rules in priority order against a record.
 * The first matching rule wins; returns null if none match or no rules are provided.
 */
export function resolveRowDecoration(
  rules: readonly RowDecorationRule[] | undefined | null,
  record: Record<string, unknown>,
): RowDecorationRule | null {
  if (!rules || rules.length === 0) {
    return null;
  }
  for (const rule of rules) {
    if (evaluateFilterNodeOnRecord(rule.condition, record)) {
      return rule;
    }
  }
  return null;
}

/**
 * Extracts all field names referenced anywhere inside a FilterNode AST.
 */
export function extractFilterNodeFields(node: FilterNode | null | undefined): string[] {
  const fields: string[] = [];
  const visit = (current: FilterNode | null | undefined): void => {
    if (!current) return;
    if ("and" in current) {
      for (const child of current.and) visit(child);
      return;
    }
    if ("or" in current) {
      for (const child of current.or) visit(child);
      return;
    }
    if ("not" in current) {
      visit(current.not);
      return;
    }
    fields.push(current.field);
  };
  visit(node);
  return fields;
}
