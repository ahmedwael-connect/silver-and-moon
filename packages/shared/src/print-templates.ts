import { z } from "zod";
import { ApiNameSchema } from "./metadata.js";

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

type TemplateNode =
  | { type: "text"; value: string }
  | { type: "var"; path: string }
  | { type: "if"; path: string; truthy: TemplateNode[]; falsy: TemplateNode[] }
  | { type: "each"; path: string; body: TemplateNode[] };

const TOKEN_RE = /\{\{([\s\S]*?)\}\}/g;

interface BlockFrame {
  kind: "if" | "each";
  path: string;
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
    } else if (tag === "else") {
      const top = stack[stack.length - 1];
      if (!top || top.kind !== "if" || top.inElse) {
        throw new Error("Unexpected {{else}} tag in print template");
      }
      top.inElse = true;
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
      currentList().push({ type: "var", path: tag });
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
        const val = resolvePath(context, node.path, itemScope);
        chunks.push(escapeHtml(formatScalar(val)));
        break;
      }
      case "if": {
        const cond = resolvePath(context, node.path, itemScope);
        const branch = isTruthy(cond) ? node.truthy : node.falsy;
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
  paperSize?: PrintPaperSize;
  orientation?: PrintOrientation;
  direction?: PrintDirection;
  lang?: string;
  context: Record<string, unknown>;
}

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
  enabled: z.boolean().optional(),
  revision: z.number().int().positive().optional(),
});
export type UpdatePrintTemplateInput = z.infer<typeof UpdatePrintTemplateInputSchema>;

export const PrintTemplateListResponseSchema = z.object({
  data: z.array(PrintTemplateDtoSchema),
});
export type PrintTemplateListResponse = z.infer<typeof PrintTemplateListResponseSchema>;

export const CatalogPrintTemplateSchema = z.object({
  name: z.string(),
  label: z.string(),
});
export type CatalogPrintTemplate = z.infer<typeof CatalogPrintTemplateSchema>;
