import {
  buildPrintDocumentHtml,
  type FieldDto,
  type PrintDirection,
  type PrintOrientation,
  type PrintPaperSize,
} from "@erp/shared";

export interface PrintPlaceholderChip {
  label: string;
  token: string;
}

export function buildPrintTemplateChips(fields: readonly FieldDto[]): PrintPlaceholderChip[] {
  const chips: PrintPlaceholderChip[] = [
    { label: "company.name", token: "{{company.name}}" },
    { label: "company.code", token: "{{company.code}}" },
  ];
  for (const field of fields) {
    chips.push({
      label: `record.${field.apiName}`,
      token: `{{record.${field.apiName}}}`,
    });
  }
  return chips;
}

export function buildStarterPrintHtml(modelLabel: string, fields: readonly FieldDto[]): string {
  const rows = fields
    .slice(0, 6)
    .map((field) => `    <tr><th>${field.label}</th><td>{{record.${field.apiName}}}</td></tr>`)
    .join("\n");

  return `<div class="print-doc">
  <header class="print-header">
    <h1>{{company.name}}</h1>
    <p>${modelLabel}</p>
  </header>
  <table>
    <tbody>
${rows || "    <tr><th>ID</th><td>{{record.id}}</td></tr>"}
    </tbody>
  </table>
</div>`;
}

export function buildSamplePrintContext(
  modelLabel: string,
  fields: readonly FieldDto[],
  lang: "en" | "ar" = "en",
): Record<string, unknown> {
  const record: Record<string, unknown> = {
    id: "00000000-0000-4000-8000-000000000001",
  };
  for (const field of fields) {
    if (field.type === "one_to_many") {
      record[field.apiName] = [
        {
          id: "00000000-0000-4000-8000-000000000101",
          name: lang === "ar" ? "بند تجريبي 1" : "Sample Item 1",
          label: lang === "ar" ? "بند تجريبي 1" : "Sample Item 1",
          description: lang === "ar" ? "وصف البند الأول" : "Consulting Service",
          quantity: 2,
          qty: 2,
          unit_price: "500.00",
          price: "500.00",
          subtotal: "1000.00",
          total: "1000.00",
          amount: "1000.00",
        },
        {
          id: "00000000-0000-4000-8000-000000000102",
          name: lang === "ar" ? "بند تجريبي 2" : "Sample Item 2",
          label: lang === "ar" ? "بند تجريبي 2" : "Sample Item 2",
          description: lang === "ar" ? "وصف البند الثاني" : "Support Package",
          quantity: 1,
          qty: 1,
          unit_price: "250.00",
          price: "250.00",
          subtotal: "250.00",
          total: "250.00",
          amount: "250.00",
        },
      ];
    } else if (field.type === "number" || field.type === "decimal") {
      record[field.apiName] = "1250.00";
    } else if (field.type === "boolean") {
      record[field.apiName] = true;
    } else if (field.type === "date" || field.type === "datetime") {
      record[field.apiName] = "2026-12-01";
    } else {
      record[field.apiName] = lang === "ar" ? `نموذج ${field.label}` : `Sample ${field.label}`;
    }
  }
  return {
    record,
    company: {
      id: "00000000-0000-4000-8000-000000000099",
      code: "MAIN",
      name: lang === "ar" ? "شركة النيل للتجارة" : "Nile Trading LLC",
    },
    model: { apiName: "preview", label: modelLabel },
    app: { apiName: "app", label: "App" },
    lang,
  };
}

export function buildLivePreviewHtml(params: {
  title: string;
  htmlBody: string;
  css: string;
  headerHtml?: string;
  footerHtml?: string;
  showPageNumbers?: boolean;
  paperSize: PrintPaperSize;
  orientation: PrintOrientation;
  direction: PrintDirection;
  lang: "en" | "ar";
  fields: readonly FieldDto[];
}): string {
  try {
    const context = buildSamplePrintContext(params.title, params.fields, params.lang);
    const previewHeader = (params.headerHtml ?? "").trim();
    const previewFooter = (params.footerHtml ?? "").trim();
    const pageHint = params.showPageNumbers
      ? params.lang === "ar"
        ? `<span style="margin-inline-start:auto;">صفحة 1 من 1</span>`
        : `<span style="margin-inline-start:auto;">Page 1 of 1</span>`
      : "";
    const wrappedBody = [
      previewHeader.length > 0
        ? `<div style="border-bottom:1px solid #e5e7eb;padding-bottom:6px;margin-bottom:10px;font-size:11px;color:#4b5563;">${previewHeader}</div>`
        : "",
      params.htmlBody,
      previewFooter.length > 0 || pageHint.length > 0
        ? `<div style="display:flex;align-items:center;justify-content:space-between;border-top:1px solid #e5e7eb;padding-top:6px;margin-top:14px;font-size:11px;color:#4b5563;"><span>${previewFooter}</span>${pageHint}</div>`
        : "",
    ].join("\n");
    return buildPrintDocumentHtml({
      title: params.title || "Print Preview",
      htmlBody: wrappedBody,
      css: params.css,
      paperSize: params.paperSize,
      orientation: params.orientation,
      direction: params.direction,
      lang: params.lang,
      context,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Template syntax error";
    return `<!doctype html><html><body><pre style="color:#b91c1c;font-family:monospace;">${msg}</pre></body></html>`;
  }
}

export function sanitizePrintFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 120) : "document";
}
