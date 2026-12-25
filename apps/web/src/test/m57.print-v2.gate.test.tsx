import fs from "node:fs";
import path from "node:path";
import {
  encodeZatcaTlvBase64,
  generateCode128Svg,
  generateQrSvg,
  PRINT_BATCH_MAX_RECORDS,
  type CatalogModel,
  type PrintTemplateDto,
} from "@erp/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrintTemplateEditorDialog } from "@/features/builder/print/PrintTemplateEditorDialog";
import { BulkActionBar } from "@/features/records/BulkActionBar";
import { i18n } from "@/lib/i18n";

afterEach(() => {
  cleanup();
});

const SAMPLE_MODEL: CatalogModel = {
  apiName: "invoice",
  label: "Invoice",
  scope: "company",
  revision: 1,
  fields: [
    {
      apiName: "number",
      label: "Number",
      type: "text",
      required: true,
      unique: false,
      position: 0,
      config: {},
    },
  ],
  permissions: { read: true, create: true, update: true, delete: true },
  printTemplates: [
    { name: "std_invoice", label: "Standard Invoice" },
    { name: "compact_receipt", label: "Compact Receipt" },
  ],
};

describe("M57 Print Engine v2 Web Gate (V279–V282)", () => {
  it("V279: PrintTemplateEditorDialog edits headerHtml, footerHtml, showPageNumbers, and inserts snippets", () => {
    const onSubmit = vi.fn();
    const initialTemplate: PrintTemplateDto = {
      id: "pt-1",
      appId: "app-1",
      modelId: "mod-inv",
      name: "std_invoice",
      label: "Standard Invoice",
      paperSize: "A4",
      orientation: "portrait",
      direction: "auto",
      htmlBody: "<p>{{record.number}}</p>",
      css: "",
      headerHtml: "<span>Header</span>",
      footerHtml: "<span>Footer</span>",
      showPageNumbers: false,
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-12-25T00:00:00Z",
      updatedAt: "2026-12-25T00:00:00Z",
    };

    render(
      <I18nextProvider i18n={i18n}>
        <PrintTemplateEditorDialog
          open={true}
          onOpenChange={vi.fn()}
          modelLabel="Invoice"
          fields={[]}
          initialTemplate={initialTemplate}
          isSubmitting={false}
          errorMessage={null}
          onSubmit={onSubmit}
        />
      </I18nextProvider>,
    );

    fireEvent.click(screen.getByTestId("print-snippet-qr"));
    fireEvent.change(screen.getByTestId("pt-header-html-input"), {
      target: { value: "<b>{{company.name}}</b>" },
    });
    fireEvent.change(screen.getByTestId("pt-footer-html-input"), {
      target: { value: "<i>Confidential</i>" },
    });
    fireEvent.click(screen.getByTestId("print-show-page-numbers"));
    fireEvent.click(screen.getByTestId("pt-save-btn"));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    const submitted = onSubmit.mock.calls[0]?.[0] as {
      htmlBody: string;
      headerHtml: string;
      footerHtml: string;
      showPageNumbers: boolean;
    };
    expect(submitted.htmlBody).toContain("{{qr record.id}}");
    expect(submitted.headerHtml).toBe("<b>{{company.name}}</b>");
    expect(submitted.footerHtml).toBe("<i>Confidential</i>");
    expect(submitted.showPageNumbers).toBe(true);
  });

  it("V280: BulkActionBar renders bulk-print-btn, calls onBulkPrint, and disables when > 50 selected", () => {
    const onBulkPrint = vi.fn();
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <BulkActionBar
          model={SAMPLE_MODEL}
          selectedIds={["id-1", "id-2"]}
          isBusy={false}
          bulkError={null}
          onDismissError={vi.fn()}
          onClearSelection={vi.fn()}
          onOpenBulkEdit={vi.fn()}
          onBulkArchive={vi.fn()}
          onBulkRestore={vi.fn()}
          onBulkDelete={vi.fn()}
          onBulkPrint={onBulkPrint}
        />
      </I18nextProvider>,
    );

    fireEvent.change(screen.getByTestId("bulk-print-template-select"), {
      target: { value: "compact_receipt" },
    });
    fireEvent.click(screen.getByTestId("bulk-print-btn"));
    expect(onBulkPrint).toHaveBeenCalledWith("compact_receipt");

    const overLimitIds = Array.from({ length: PRINT_BATCH_MAX_RECORDS + 1 }, (_, i) => `id-${i}`);
    rerender(
      <I18nextProvider i18n={i18n}>
        <BulkActionBar
          model={SAMPLE_MODEL}
          selectedIds={overLimitIds}
          isBusy={false}
          bulkError={null}
          onDismissError={vi.fn()}
          onClearSelection={vi.fn()}
          onOpenBulkEdit={vi.fn()}
          onBulkArchive={vi.fn()}
          onBulkRestore={vi.fn()}
          onBulkDelete={vi.fn()}
          onBulkPrint={onBulkPrint}
        />
      </I18nextProvider>,
    );
    expect(screen.getByTestId("bulk-print-btn")).toBeDisabled();
  });

  it("V281: Pure-TS QR, Code128, and ZATCA TLV helpers generate valid outputs", () => {
    const tlv = encodeZatcaTlvBase64({
      sellerName: "Moon Co",
      vatNumber: "310123456700003",
      timestamp: "2026-12-25T15:00:00Z",
      totalWithVat: "230.00",
      vatTotal: "30.00",
    });
    expect(tlv.length).toBeGreaterThan(20);
    expect(generateQrSvg(tlv)).toContain("<svg ");
    expect(generateCode128Svg("SKU-12345")).toContain("<rect ");
    expect(generateQrSvg("")).toBe("");
    expect(generateCode128Svg("")).toBe("");
  });

  it("V282: 100% EN/AR i18n parity for M57 keys and logical Tailwind utilities only", () => {
    const en = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "src/lib/i18n/en.json"), "utf8"),
    ) as {
      builder: { printTemplates: Record<string, unknown> };
      bulk: Record<string, unknown>;
    };
    const ar = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "src/lib/i18n/ar.json"), "utf8"),
    ) as {
      builder: { printTemplates: Record<string, unknown> };
      bulk: Record<string, unknown>;
    };

    const requiredPtKeys = [
      "snippetsLabel",
      "snippetO2m",
      "snippetQr",
      "snippetBarcode",
      "snippetZatca",
      "snippetMoney",
      "headerHtmlLabel",
      "footerHtmlLabel",
      "showPageNumbersLabel",
    ];
    for (const k of requiredPtKeys) {
      expect(en.builder.printTemplates[k]).toBeTruthy();
      expect(ar.builder.printTemplates[k]).toBeTruthy();
    }

    const requiredBulkKeys = [
      "printPdf",
      "printing",
      "printTemplateLabel",
      "printLimitExceeded",
      "printSuccess",
    ];
    for (const k of requiredBulkKeys) {
      expect(en.bulk[k]).toBeTruthy();
      expect(ar.bulk[k]).toBeTruthy();
    }

    const physicalRe = /\b(?:ml|mr|pl|pr|left|right)-\d|\btext-(?:left|right)\b/;
    for (const rel of [
      "src/features/builder/print/PrintTemplateEditorDialog.tsx",
      "src/features/records/BulkActionBar.tsx",
    ]) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      expect(physicalRe.test(content)).toBe(false);
    }
  });
});
