import {
  buildPrintDocumentHtml,
  ERROR_CODES,
  type FieldDto,
  PRINT_DOCUMENT_CSP,
  type PrintTemplateDto,
  renderPrintTemplate,
  stripDangerousHtml,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelPrintTemplatesCard } from "@/features/builder/print/ModelPrintTemplatesCard";
import {
  buildLivePreviewHtml,
  buildPrintTemplateChips,
  buildStarterPrintHtml,
  sanitizePrintFilename,
} from "@/features/builder/print/print-helpers";
import { RecordPrintMenu } from "@/features/records/RecordPrintMenu";
import * as printApi from "@/lib/api/print-templates";
import { i18n } from "@/lib/i18n";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

function collectPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{[^}]+\}\}/g);
  return matches ? [...matches].sort() : [];
}

function flattenKeys(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = v;
    } else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      Object.assign(out, flattenKeys(v as Record<string, unknown>, key));
    }
  }
  return out;
}

function renderWithProviders(ui: ReactElement): void {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nextProvider i18n={i18n}>
        <MemoryRouter>{ui}</MemoryRouter>
      </I18nextProvider>
    </QueryClientProvider>,
  );
}

const SAMPLE_FIELDS: FieldDto[] = [
  {
    id: "f1",
    modelId: "m1",
    apiName: "invoice_no",
    label: "Invoice No",
    type: "text",
    required: true,
    unique: true,
    config: {},
    position: 0,
    status: "active",
    physicalColumn: "col_1",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "f2",
    modelId: "m1",
    apiName: "total",
    label: "Total",
    type: "decimal",
    required: true,
    unique: false,
    config: { precision: 12, scale: 2 },
    position: 1,
    status: "active",
    physicalColumn: "col_2",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

const SAMPLE_TEMPLATE: PrintTemplateDto = {
  id: "pt-1",
  appId: "app-1",
  modelId: "m1",
  name: "standard_invoice",
  label: "Standard Invoice",
  paperSize: "A4",
  orientation: "portrait",
  direction: "auto",
  htmlBody: "<h1>{{record.invoice_no}}</h1>",
  css: "",
  headerHtml: "",
  footerHtml: "",
  showPageNumbers: false,
  enabled: true,
  revision: 1,
  createdBy: null,
  updatedBy: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

describe("M7.5g Print Templates Web Gate (V85-V88)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    void i18n.changeLanguage("en");
  });

  it("V85: renderPrintTemplate & buildPrintDocumentHtml contract parity + EN/AR i18n parity", () => {
    const rendered = renderPrintTemplate("<p>{{record.title}}</p>", {
      record: { title: "<b>XSS</b>" },
    });
    expect(rendered).toBe("<p>&lt;b&gt;XSS&lt;/b&gt;</p>");

    const sanitized = stripDangerousHtml(`<p onclick="x()">ok</p><script>bad()</script>`);
    expect(sanitized).toBe("<p>ok</p>");

    const rtlDoc = buildPrintDocumentHtml({
      title: "فاتورة",
      htmlBody: "<h1>{{company.name}}</h1>",
      direction: "auto",
      lang: "ar",
      context: { company: { name: "شركة النيل" } },
    });
    expect(rtlDoc).toContain('dir="rtl"');
    expect(rtlDoc).toContain(PRINT_DOCUMENT_CSP);

    const enFlat = flattenKeys(en as unknown as Record<string, unknown>);
    const arFlat = flattenKeys(ar as unknown as Record<string, unknown>);
    expect(Object.keys(enFlat).sort()).toEqual(Object.keys(arFlat).sort());

    for (const [key, enVal] of Object.entries(enFlat)) {
      if (key.startsWith("builder.printTemplates.") || key.startsWith("records.print.")) {
        expect(collectPlaceholders(arFlat[key] ?? "")).toEqual(collectPlaceholders(enVal));
      }
    }

    for (const code of ERROR_CODES) {
      expect(enFlat[`errors.${code}`]).toBeTruthy();
      expect(arFlat[`errors.${code}`]).toBeTruthy();
    }
  });

  it("V86: print-helpers generate starter HTML, chips, live preview, and sanitize filenames", () => {
    const chips = buildPrintTemplateChips(SAMPLE_FIELDS);
    expect(chips.map((c) => c.token)).toContain("{{company.name}}");
    expect(chips.map((c) => c.token)).toContain("{{record.invoice_no}}");

    const starter = buildStarterPrintHtml("Invoice", SAMPLE_FIELDS);
    expect(starter).toContain("{{company.name}}");
    expect(starter).toContain("{{record.invoice_no}}");

    const preview = buildLivePreviewHtml({
      title: "Invoice",
      htmlBody: "<h1>{{company.name}}</h1><p>{{record.invoice_no}}</p>",
      css: "",
      paperSize: "A4",
      orientation: "portrait",
      direction: "auto",
      lang: "ar",
      fields: SAMPLE_FIELDS,
    });
    expect(preview).toContain('dir="rtl"');
    expect(preview).toContain("شركة النيل للتجارة");

    expect(sanitizePrintFilename("invoice / #1?")).toBe("invoice-1");
    expect(sanitizePrintFilename("   ")).toBe("document");
  });

  it("V87: ModelPrintTemplatesCard & PrintTemplateEditorDialog list, preview iframe, and create", async () => {
    const listSpy = vi
      .spyOn(printApi, "listPrintTemplates")
      .mockResolvedValue({ data: [SAMPLE_TEMPLATE] });
    const createSpy = vi.spyOn(printApi, "createPrintTemplate").mockResolvedValue({
      ...SAMPLE_TEMPLATE,
      id: "pt-2",
      name: "arabic_receipt",
      label: "Arabic Receipt",
    });

    renderWithProviders(
      <ModelPrintTemplatesCard modelId="m1" modelLabel="Invoice" fields={SAMPLE_FIELDS} />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("print-template-row-standard_invoice")).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledWith("m1", expect.any(AbortSignal));

    const user = userEvent.setup();
    await user.click(screen.getByTestId("add-print-template-btn"));

    expect(screen.getByTestId("print-template-editor-dialog")).toBeInTheDocument();
    const iframe = screen.getByTestId("pt-live-preview-iframe");
    expect(iframe).toHaveAttribute("sandbox", "");
    expect(iframe.getAttribute("srcdoc")).toContain("<!doctype html>");

    await user.type(screen.getByTestId("pt-name-input"), "arabic_receipt");
    await user.type(screen.getByTestId("pt-label-input"), "Arabic Receipt");
    await user.click(screen.getByTestId("pt-mode-code"));
    await user.click(screen.getByTestId("pt-chip-record.total"));
    await user.click(screen.getByTestId("pt-save-btn"));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId: "m1",
          name: "arabic_receipt",
          label: "Arabic Receipt",
        }),
      );
    });
  });

  it("V88: RecordPrintMenu renders when templates exist, hides when empty, and triggers PDF/HTML", async () => {
    const emptyWrap = document.createElement("div");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RecordPrintMenu
            templates={[]}
            companyId="c1"
            appApiName="billing"
            modelApiName="invoice"
            recordId="rec-1"
          />
        </I18nextProvider>
      </QueryClientProvider>,
      { container: emptyWrap },
    );
    expect(emptyWrap.innerHTML).toBe("");

    const pdfSpy = vi.spyOn(printApi, "downloadRecordPdf").mockResolvedValue(undefined);
    const htmlSpy = vi
      .spyOn(printApi, "fetchRecordPrintHtml")
      .mockResolvedValue(
        '<!doctype html><html lang="en" dir="ltr"><body><p>INV-1</p></body></html>',
      );

    renderWithProviders(
      <RecordPrintMenu
        templates={[{ name: "standard_invoice", label: "Standard Invoice" }]}
        companyId="c1"
        appApiName="billing"
        modelApiName="invoice"
        recordId="rec-1"
      />,
    );

    const user = userEvent.setup();
    await user.click(screen.getByTestId("record-print-menu-btn"));
    await user.click(screen.getByTestId("print-download-pdf-standard_invoice"));

    await waitFor(() => {
      expect(pdfSpy).toHaveBeenCalledWith({
        companyId: "c1",
        app: "billing",
        model: "invoice",
        recordId: "rec-1",
        templateName: "standard_invoice",
        lang: "en",
      });
    });

    await user.click(screen.getByTestId("record-print-menu-btn"));
    await user.click(screen.getByTestId("print-preview-html-standard_invoice"));

    await waitFor(() => {
      expect(htmlSpy).toHaveBeenCalled();
      expect(screen.getByTestId("record-print-preview-dialog")).toBeInTheDocument();
    });
    const previewIframe = screen.getByTestId("record-print-preview-iframe");
    expect(previewIframe).toHaveAttribute("sandbox", "");
    expect(previewIframe.getAttribute("srcdoc")).toContain("INV-1");
  });
});
