const ALLOWED_RICHTEXT_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "ul",
  "ol",
  "li",
  "h2",
  "h3",
  "blockquote",
  "code",
  "pre",
  "a",
]);

const DANGEROUS_CONTAINER_TAGS = ["script", "style", "iframe", "object", "embed", "svg"] as const;

function decodeHtmlEntitiesForUrlCheck(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);?/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&colon;/gi, ":")
    .replace(/&amp;/gi, "&");
}

function stripControlAndWhitespace(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code > 32 && code !== 127) {
      out += value[i] ?? "";
    }
  }
  return out;
}

function isSafeHref(rawHref: string): boolean {
  const decoded = decodeHtmlEntitiesForUrlCheck(rawHref);
  // Strip ASCII control characters and whitespace that browsers ignore inside URL schemes.
  const normalized = stripControlAndWhitespace(decoded).toLowerCase();
  if (normalized.length === 0) return false;
  if (normalized.startsWith("https://") || normalized.startsWith("http://")) {
    return true;
  }
  if (normalized.startsWith("mailto:")) {
    return true;
  }
  if (normalized.startsWith("/") && !normalized.startsWith("//")) {
    return true;
  }
  if (normalized.startsWith("#")) {
    return true;
  }
  return false;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Pure TypeScript allowlist HTML sanitizer for richtext fields.
 * Strips dangerous tags, comments, event handlers, and unsafe URL schemes,
 * and enforces rel="noopener noreferrer" target="_blank" on links.
 */
export function sanitizeRichTextHtml(input: string): string {
  if (typeof input !== "string" || input.length === 0) {
    return "";
  }

  let html = input.replace(/<!--[\s\S]*?-->/g, "");

  // Loop until stable so nested patterns like <scr<script>ipt> cannot survive.
  let previous: string;
  do {
    previous = html;
    for (const tag of DANGEROUS_CONTAINER_TAGS) {
      const blockRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi");
      html = html.replace(blockRe, "");
      const openRe = new RegExp(`<${tag}\\b[^>]*>?`, "gi");
      html = html.replace(openRe, "");
    }
  } while (html !== previous);

  html = html.replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g,
    (_full, slash: string, rawTag: string, attrs: string) => {
      const tag = rawTag.toLowerCase();
      if (!ALLOWED_RICHTEXT_TAGS.has(tag)) {
        return "";
      }
      if (slash === "/") {
        return tag === "br" ? "" : `</${tag}>`;
      }
      if (tag === "br") {
        return "<br>";
      }
      if (tag === "a") {
        const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs);
        const rawHref = hrefMatch
          ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "").trim()
          : "";
        if (rawHref.length > 0 && isSafeHref(rawHref)) {
          return `<a href="${escapeHtmlAttr(rawHref)}" rel="noopener noreferrer" target="_blank">`;
        }
        return `<a rel="noopener noreferrer" target="_blank">`;
      }
      return `<${tag}>`;
    },
  );

  return html.trim();
}
