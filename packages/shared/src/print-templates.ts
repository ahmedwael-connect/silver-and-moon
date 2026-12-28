import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";
import { encodeZatcaTlvBase64, generateCode128Svg, generateQrSvg } from "./print-codes.js";
import { PrintDesignDocumentSchema } from "./print-design.js";

export const PRINT_PAPER_SIZES = ["A4", "Letter"] as const;
export type PrintPaperSize = (typeof PRINT_PAPER_SIZES)[number];
export const PrintPaperSizeSchema = z.enum(PRINT_PAPER_SIZES);

export const PRINT_ORIENTATIONS = ["portrait", "landscape"] as const;
export type PrintOrientation = (typeof PRINT_ORIENTATIONS)[number];
export const PrintOrientationSchema = z.enum(PRINT_ORIENTATIONS);

export const PRINT_DIRECTIONS = ["auto", "ltr", "rtl"] as const;
export type PrintDirection = (typeof PRINT_DIRECTIONS)[number];
export const PrintDirectionSchema = z.enum(PRINT_DIRECTIONS);

export const PRINT_MAX_NESTING_DEPTH = 10;
export const PRINT_MAX_OUTPUT_BYTES = 512 * 1024;
export const PRINT_BATCH_MAX_RECORDS = 50;
export const PRINT_DOCUMENT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;";
export const PRINT_ARABIC_FONT_STACK =
  '"IBM Plex Sans Arabic", "Cairo", "Noto Sans Arabic", "DejaVu Sans", system-ui, sans-serif';

export const escapeHtml = (str: string): string =>
  str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

interface ItemScope {
  readonly thisValue: unknown;
  readonly index: number;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const traversePath = (root: unknown, segments: readonly string[]): unknown => {
  let current: unknown = root;
  for (const segment of segments) {
    if (segment === "__proto__" || segment === "constructor" || segment === "prototype") {
      return undefined;
    }
    if (isPlainObject(current) && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
};

const resolvePath = (
  context: Record<string, unknown>,
  rawPath: string,
  itemScope?: ItemScope,
): unknown => {
  const path = rawPath.trim();
  if (path.length === 0) return undefined;

  if (itemScope) {
    if (path === "this") return itemScope.thisValue;
    if (path === "@index") return itemScope.index;
  }

  const segments = path.split(".");
  if (itemScope && isPlainObject(itemScope.thisValue)) {
    const first = segments[0];
    if (first && Object.prototype.hasOwnProperty.call(itemScope.thisValue, first)) {
      return traversePath(itemScope.thisValue, segments);
    }
  }

  return traversePath(context, segments);
};

const isTruthy = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
};

const formatScalar = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
};

/**
 * Parses whitespace-separated template helper arguments, preserving quoted literals.
 */
const tokenizeHelperArgs = (raw: string): string[] => {
  const args: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    if (m[1] !== undefined) args.push(`"${m[1]}"`);
    else if (m[2] !== undefined) args.push(`"${m[2]}"`);
    else if (m[3] !== undefined) args.push(m[3]);
  }
  return args;
};

const resolveHelperArg = (
  token: string | undefined,
  context: Record<string, unknown>,
  itemScope?: ItemScope,
): unknown => {
  if (token === undefined) return undefined;
  if (token.startsWith('"') && token.endsWith('"')) {
    return token.slice(1, -1);
  }
  if (token === "true") return true;
  if (token === "false") return false;
  if (token === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(token)) return Number(token);
  return resolvePath(context, token, itemScope);
};

const formatNumberValue = (value: unknown, decimals: number): string => {
  const num = typeof value === "number" ? value : Number.parseFloat(formatScalar(value));
  if (!Number.isFinite(num)) return "";
  const safeDecimals = Math.max(0, Math.min(8, Math.round(decimals)));
  return num.toLocaleString("en-US", {
    minimumFractionDigits: safeDecimals,
    maximumFractionDigits: safeDecimals,
  });
};

const formatMoneyValue = (value: unknown, currency: string): string => {
  const formatted = formatNumberValue(value, 2);
  if (formatted.length === 0) return "";
  return currency.length > 0 ? `${formatted} ${currency}` : formatted;
};

const formatDateValue = (value: unknown): string => {
  const raw = formatScalar(value).trim();
  if (raw.length === 0) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    return raw.slice(0, 10);
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toISOString().slice(0, 10);
};

type TemplateNode =
  | { type: "text"; value: string }
  | { type: "var"; path: string }
  | { type: "helper"; name: string; args: string[] }
  | { type: "if"; path: string; truthy: TemplateNode[]; falsy: TemplateNode[] }
  | { type: "eq"; left: string; right: string; truthy: TemplateNode[]; falsy: TemplateNode[] }
  | { type: "each"; path: string; body: TemplateNode[] };

const TOKEN_RE = /\{\{([\s\S]*?)\}\}/g;

const BUILTIN_HELPERS = new Set(["money", "number", "date", "qr", "barcode", "zatcaQr"]);

interface BlockFrame {
  kind: "if" | "eq" | "each";
  path: string;
  right?: string;
  primary: TemplateNode[];
  secondary: TemplateNode[];
  inElse: boolean;
}

const parseTemplate = (template: string): TemplateNode[] => {
  const root: TemplateNode[] = [];
  const stack: BlockFrame[] = [];

  const currentList = (): TemplateNode[] => {
    const top = stack[stack.length - 1];
    if (!top) return root;
    return top.inElse ? top.secondary : top.primary;
  };

  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = TOKEN_RE.exec(template)) !== null) {
    if (match.index > lastIndex) {
      currentList().push({ type: "text", value: template.slice(lastIndex, match.index) });
    }
    lastIndex = match.index + match[0].length;

    const tag = (match[1] ?? "").trim();
    if (tag.startsWith("#if ")) {
      if (stack.length + 1 > PRINT_MAX_NESTING_DEPTH) {
        throw new Error(
          `Print template nesting depth exceeds maximum of ${PRINT_MAX_NESTING_DEPTH}`,
        );
      }
      stack.push({
        kind: "if",
        path: tag.slice(4).trim(),
        primary: [],
        secondary: [],
        inElse: false,
      });
    } else if (tag.startsWith("#eq ")) {
      if (stack.length + 1 > PRINT_MAX_NESTING_DEPTH) {
        throw new Error(
          `Print template nesting depth exceeds maximum of ${PRINT_MAX_NESTING_DEPTH}`,
        );
      }
      const eqArgs = tokenizeHelperArgs(tag.slice(4).trim());
      if (eqArgs.length < 2) {
        throw new Error("{{#eq}} requires two arguments");
      }
      stack.push({
        kind: "eq",
        path: eqArgs[0] ?? "",
        right: eqArgs[1] ?? "",
        primary: [],
        secondary: [],
        inElse: false,
      });
    } else if (tag === "else") {
      const top = stack[stack.length - 1];
      if (!top || (top.kind !== "if" && top.kind !== "eq") || top.inElse) {
        throw new Error("Unexpected {{else}} tag in print template");
      }
      top.inElse = true;
    } else if (tag === "/eq") {
      const top = stack.pop();
      if (!top || top.kind !== "eq") {
        throw new Error("Unexpected {{/eq}} tag in print template");
      }
      currentList().push({
        type: "eq",
        left: top.path,
        right: top.right ?? "",
        truthy: top.primary,
        falsy: top.secondary,
      });
    } else if (tag === "/if") {
      const top = stack.pop();
      if (!top || top.kind !== "if") {
        throw new Error("Unexpected {{/if}} tag in print template");
      }
      currentList().push({
        type: "if",
        path: top.path,
        truthy: top.primary,
        falsy: top.secondary,
      });
    } else if (tag.startsWith("#each ")) {
      if (stack.length + 1 > PRINT_MAX_NESTING_DEPTH) {
        throw new Error(
          `Print template nesting depth exceeds maximum of ${PRINT_MAX_NESTING_DEPTH}`,
        );
      }
      stack.push({
        kind: "each",
        path: tag.slice(6).trim(),
        primary: [],
        secondary: [],
        inElse: false,
      });
    } else if (tag === "/each") {
      const top = stack.pop();
      if (!top || top.kind !== "each") {
        throw new Error("Unexpected {{/each}} tag in print template");
      }
      currentList().push({
        type: "each",
        path: top.path,
        body: top.primary,
      });
    } else if (tag.length > 0) {
      const parts = tokenizeHelperArgs(tag);
      const head = parts[0] ?? "";
      if (parts.length > 1 && BUILTIN_HELPERS.has(head)) {
        currentList().push({ type: "helper", name: head, args: parts.slice(1) });
      } else {
        currentList().push({ type: "var", path: tag });
      }
    }
  }

  if (lastIndex < template.length) {
    currentList().push({ type: "text", value: template.slice(lastIndex) });
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    throw new Error(`Unclosed {{#${unclosed?.kind ?? "block"}}} tag in print template`);
  }

  return root;
};

const evaluateNodes = (
  nodes: readonly TemplateNode[],
  context: Record<string, unknown>,
  itemScope: ItemScope | undefined,
  depth: number,
  chunks: string[],
): void => {
  if (depth > PRINT_MAX_NESTING_DEPTH) {
    throw new Error(`Print template nesting depth exceeds maximum of ${PRINT_MAX_NESTING_DEPTH}`);
  }

  for (const node of nodes) {
    switch (node.type) {
      case "text":
        chunks.push(node.value);
        break;
      case "var": {
        if (node.path === "rowIndex") {
          chunks.push(itemScope ? String(itemScope.index + 1) : "");
          break;
        }
        const val = resolvePath(context, node.path, itemScope);
        chunks.push(escapeHtml(formatScalar(val)));
        break;
      }
      case "helper": {
        if (node.name === "money") {
          const val = resolveHelperArg(node.args[0], context, itemScope);
          const currency = formatScalar(resolveHelperArg(node.args[1], context, itemScope));
          chunks.push(escapeHtml(formatMoneyValue(val, currency)));
        } else if (node.name === "number") {
          const val = resolveHelperArg(node.args[0], context, itemScope);
          const decRaw = resolveHelperArg(node.args[1], context, itemScope);
          const dec = typeof decRaw === "number" ? decRaw : 2;
          chunks.push(escapeHtml(formatNumberValue(val, dec)));
        } else if (node.name === "date") {
          const val = resolveHelperArg(node.args[0], context, itemScope);
          chunks.push(escapeHtml(formatDateValue(val)));
        } else if (node.name === "qr") {
          const payload = formatScalar(resolveHelperArg(node.args[0], context, itemScope));
          if (payload.length > 0) {
            const sizeArg = resolveHelperArg(node.args[1], context, itemScope);
            chunks.push(generateQrSvg(payload, typeof sizeArg === "number" ? sizeArg : 128));
          }
        } else if (node.name === "barcode") {
          const payload = formatScalar(resolveHelperArg(node.args[0], context, itemScope));
          if (payload.length > 0) {
            chunks.push(generateCode128Svg(payload));
          }
        } else if (node.name === "zatcaQr") {
          const sellerName = formatScalar(resolveHelperArg(node.args[0], context, itemScope));
          const vatNumber = formatScalar(resolveHelperArg(node.args[1], context, itemScope));
          const timestamp = formatScalar(resolveHelperArg(node.args[2], context, itemScope));
          const totalWithVat = formatScalar(resolveHelperArg(node.args[3], context, itemScope));
          const vatTotal = formatScalar(resolveHelperArg(node.args[4], context, itemScope));
          if (sellerName.length > 0 || vatNumber.length > 0) {
            const tlv = encodeZatcaTlvBase64({
              sellerName,
              vatNumber,
              timestamp,
              totalWithVat,
              vatTotal,
            });
            chunks.push(generateQrSvg(tlv, 132));
          }
        }
        break;
      }
      case "if": {
        const cond = resolvePath(context, node.path, itemScope);
        const branch = isTruthy(cond) ? node.truthy : node.falsy;
        evaluateNodes(branch, context, itemScope, depth + 1, chunks);
        break;
      }
      case "eq": {
        const left = resolveHelperArg(node.left, context, itemScope);
        const right = resolveHelperArg(node.right, context, itemScope);
        const matched = formatScalar(left) === formatScalar(right);
        const branch = matched ? node.truthy : node.falsy;
        evaluateNodes(branch, context, itemScope, depth + 1, chunks);
        break;
      }
      case "each": {
        const list = resolvePath(context, node.path, itemScope);
        if (Array.isArray(list)) {
          for (let i = 0; i < list.length; i += 1) {
            evaluateNodes(node.body, context, { thisValue: list[i], index: i }, depth + 1, chunks);
          }
        }
        break;
      }
    }
  }
};

export const renderPrintTemplate = (
  htmlTemplate: string,
  context: Record<string, unknown>,
): string => {
  const ast = parseTemplate(htmlTemplate);
  const chunks: string[] = [];
  evaluateNodes(ast, context, undefined, 0, chunks);
  const output = chunks.join("");
  const byteLength = new TextEncoder().encode(output).length;
  if (byteLength > PRINT_MAX_OUTPUT_BYTES) {
    throw new Error(
      `Rendered print template exceeds maximum size of ${PRINT_MAX_OUTPUT_BYTES} bytes`,
    );
  }
  return output;
};

export const stripDangerousHtml = (html: string): string =>
  html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script\b[^>]*>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "blocked:");

export interface BuildPrintDocumentOptions {
  title: string;
  htmlBody: string;
  css?: string;
  headerHtml?: string;
  footerHtml?: string;
  showPageNumbers?: boolean;
  paperSize?: PrintPaperSize;
  orientation?: PrintOrientation;
  direction?: PrintDirection;
  lang?: string;
  context: Record<string, unknown>;
}

export interface ChromiumHeaderFooterTemplates {
  displayHeaderFooter: boolean;
  headerTemplate: string;
  footerTemplate: string;
  marginTop: string;
  marginBottom: string;
}

/**
 * Builds sanitized Chromium `headerTemplate` / `footerTemplate` HTML strings
 * with localized `Page X of Y` spans when `showPageNumbers` is enabled.
 */
export const buildChromiumHeaderFooterTemplates = (options: {
  headerHtml?: string;
  footerHtml?: string;
  showPageNumbers?: boolean;
  direction?: PrintDirection;
  lang?: string;
  context: Record<string, unknown>;
}): ChromiumHeaderFooterTemplates => {
  const rawHeader = (options.headerHtml ?? "").trim();
  const rawFooter = (options.footerHtml ?? "").trim();
  const showPageNumbers = options.showPageNumbers === true;

  if (rawHeader.length === 0 && rawFooter.length === 0 && !showPageNumbers) {
    return {
      displayHeaderFooter: false,
      headerTemplate: "",
      footerTemplate: "",
      marginTop: "14mm",
      marginBottom: "14mm",
    };
  }

  const lang = options.lang === "ar" ? "ar" : "en";
  const dir = resolvePrintDirection(options.direction ?? "auto", lang);
  const renderedHeader =
    rawHeader.length > 0 ? stripDangerousHtml(renderPrintTemplate(rawHeader, options.context)) : "";
  const renderedFooter =
    rawFooter.length > 0 ? stripDangerousHtml(renderPrintTemplate(rawFooter, options.context)) : "";

  const pageNumHtml = showPageNumbers
    ? lang === "ar"
      ? `<span style="margin-inline-start:auto;">صفحة <span class="pageNumber"></span> من <span class="totalPages"></span></span>`
      : `<span style="margin-inline-start:auto;">Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>`
    : "";

  const wrapperStyle = `width:100%;font-size:9px;color:#4b5563;font-family:${PRINT_ARABIC_FONT_STACK};padding:0 14mm;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box;`;

  const headerTemplate =
    renderedHeader.length > 0
      ? `<div dir="${dir}" style="${wrapperStyle}border-bottom:1px solid #e5e7eb;padding-bottom:4px;">${renderedHeader}</div>`
      : `<div></div>`;
  const footerTemplate =
    renderedFooter.length > 0 || pageNumHtml.length > 0
      ? `<div dir="${dir}" style="${wrapperStyle}border-top:1px solid #e5e7eb;padding-top:4px;"><span>${renderedFooter}</span>${pageNumHtml}</div>`
      : `<div></div>`;

  return {
    displayHeaderFooter: true,
    headerTemplate,
    footerTemplate,
    marginTop: renderedHeader.length > 0 ? "22mm" : "14mm",
    marginBottom: renderedFooter.length > 0 || showPageNumbers ? "20mm" : "14mm",
  };
};

export const buildBatchPrintDocumentHtml = (
  options: Omit<BuildPrintDocumentOptions, "context"> & {
    contexts: readonly Record<string, unknown>[];
  },
): string => {
  const paperSize = options.paperSize ?? "A4";
  const orientation = options.orientation ?? "portrait";
  const lang = options.lang === "ar" ? "ar" : "en";
  const dir = resolvePrintDirection(options.direction ?? "auto", lang);
  const safeCss = (options.css ?? "").replace(/<\/style/gi, "/* blocked */");
  const safeTitle = escapeHtml(options.title);

  const sections = options.contexts.map((ctx) => {
    const body = stripDangerousHtml(renderPrintTemplate(options.htmlBody, ctx));
    return `<section class="sm-print-record">\n${body}\n</section>`;
  });

  const combined = sections.join("\n");
  const maxBatchBytes = PRINT_MAX_OUTPUT_BYTES * Math.max(1, Math.min(options.contexts.length, 10));
  if (new TextEncoder().encode(combined).length > maxBatchBytes) {
    throw new Error(`Batch print HTML exceeds maximum allowed size of ${maxBatchBytes} bytes`);
  }

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${PRINT_DOCUMENT_CSP}" />
  <title>${safeTitle}</title>
  <style>
    @page { size: ${paperSize} ${orientation}; margin: 14mm; }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: ${PRINT_ARABIC_FONT_STACK};
      color: #111827;
      background: #ffffff;
      line-height: 1.5;
    }
    @media screen {
      body { padding: 14mm; }
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: start; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; }
    .sm-print-record + .sm-print-record { page-break-before: always; break-before: page; }
    ${safeCss}
  </style>
</head>
<body>
${combined}
</body>
</html>`;
};

export const resolvePrintDirection = (
  direction: PrintDirection = "auto",
  lang = "en",
): "ltr" | "rtl" => {
  if (direction === "ltr" || direction === "rtl") return direction;
  return lang === "ar" ? "rtl" : "ltr";
};

export const buildPrintDocumentHtml = (options: BuildPrintDocumentOptions): string => {
  const paperSize = options.paperSize ?? "A4";
  const orientation = options.orientation ?? "portrait";
  const lang = options.lang === "ar" ? "ar" : "en";
  const dir = resolvePrintDirection(options.direction ?? "auto", lang);
  const renderedBody = stripDangerousHtml(renderPrintTemplate(options.htmlBody, options.context));
  const safeCss = (options.css ?? "").replace(/<\/style/gi, "/* blocked */");
  const safeTitle = escapeHtml(options.title);

  return `<!doctype html>
<html lang="${lang}" dir="${dir}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${PRINT_DOCUMENT_CSP}" />
  <title>${safeTitle}</title>
  <style>
    @page { size: ${paperSize} ${orientation}; margin: 14mm; }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      font-family: ${PRINT_ARABIC_FONT_STACK};
      color: #111827;
      background: #ffffff;
      line-height: 1.5;
    }
    @media screen {
      body { padding: 14mm; }
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: start; padding: 6px 8px; border-bottom: 1px solid #e5e7eb; }
    ${safeCss}
  </style>
</head>
<body>
${renderedBody}
</body>
</html>`;
};

export const PrintTemplateDtoSchema = z.object({
  id: z.string(),
  appId: z.string(),
  modelId: z.string(),
  name: ApiNameSchema,
  label: z.string(),
  paperSize: PrintPaperSizeSchema,
  orientation: PrintOrientationSchema,
  direction: PrintDirectionSchema,
  htmlBody: z.string(),
  css: z.string(),
  headerHtml: z.string().default(""),
  footerHtml: z.string().default(""),
  showPageNumbers: z.boolean().default(false),
  designJson: PrintDesignDocumentSchema.nullable().optional(),
  packageManaged: z.boolean().optional(),
  enabled: z.boolean(),
  revision: z.number().int().positive(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PrintTemplateDto = z.infer<typeof PrintTemplateDtoSchema>;

export const CreatePrintTemplateInputSchema = z.object({
  modelId: z.string().min(1),
  name: ApiNameSchema,
  label: z.string().trim().min(1).max(120),
  paperSize: PrintPaperSizeSchema.default("A4"),
  orientation: PrintOrientationSchema.default("portrait"),
  direction: PrintDirectionSchema.default("auto"),
  htmlBody: z.string().min(1).max(200_000),
  css: z.string().max(100_000).default(""),
  headerHtml: z.string().max(50_000).default(""),
  footerHtml: z.string().max(50_000).default(""),
  showPageNumbers: z.boolean().default(false),
  designJson: PrintDesignDocumentSchema.nullable().optional(),
  enabled: z.boolean().default(true),
});
export type CreatePrintTemplateInput = z.infer<typeof CreatePrintTemplateInputSchema>;

export const UpdatePrintTemplateInputSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  paperSize: PrintPaperSizeSchema.optional(),
  orientation: PrintOrientationSchema.optional(),
  direction: PrintDirectionSchema.optional(),
  htmlBody: z.string().min(1).max(200_000).optional(),
  css: z.string().max(100_000).optional(),
  headerHtml: z.string().max(50_000).optional(),
  footerHtml: z.string().max(50_000).optional(),
  showPageNumbers: z.boolean().optional(),
  designJson: PrintDesignDocumentSchema.nullable().optional(),
  enabled: z.boolean().optional(),
  revision: z.number().int().positive().optional(),
});
export type UpdatePrintTemplateInput = z.infer<typeof UpdatePrintTemplateInputSchema>;

export const PreviewPrintTemplateInputSchema = z.object({
  modelId: z.string().min(1),
  recordId: z.string().min(1),
  htmlBody: z.string().min(1).max(200_000),
  css: z.string().max(100_000).default(""),
  headerHtml: z.string().max(50_000).optional(),
  footerHtml: z.string().max(50_000).optional(),
  showPageNumbers: z.boolean().optional(),
  paperSize: PrintPaperSizeSchema.default("A4"),
  orientation: PrintOrientationSchema.default("portrait"),
  direction: PrintDirectionSchema.default("auto"),
  lang: z.enum(["en", "ar"]).default("en"),
});
export type PreviewPrintTemplateInput = z.infer<typeof PreviewPrintTemplateInputSchema>;

export const PrintTemplateListResponseSchema = z.object({
  data: z.array(PrintTemplateDtoSchema),
});
export type PrintTemplateListResponse = z.infer<typeof PrintTemplateListResponseSchema>;

export const CatalogPrintTemplateSchema = z.object({
  name: z.string(),
  label: z.string(),
});
export type CatalogPrintTemplate = z.infer<typeof CatalogPrintTemplateSchema>;

export const BatchPrintRequestSchema = z.object({
  templateName: ApiNameSchema,
  recordIds: z.array(z.string().min(1)).min(1).max(PRINT_BATCH_MAX_RECORDS),
  lang: z.enum(["en", "ar"]).default("en"),
});
export type BatchPrintRequest = z.infer<typeof BatchPrintRequestSchema>;
