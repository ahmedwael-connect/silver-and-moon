import { z } from "zod";

const escapeHtml = (str: string): string =>
  str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export const PRINT_DESIGN_BLOCK_TYPES = [
  "company_header",
  "document_title",
  "field_grid",
  "line_items_table",
  "totals_box",
  "code_block",
  "text_block",
  "signature_row",
  "divider",
  "spacer",
] as const;

export type PrintDesignBlockType = (typeof PRINT_DESIGN_BLOCK_TYPES)[number];
export const PrintDesignBlockTypeSchema = z.enum(PRINT_DESIGN_BLOCK_TYPES);

export const PRINT_DESIGN_FONT_SCALES = ["sm", "md", "lg"] as const;
export type PrintDesignFontScale = (typeof PRINT_DESIGN_FONT_SCALES)[number];
export const PrintDesignFontScaleSchema = z.enum(PRINT_DESIGN_FONT_SCALES);

export const PRINT_DESIGN_TABLE_HEADER_STYLES = ["tinted", "solid", "minimal"] as const;
export type PrintDesignTableHeaderStyle = (typeof PRINT_DESIGN_TABLE_HEADER_STYLES)[number];
export const PrintDesignTableHeaderStyleSchema = z.enum(PRINT_DESIGN_TABLE_HEADER_STYLES);

export const PRINT_DESIGN_ALIGNS = ["start", "center", "end"] as const;
export type PrintDesignAlign = (typeof PRINT_DESIGN_ALIGNS)[number];
export const PrintDesignAlignSchema = z.enum(PRINT_DESIGN_ALIGNS);

export const PRINT_DESIGN_FIELD_FORMATS = ["plain", "money", "number", "date"] as const;
export type PrintDesignFieldFormat = (typeof PRINT_DESIGN_FIELD_FORMATS)[number];
export const PrintDesignFieldFormatSchema = z.enum(PRINT_DESIGN_FIELD_FORMATS);

export const PRINT_DESIGN_TOTAL_FORMATS = ["plain", "money", "number"] as const;
export type PrintDesignTotalFormat = (typeof PRINT_DESIGN_TOTAL_FORMATS)[number];
export const PrintDesignTotalFormatSchema = z.enum(PRINT_DESIGN_TOTAL_FORMATS);

export const PRINT_DESIGN_CODE_KINDS = ["qr", "barcode", "zatcaQr"] as const;
export type PrintDesignCodeKind = (typeof PRINT_DESIGN_CODE_KINDS)[number];
export const PrintDesignCodeKindSchema = z.enum(PRINT_DESIGN_CODE_KINDS);

export const PRINT_DESIGN_TEXT_TONES = ["plain", "muted", "callout"] as const;
export type PrintDesignTextTone = (typeof PRINT_DESIGN_TEXT_TONES)[number];
export const PrintDesignTextToneSchema = z.enum(PRINT_DESIGN_TEXT_TONES);

export const PRINT_DESIGN_DIVIDER_STYLES = ["solid", "dashed"] as const;
export type PrintDesignDividerStyle = (typeof PRINT_DESIGN_DIVIDER_STYLES)[number];
export const PrintDesignDividerStyleSchema = z.enum(PRINT_DESIGN_DIVIDER_STYLES);

export const PRINT_DESIGN_PRESETS = [
  "tax_invoice",
  "order_document",
  "delivery_note",
  "blank",
] as const;
export type PrintDesignPresetId = (typeof PRINT_DESIGN_PRESETS)[number];
export const PrintDesignPresetIdSchema = z.enum(PRINT_DESIGN_PRESETS);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const SAFE_DATA_IMAGE_URL_RE =
  /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_MUSTACHE_PATH_RE = /^[a-zA-Z_][a-zA-Z0-9_]*(\.[a-zA-Z_][a-zA-Z0-9_]*)*$/;
const SAFE_CURRENCY_RE = /^[A-Za-z0-9$€£¥﷼]{1,8}$/;

const BlockIdSchema = z.string().trim().min(1).max(64);
const SafeFieldPathSchema = z.string().trim().max(120);

const SafeLogoUrlSchema = z
  .string()
  .trim()
  .max(300_000)
  .refine((val) => val.length === 0 || SAFE_DATA_IMAGE_URL_RE.test(val), {
    message: "Logo URL must be a base64 data:image/ URL or empty",
  });

export const PrintDesignThemeSchema = z.object({
  accentColor: z.string().regex(HEX_COLOR_RE, "Must be a #rrggbb hex color").default("#1e40af"),
  fontScale: PrintDesignFontScaleSchema.default("md"),
  tableHeaderStyle: PrintDesignTableHeaderStyleSchema.default("tinted"),
});
export type PrintDesignTheme = z.infer<typeof PrintDesignThemeSchema>;

const FieldBindingItemSchema = z.object({
  label: z.string().trim().min(1).max(80),
  fieldApiName: SafeFieldPathSchema,
  format: PrintDesignFieldFormatSchema.optional(),
  currency: z.string().trim().max(8).optional(),
});

const LineItemColumnSchema = z.object({
  label: z.string().trim().min(1).max(80),
  fieldApiName: SafeFieldPathSchema,
  align: PrintDesignAlignSchema.optional(),
  format: PrintDesignFieldFormatSchema.optional(),
  currency: z.string().trim().max(8).optional(),
});

const TotalsRowSchema = z.object({
  label: z.string().trim().min(1).max(80),
  fieldApiName: SafeFieldPathSchema,
  format: PrintDesignTotalFormatSchema.optional(),
  currency: z.string().trim().max(8).optional(),
  highlight: z.boolean().optional(),
});

export const CompanyHeaderBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("company_header"),
  showCompanyName: z.boolean().default(true),
  showCompanyCode: z.boolean().default(true),
  subtitle: z.string().trim().max(240).optional(),
  logoUrl: SafeLogoUrlSchema.optional(),
  align: PrintDesignAlignSchema.default("start"),
});

export const DocumentTitleBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("document_title"),
  title: z.string().trim().min(1).max(160),
  badgeField: SafeFieldPathSchema.optional(),
  metaFields: z.array(FieldBindingItemSchema).max(4).default([]),
});

export const FieldGridBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("field_grid"),
  title: z.string().trim().max(120).optional(),
  columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  items: z.array(FieldBindingItemSchema).max(24).default([]),
});

export const LineItemsTableBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("line_items_table"),
  title: z.string().trim().max(120).optional(),
  relationField: SafeFieldPathSchema,
  showRowIndex: z.boolean().default(true),
  columns: z.array(LineItemColumnSchema).max(12).default([]),
});

export const TotalsBoxBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("totals_box"),
  rows: z.array(TotalsRowSchema).max(10).default([]),
});

export const CodeBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("code_block"),
  kind: PrintDesignCodeKindSchema.default("qr"),
  label: z.string().trim().max(120).optional(),
  valueField: SafeFieldPathSchema.default(""),
  align: PrintDesignAlignSchema.default("start"),
  sellerName: z.string().trim().max(160).optional(),
  vatNumber: z.string().trim().max(64).optional(),
  vatField: SafeFieldPathSchema.optional(),
  timestampField: SafeFieldPathSchema.optional(),
});

export const TextBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("text_block"),
  title: z.string().trim().max(120).optional(),
  body: z.string().max(2000).default(""),
  tone: PrintDesignTextToneSchema.default("plain"),
});

export const SignatureRowBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("signature_row"),
  labels: z.array(z.string().trim().min(1).max(80)).min(1).max(3),
});

export const DividerBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("divider"),
  style: PrintDesignDividerStyleSchema.default("solid"),
});

export const SpacerBlockSchema = z.object({
  id: BlockIdSchema,
  type: z.literal("spacer"),
  heightPx: z.number().int().min(8).max(96).default(16),
});

export const PrintDesignBlockSchema = z.discriminatedUnion("type", [
  CompanyHeaderBlockSchema,
  DocumentTitleBlockSchema,
  FieldGridBlockSchema,
  LineItemsTableBlockSchema,
  TotalsBoxBlockSchema,
  CodeBlockSchema,
  TextBlockSchema,
  SignatureRowBlockSchema,
  DividerBlockSchema,
  SpacerBlockSchema,
]);

export type PrintDesignBlock = z.infer<typeof PrintDesignBlockSchema>;

export const PrintDesignDocumentSchema = z.object({
  version: z.literal(1),
  theme: PrintDesignThemeSchema,
  blocks: z.array(PrintDesignBlockSchema).max(40),
});

export type PrintDesignDocument = z.infer<typeof PrintDesignDocumentSchema>;

export interface PrintDesignPresetField {
  apiName: string;
  label: string;
  type: string;
}

function sanitizePath(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!SAFE_MUSTACHE_PATH_RE.test(trimmed)) return null;
  const segments = trimmed.split(".");
  for (const seg of segments) {
    if (seg === "__proto__" || seg === "constructor" || seg === "prototype") {
      return null;
    }
  }
  return trimmed;
}

function sanitizeCurrency(raw: string | undefined): string {
  if (!raw) return "SAR";
  const trimmed = raw.trim();
  return SAFE_CURRENCY_RE.test(trimmed) ? trimmed : "SAR";
}

function sanitizeMustacheQuotedLiteral(raw: string | undefined): string {
  if (!raw) return "";
  // Strip characters that could break out of a quoted helper arg or Mustache tag.
  return raw.replaceAll('"', "").replaceAll("'", "").replaceAll("{", "").replaceAll("}", "").trim();
}

function formatFieldExpr(
  prefix: "record." | "",
  fieldApiName: string | undefined,
  format: PrintDesignFieldFormat | PrintDesignTotalFormat = "plain",
  currency?: string,
): string {
  const safePath = sanitizePath(fieldApiName);
  if (!safePath) return "";
  const fullPath = `${prefix}${safePath}`;
  if (format === "money") {
    return `{{money ${fullPath} "${sanitizeCurrency(currency)}"}}`;
  }
  if (format === "number") {
    return `{{number ${fullPath} 2}}`;
  }
  if (format === "date") {
    return `{{date ${fullPath}}}`;
  }
  return `{{${fullPath}}}`;
}

function compileBlock(block: PrintDesignBlock): string {
  switch (block.type) {
    case "company_header": {
      const alignClass = `sm-pd-align-${block.align}`;
      const parts: string[] = [];
      if (block.logoUrl && SAFE_DATA_IMAGE_URL_RE.test(block.logoUrl)) {
        parts.push(`<img class="sm-pd-logo" src="${escapeHtml(block.logoUrl)}" alt="" />`);
      }
      const textParts: string[] = [];
      if (block.showCompanyName) {
        textParts.push(`<div class="sm-pd-company-name">{{company.name}}</div>`);
      }
      if (block.showCompanyCode) {
        textParts.push(`<div class="sm-pd-company-code">{{company.code}}</div>`);
      }
      if (block.subtitle && block.subtitle.trim().length > 0) {
        textParts.push(`<div class="sm-pd-company-subtitle">${escapeHtml(block.subtitle)}</div>`);
      }
      parts.push(`<div class="sm-pd-company-meta">${textParts.join("")}</div>`);
      return `<header class="sm-pd-company-header ${alignClass}">${parts.join("")}</header>`;
    }

    case "document_title": {
      const badgePath = sanitizePath(block.badgeField);
      const badgeHtml = badgePath ? `<span class="sm-pd-badge">{{record.${badgePath}}}</span>` : "";
      const metaHtml = block.metaFields
        .map((m) => {
          const expr = formatFieldExpr("record.", m.fieldApiName, m.format, m.currency);
          if (!expr) return "";
          return `<div class="sm-pd-meta-item"><span class="sm-pd-meta-label">${escapeHtml(m.label)}</span><span class="sm-pd-meta-value">${expr}</span></div>`;
        })
        .filter((s) => s.length > 0)
        .join("");
      return `<section class="sm-pd-title-block">
  <div class="sm-pd-title-row">
    <h1 class="sm-pd-doc-title">${escapeHtml(block.title)}</h1>
    ${badgeHtml}
  </div>
  ${metaHtml.length > 0 ? `<div class="sm-pd-meta-grid">${metaHtml}</div>` : ""}
</section>`;
    }

    case "field_grid": {
      const titleHtml =
        block.title && block.title.trim().length > 0
          ? `<h2 class="sm-pd-section-title">${escapeHtml(block.title)}</h2>`
          : "";
      const cells = block.items
        .map((item) => {
          const expr = formatFieldExpr("record.", item.fieldApiName, item.format, item.currency);
          return `<div class="sm-pd-field-item"><div class="sm-pd-field-label">${escapeHtml(item.label)}</div><div class="sm-pd-field-value">${expr || "—"}</div></div>`;
        })
        .join("");
      return `<section class="sm-pd-field-grid-block">
  ${titleHtml}
  <div class="sm-pd-field-grid sm-pd-cols-${block.columns}">${cells}</div>
</section>`;
    }

    case "line_items_table": {
      const relPath = sanitizePath(block.relationField);
      const titleHtml =
        block.title && block.title.trim().length > 0
          ? `<h2 class="sm-pd-section-title">${escapeHtml(block.title)}</h2>`
          : "";
      const headerCells: string[] = [];
      if (block.showRowIndex) {
        headerCells.push(`<th class="sm-pd-col-idx">#</th>`);
      }
      for (const col of block.columns) {
        const align = col.align ?? "start";
        headerCells.push(`<th class="sm-pd-align-${align}">${escapeHtml(col.label)}</th>`);
      }

      const rowCells: string[] = [];
      if (block.showRowIndex) {
        rowCells.push(`<td class="sm-pd-col-idx">{{rowIndex}}</td>`);
      }
      for (const col of block.columns) {
        const align = col.align ?? "start";
        const expr = formatFieldExpr("", col.fieldApiName, col.format, col.currency);
        rowCells.push(`<td class="sm-pd-align-${align}">${expr}</td>`);
      }

      const tbodyContent =
        relPath && block.columns.length > 0
          ? `{{#each record.${relPath}}}<tr>${rowCells.join("")}</tr>{{/each}}`
          : "";

      return `<section class="sm-pd-table-block">
  ${titleHtml}
  <table class="sm-pd-table">
    <thead><tr>${headerCells.join("")}</tr></thead>
    <tbody>${tbodyContent}</tbody>
  </table>
</section>`;
    }

    case "totals_box": {
      const rowsHtml = block.rows
        .map((row) => {
          const expr = formatFieldExpr("record.", row.fieldApiName, row.format, row.currency);
          const rowClass = row.highlight
            ? "sm-pd-total-row sm-pd-total-highlight"
            : "sm-pd-total-row";
          return `<div class="${rowClass}"><span class="sm-pd-total-label">${escapeHtml(row.label)}</span><span class="sm-pd-total-value">${expr || "—"}</span></div>`;
        })
        .join("");
      return `<section class="sm-pd-totals-wrap"><div class="sm-pd-totals-box">${rowsHtml}</div></section>`;
    }

    case "code_block": {
      const alignClass = `sm-pd-align-${block.align}`;
      const labelHtml =
        block.label && block.label.trim().length > 0
          ? `<div class="sm-pd-code-label">${escapeHtml(block.label)}</div>`
          : "";
      let helperHtml = "";
      if (block.kind === "qr") {
        const valPath = sanitizePath(block.valueField);
        if (valPath) {
          helperHtml = `{{qr record.${valPath} 120}}`;
        }
      } else if (block.kind === "barcode") {
        const valPath = sanitizePath(block.valueField);
        if (valPath) {
          helperHtml = `{{barcode record.${valPath}}}`;
        }
      } else {
        const seller = sanitizeMustacheQuotedLiteral(block.sellerName) || "company.name";
        const sellerArg = block.sellerName?.trim() ? `"${seller}"` : "company.name";
        const vatArg = block.vatNumber?.trim()
          ? `"${sanitizeMustacheQuotedLiteral(block.vatNumber)}"`
          : '""';
        const tsPath = sanitizePath(block.timestampField);
        const tsArg = tsPath ? `record.${tsPath}` : "record.created_at";
        const totalPath = sanitizePath(block.valueField);
        const totalArg = totalPath ? `record.${totalPath}` : '""';
        const vatFieldPath = sanitizePath(block.vatField);
        const vatFieldArg = vatFieldPath ? `record.${vatFieldPath}` : '""';
        helperHtml = `{{zatcaQr ${sellerArg} ${vatArg} ${tsArg} ${totalArg} ${vatFieldArg}}}`;
      }
      return `<section class="sm-pd-code-block ${alignClass}">${labelHtml}<div class="sm-pd-code-svg">${helperHtml}</div></section>`;
    }

    case "text_block": {
      const titleHtml =
        block.title && block.title.trim().length > 0
          ? `<h3 class="sm-pd-text-title">${escapeHtml(block.title)}</h3>`
          : "";
      const safeBody = escapeHtml(block.body).replaceAll("\n", "<br />");
      return `<section class="sm-pd-text-block sm-pd-tone-${block.tone}">${titleHtml}<div class="sm-pd-text-body">${safeBody}</div></section>`;
    }

    case "signature_row": {
      const slots = block.labels
        .map(
          (lbl) =>
            `<div class="sm-pd-sig-slot"><div class="sm-pd-sig-line"></div><div class="sm-pd-sig-label">${escapeHtml(lbl)}</div></div>`,
        )
        .join("");
      return `<section class="sm-pd-sig-row">${slots}</section>`;
    }

    case "divider": {
      return `<hr class="sm-pd-divider sm-pd-divider-${block.style}" />`;
    }

    case "spacer": {
      const clamped = Math.max(8, Math.min(96, Math.round(block.heightPx)));
      return `<div class="sm-pd-spacer" style="height:${clamped}px;"></div>`;
    }
  }
}

function buildThemeCss(theme: PrintDesignTheme): string {
  const accent = HEX_COLOR_RE.test(theme.accentColor) ? theme.accentColor : "#1e40af";
  const fontSize = theme.fontScale === "sm" ? "11px" : theme.fontScale === "lg" ? "14px" : "12.5px";
  const thStyles =
    theme.tableHeaderStyle === "solid"
      ? `background: ${accent}; color: #ffffff; border-bottom: 1px solid ${accent};`
      : theme.tableHeaderStyle === "minimal"
        ? `background: transparent; color: #111827; border-bottom: 2px solid ${accent};`
        : `background: #eff6ff; color: ${accent}; border-bottom: 1px solid #bfdbfe;`;

  return `.sm-pd-root { font-size: ${fontSize}; color: #111827; }
.sm-pd-align-start { text-align: start; }
.sm-pd-align-center { text-align: center; }
.sm-pd-align-end { text-align: end; }
.sm-pd-company-header { display: flex; flex-direction: column; gap: 6px; padding-bottom: 12px; border-bottom: 2px solid ${accent}; margin-bottom: 14px; }
.sm-pd-logo { max-height: 52px; max-width: 180px; object-fit: contain; }
.sm-pd-company-name { font-size: 1.35em; font-weight: 700; color: ${accent}; }
.sm-pd-company-code { font-size: 0.85em; color: #6b7280; }
.sm-pd-company-subtitle { font-size: 0.9em; color: #374151; }
.sm-pd-title-block { margin-bottom: 14px; }
.sm-pd-title-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.sm-pd-doc-title { margin: 0; font-size: 1.4em; font-weight: 700; color: #111827; }
.sm-pd-badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.8em; font-weight: 600; background: #eff6ff; color: ${accent}; border: 1px solid #bfdbfe; }
.sm-pd-meta-grid { display: flex; flex-wrap: wrap; gap: 12px 24px; }
.sm-pd-meta-item { display: flex; gap: 6px; font-size: 0.9em; }
.sm-pd-meta-label { color: #6b7280; font-weight: 600; }
.sm-pd-meta-value { color: #111827; }
.sm-pd-section-title { margin: 0 0 8px 0; font-size: 0.95em; font-weight: 700; color: ${accent}; text-transform: uppercase; letter-spacing: 0.02em; }
.sm-pd-field-grid-block { margin-bottom: 14px; }
.sm-pd-field-grid { display: grid; gap: 8px 16px; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 6px; background: #f9fafb; }
.sm-pd-cols-1 { grid-template-columns: 1fr; }
.sm-pd-cols-2 { grid-template-columns: repeat(2, 1fr); }
.sm-pd-cols-3 { grid-template-columns: repeat(3, 1fr); }
.sm-pd-field-label { font-size: 0.8em; color: #6b7280; margin-bottom: 2px; }
.sm-pd-field-value { font-weight: 500; color: #111827; }
.sm-pd-table-block { margin-bottom: 14px; }
.sm-pd-table { width: 100%; border-collapse: collapse; font-size: 0.92em; }
.sm-pd-table th { ${thStyles} padding: 7px 8px; font-weight: 600; }
.sm-pd-table td { padding: 6px 8px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
.sm-pd-col-idx { width: 32px; color: #6b7280; }
.sm-pd-totals-wrap { display: flex; justify-content: flex-end; margin-bottom: 14px; }
.sm-pd-totals-box { width: 260px; max-width: 100%; border: 1px solid #e5e7eb; border-radius: 6px; overflow: hidden; }
.sm-pd-total-row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 10px; border-bottom: 1px solid #e5e7eb; }
.sm-pd-total-row:last-child { border-bottom: none; }
.sm-pd-total-highlight { background: ${accent}; color: #ffffff; font-weight: 700; }
.sm-pd-code-block { margin-bottom: 14px; }
.sm-pd-code-label { font-size: 0.8em; color: #6b7280; margin-bottom: 4px; }
.sm-pd-code-svg svg { max-height: 112px; width: auto; }
.sm-pd-text-block { margin-bottom: 14px; }
.sm-pd-text-title { margin: 0 0 4px 0; font-size: 0.92em; font-weight: 700; color: #111827; }
.sm-pd-text-body { font-size: 0.9em; color: #374151; line-height: 1.5; }
.sm-pd-tone-muted .sm-pd-text-body { color: #6b7280; }
.sm-pd-tone-callout { padding: 10px 12px; border-inline-start: 3px solid ${accent}; background: #f8fafc; border-radius: 4px; }
.sm-pd-sig-row { display: flex; gap: 24px; margin-top: 28px; margin-bottom: 10px; }
.sm-pd-sig-slot { flex: 1; text-align: center; }
.sm-pd-sig-line { border-bottom: 1px solid #9ca3af; height: 34px; margin-bottom: 6px; margin-inline-start: 8px; margin-inline-end: 8px; }
.sm-pd-sig-label { font-size: 0.82em; color: #4b5563; font-weight: 600; }
.sm-pd-divider { border: 0; margin: 12px 0; }
.sm-pd-divider-solid { border-top: 1px solid #d1d5db; }
.sm-pd-divider-dashed { border-top: 1px dashed #9ca3af; }
.sm-pd-spacer { width: 100%; }`;
}

/**
 * Pure, deterministic, XSS-safe compiler converting a structured
 * `PrintDesignDocument` into Mustache HTML + logical RTL-safe CSS.
 */
export function compilePrintDesignToHtmlCss(design: PrintDesignDocument): {
  htmlBody: string;
  css: string;
} {
  const validated = PrintDesignDocumentSchema.parse(design);
  const bodyInner = validated.blocks.map(compileBlock).join("\n");
  return {
    htmlBody: `<div class="sm-pd-root">\n${bodyInner}\n</div>`,
    css: buildThemeCss(validated.theme),
  };
}

function findFirstField(
  fields: readonly PrintDesignPresetField[],
  predicate: (f: PrintDesignPresetField) => boolean,
): PrintDesignPresetField | undefined {
  return fields.find(predicate);
}

function pickHeaderFields(fields: readonly PrintDesignPresetField[]): PrintDesignPresetField[] {
  return fields
    .filter(
      (f) =>
        f.type !== "one_to_many" &&
        f.type !== "many_to_many" &&
        f.type !== "file" &&
        f.type !== "image",
    )
    .slice(0, 6);
}

function pickMoneyFields(fields: readonly PrintDesignPresetField[]): PrintDesignPresetField[] {
  return fields.filter((f) => f.type === "currency" || f.type === "decimal").slice(0, 3);
}

function isDateField(f: PrintDesignPresetField): boolean {
  return f.type === "date" || f.type === "datetime";
}

function fieldFormat(f: PrintDesignPresetField): PrintDesignFieldFormat {
  if (f.type === "currency") return "money";
  if (f.type === "decimal" || f.type === "integer") return "number";
  if (isDateField(f)) return "date";
  return "plain";
}

/**
 * Generates a ready-to-render `PrintDesignDocument` preset bound to real
 * model fields and `one_to_many` relations when available.
 */
export function buildPrintDesignPreset(
  presetId: PrintDesignPresetId,
  modelLabel: string,
  fields: readonly PrintDesignPresetField[],
): PrintDesignDocument {
  const safeLabel = modelLabel.trim().length > 0 ? modelLabel.trim() : "Document";
  const o2mField = findFirstField(fields, (f) => f.type === "one_to_many");
  const dateField = findFirstField(fields, isDateField);
  const refField = findFirstField(
    fields,
    (f) =>
      f.type === "text" &&
      /^(number|ref|reference|code|name|title|invoice_number|order_number)$/i.test(f.apiName),
  );
  const statusField = findFirstField(
    fields,
    (f) => f.type === "selection" || /^(status|state)$/i.test(f.apiName),
  );
  const moneyFields = pickMoneyFields(fields);
  const gridFields = pickHeaderFields(fields);
  const totalField = moneyFields[moneyFields.length - 1];

  const defaultLineColumns = [
    {
      label: "Description",
      fieldApiName: "description",
      align: "start" as const,
      format: "plain" as const,
    },
    { label: "Qty", fieldApiName: "qty", align: "end" as const, format: "number" as const },
    {
      label: "Unit Price",
      fieldApiName: "unit_price",
      align: "end" as const,
      format: "money" as const,
      currency: "SAR",
    },
    {
      label: "Subtotal",
      fieldApiName: "subtotal",
      align: "end" as const,
      format: "money" as const,
      currency: "SAR",
    },
  ];

  if (presetId === "blank") {
    return {
      version: 1,
      theme: { accentColor: "#1e40af", fontScale: "md", tableHeaderStyle: "tinted" },
      blocks: [
        {
          id: "blk_header",
          type: "company_header",
          showCompanyName: true,
          showCompanyCode: true,
          align: "start",
        },
        {
          id: "blk_title",
          type: "document_title",
          title: safeLabel,
          ...(statusField ? { badgeField: statusField.apiName } : {}),
          metaFields: refField
            ? [{ label: refField.label, fieldApiName: refField.apiName, format: "plain" }]
            : [],
        },
      ],
    };
  }

  if (presetId === "tax_invoice") {
    const metaFields = [
      ...(refField
        ? [{ label: refField.label, fieldApiName: refField.apiName, format: "plain" as const }]
        : []),
      ...(dateField
        ? [{ label: dateField.label, fieldApiName: dateField.apiName, format: "date" as const }]
        : []),
    ].slice(0, 4);

    const totalRows =
      moneyFields.length > 0
        ? moneyFields.map((mf, idx) => ({
            label: mf.label,
            fieldApiName: mf.apiName,
            format: "money" as const,
            currency: "SAR",
            highlight: idx === moneyFields.length - 1,
          }))
        : [
            {
              label: "Total",
              fieldApiName: "total",
              format: "money" as const,
              currency: "SAR",
              highlight: true,
            },
          ];

    const blocks: PrintDesignBlock[] = [
      {
        id: "blk_header",
        type: "company_header",
        showCompanyName: true,
        showCompanyCode: true,
        subtitle: "Tax Invoice / فاتورة ضريبية",
        align: "start",
      },
      {
        id: "blk_title",
        type: "document_title",
        title: safeLabel,
        ...(statusField ? { badgeField: statusField.apiName } : {}),
        metaFields,
      },
      {
        id: "blk_grid",
        type: "field_grid",
        title: "Details",
        columns: 2,
        items: gridFields.map((f) => ({
          label: f.label,
          fieldApiName: f.apiName,
          format: fieldFormat(f),
          ...(f.type === "currency" ? { currency: "SAR" } : {}),
        })),
      },
      ...(o2mField
        ? [
            {
              id: "blk_lines",
              type: "line_items_table" as const,
              title: o2mField.label,
              relationField: o2mField.apiName,
              showRowIndex: true,
              columns: defaultLineColumns,
            },
          ]
        : []),
      {
        id: "blk_totals",
        type: "totals_box",
        rows: totalRows,
      },
      {
        id: "blk_qr",
        type: "code_block",
        kind: "zatcaQr",
        label: "ZATCA QR",
        valueField: totalField?.apiName ?? "total",
        align: "start",
        ...(dateField ? { timestampField: dateField.apiName } : {}),
      },
      {
        id: "blk_sig",
        type: "signature_row",
        labels: ["Prepared By", "Authorized Signature"],
      },
    ];

    return {
      version: 1,
      theme: { accentColor: "#1e40af", fontScale: "md", tableHeaderStyle: "tinted" },
      blocks,
    };
  }

  if (presetId === "order_document") {
    const blocks: PrintDesignBlock[] = [
      {
        id: "blk_header",
        type: "company_header",
        showCompanyName: true,
        showCompanyCode: true,
        align: "start",
      },
      {
        id: "blk_title",
        type: "document_title",
        title: safeLabel,
        ...(statusField ? { badgeField: statusField.apiName } : {}),
        metaFields: [
          ...(refField
            ? [{ label: refField.label, fieldApiName: refField.apiName, format: "plain" as const }]
            : []),
          ...(dateField
            ? [{ label: dateField.label, fieldApiName: dateField.apiName, format: "date" as const }]
            : []),
        ],
      },
      {
        id: "blk_grid",
        type: "field_grid",
        title: "Order Information",
        columns: 2,
        items: gridFields.map((f) => ({
          label: f.label,
          fieldApiName: f.apiName,
          format: fieldFormat(f),
          ...(f.type === "currency" ? { currency: "SAR" } : {}),
        })),
      },
      ...(o2mField
        ? [
            {
              id: "blk_lines",
              type: "line_items_table" as const,
              title: o2mField.label,
              relationField: o2mField.apiName,
              showRowIndex: true,
              columns: defaultLineColumns,
            },
          ]
        : []),
      {
        id: "blk_totals",
        type: "totals_box",
        rows:
          moneyFields.length > 0
            ? moneyFields.map((mf, idx) => ({
                label: mf.label,
                fieldApiName: mf.apiName,
                format: "money" as const,
                currency: "SAR",
                highlight: idx === moneyFields.length - 1,
              }))
            : [
                {
                  label: "Total",
                  fieldApiName: "total",
                  format: "money" as const,
                  currency: "SAR",
                  highlight: true,
                },
              ],
      },
      {
        id: "blk_notes",
        type: "text_block",
        title: "Terms & Conditions",
        body: "Please reference the document number on all correspondence.",
        tone: "callout",
      },
      {
        id: "blk_sig",
        type: "signature_row",
        labels: ["Requested By", "Approved By"],
      },
    ];

    return {
      version: 1,
      theme: { accentColor: "#0f766e", fontScale: "md", tableHeaderStyle: "solid" },
      blocks,
    };
  }

  // delivery_note
  const deliveryBlocks: PrintDesignBlock[] = [
    {
      id: "blk_header",
      type: "company_header",
      showCompanyName: true,
      showCompanyCode: true,
      subtitle: "Delivery Note",
      align: "start",
    },
    {
      id: "blk_title",
      type: "document_title",
      title: safeLabel,
      ...(statusField ? { badgeField: statusField.apiName } : {}),
      metaFields: [
        ...(refField
          ? [{ label: refField.label, fieldApiName: refField.apiName, format: "plain" as const }]
          : []),
        ...(dateField
          ? [{ label: dateField.label, fieldApiName: dateField.apiName, format: "date" as const }]
          : []),
      ],
    },
    {
      id: "blk_grid",
      type: "field_grid",
      title: "Delivery Details",
      columns: 2,
      items: gridFields.map((f) => ({
        label: f.label,
        fieldApiName: f.apiName,
        format: fieldFormat(f),
      })),
    },
    ...(o2mField
      ? [
          {
            id: "blk_lines",
            type: "line_items_table" as const,
            title: o2mField.label,
            relationField: o2mField.apiName,
            showRowIndex: true,
            columns: [
              {
                label: "Description",
                fieldApiName: "description",
                align: "start" as const,
                format: "plain" as const,
              },
              {
                label: "Qty",
                fieldApiName: "qty",
                align: "end" as const,
                format: "number" as const,
              },
            ],
          },
        ]
      : []),
    {
      id: "blk_barcode",
      type: "code_block",
      kind: "barcode",
      label: "Reference Barcode",
      valueField: refField?.apiName ?? "id",
      align: "center",
    },
    {
      id: "blk_sig",
      type: "signature_row",
      labels: ["Dispatched By", "Driver", "Received By"],
    },
  ];

  return {
    version: 1,
    theme: { accentColor: "#334155", fontScale: "md", tableHeaderStyle: "minimal" },
    blocks: deliveryBlocks,
  };
}
