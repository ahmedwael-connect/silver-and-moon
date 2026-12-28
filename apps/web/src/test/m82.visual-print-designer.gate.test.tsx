import {
  buildPrintDesignPreset,
  type FieldDto,
  type PrintDesignDocument,
  type PrintTemplateDto,
} from "@erp/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState, type ReactElement } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrintTemplateEditorDialog } from "@/features/builder/print/PrintTemplateEditorDialog";
import { buildSamplePrintContext } from "@/features/builder/print/print-helpers";
import { VisualPrintDesigner } from "@/features/builder/print/VisualPrintDesigner";
import * as dataApi from "@/lib/api/data";
import * as printApi from "@/lib/api/print-templates";
import { i18n } from "@/lib/i18n";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.restoreAllMocks();
  void i18n.changeLanguage("en");
});

const SAMPLE_FIELDS: FieldDto[] = [
  {
    id: "f1",
    modelId: "m1",
    apiName: "invoice_number",
    label: "Invoice Number",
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
    config: {},
    position: 1,
    status: "active",
    physicalColumn: "col_2",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "f3",
    modelId: "m1",
    apiName: "tax_amount",
    label: "Tax",
    type: "decimal",
    required: false,
    unique: false,
    config: {},
    position: 2,
    status: "active",
    physicalColumn: "col_3",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "f4",
    modelId: "m1",
    apiName: "lines",
    label: "Lines",
    type: "one_to_many",
    required: false,
    unique: false,
    config: {},
    position: 3,
    status: "active",
    physicalColumn: "col_4",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "f5",
    modelId: "m1",
    apiName: "issued_at",
    label: "Issued At",
    type: "date",
    required: false,
    unique: false,
    config: {},
    position: 4,
    status: "active",
    physicalColumn: "col_5",
    createdAt: "2026-12-01T00:00:00.000Z",
  },
];

function StatefulDesigner({
  initial,
  modelId,
  appApiName,
  modelApiName,
  childFieldsByRelation,
}: {
  initial: PrintDesignDocument;
  modelId?: string;
  appApiName?: string;
  modelApiName?: string;
  childFieldsByRelation?: Record<string, { apiName: string; label: string; type: string }[]>;
}): ReactElement {
  const [design, setDesign] = useState<PrintDesignDocument>(initial);
  const [lang, setLang] = useState<"en" | "ar">("en");
  return (
    <I18nextProvider i18n={i18n}>
      <VisualPrintDesigner
        design={design}
        onChange={setDesign}
        {...(modelId ? { modelId } : {})}
        modelLabel="Invoice"
        fields={SAMPLE_FIELDS}
        {...(appApiName ? { appApiName } : {})}
        {...(modelApiName ? { modelApiName } : {})}
        companyId="comp-1"
        {...(childFieldsByRelation ? { childFieldsByRelation } : {})}
        paperSize="A4"
        orientation="portrait"
        direction="auto"
        title="Tax Invoice"
        previewLang={lang}
        onPreviewLangChange={setLang}
      />
      <pre data-testid="debug-design-json">{JSON.stringify(design)}</pre>
    </I18nextProvider>
  );
}

describe("M82 Visual Print Designer Web Gate (V340–V343)", () => {
  it("V340: applies 1-click presets, adds/reorders/removes blocks, and updates accent/theme controls", () => {
    const initial = buildPrintDesignPreset("blank", "Invoice", [
      { apiName: "invoice_number", label: "Invoice Number", type: "text" },
      { apiName: "total", label: "Total", type: "currency" },
      { apiName: "lines", label: "Lines", type: "one_to_many" },
    ]);

    render(<StatefulDesigner initial={initial} />);

    // Apply tax_invoice preset
    fireEvent.click(screen.getByTestId("pd-preset-tax_invoice"));
    let parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    const presetCount = parsed.blocks.length;
    expect(presetCount).toBeGreaterThanOrEqual(5);
    expect(parsed.blocks.some((b) => b.type === "line_items_table")).toBe(true);

    // Add a divider block
    fireEvent.click(screen.getByTestId("pd-add-divider"));
    parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    expect(parsed.blocks.length).toBe(presetCount + 1);
    expect(parsed.blocks[parsed.blocks.length - 1]?.type).toBe("divider");

    // Move the new divider block up one position
    const lastIdx = parsed.blocks.length - 1;
    fireEvent.click(screen.getByTestId(`pd-move-up-${lastIdx}`));
    parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    expect(parsed.blocks[lastIdx - 1]?.type).toBe("divider");

    // Remove it
    fireEvent.click(screen.getByTestId(`pd-delete-${lastIdx - 1}`));
    parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    expect(parsed.blocks.length).toBe(presetCount);

    // Update theme controls
    fireEvent.change(screen.getByTestId("pd-theme-accent-hex"), {
      target: { value: "#0f766e" },
    });
    fireEvent.change(screen.getByTestId("pd-theme-font-scale"), {
      target: { value: "lg" },
    });
    fireEvent.change(screen.getByTestId("pd-theme-table-header"), {
      target: { value: "solid" },
    });
    parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    expect(parsed.theme).toEqual({
      accentColor: "#0f766e",
      fontScale: "lg",
      tableHeaderStyle: "solid",
    });

    // Live preview reflects updated accent color
    const iframe = screen.getByTestId("pt-live-preview-iframe");
    expect(iframe.getAttribute("srcdoc")).toContain("#0f766e");
  });

  it("V341: PrintTemplateEditorDialog switches between Visual and Code modes and respects designJson vs legacy HTML", () => {
    const onSubmit = vi.fn();
    const design = buildPrintDesignPreset("blank", "Invoice", []);
    const designTemplate: PrintTemplateDto = {
      id: "pt-visual",
      appId: "app-1",
      modelId: "m1",
      name: "visual_invoice",
      label: "Visual Invoice",
      paperSize: "A4",
      orientation: "portrait",
      direction: "auto",
      htmlBody: "<div>compiled</div>",
      css: "",
      headerHtml: "",
      footerHtml: "",
      showPageNumbers: false,
      designJson: design,
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-12-28T00:00:00Z",
      updatedAt: "2026-12-28T00:00:00Z",
    };

    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <PrintTemplateEditorDialog
          open={true}
          onOpenChange={vi.fn()}
          modelId="m1"
          modelLabel="Invoice"
          fields={SAMPLE_FIELDS}
          initialTemplate={designTemplate}
          isSubmitting={false}
          errorMessage={null}
          onSubmit={onSubmit}
        />
      </I18nextProvider>,
    );

    // Re-opens designJson template in Visual mode
    expect(screen.getByTestId("visual-print-designer")).toBeInTheDocument();

    // Switch to Code mode and edit HTML manually -> detaches designJson
    fireEvent.click(screen.getByTestId("pt-mode-code"));
    expect(screen.getByTestId("pt-html-input")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("pt-html-input"), {
      target: { value: "<div>{{record.invoice_number}}</div>" },
    });
    expect(screen.getByTestId("pt-detached-banner")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pt-save-btn"));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        designJson: null,
        htmlBody: "<div>{{record.invoice_number}}</div>",
      }),
    );

    // Legacy raw-HTML template opens in Code mode
    const legacyTemplate: PrintTemplateDto = {
      ...designTemplate,
      id: "pt-legacy",
      name: "legacy_invoice",
      designJson: null,
      htmlBody: "<p>Legacy</p>",
    };
    rerender(
      <I18nextProvider i18n={i18n}>
        <PrintTemplateEditorDialog
          open={true}
          onOpenChange={vi.fn()}
          modelId="m1"
          modelLabel="Invoice"
          fields={SAMPLE_FIELDS}
          initialTemplate={legacyTemplate}
          isSubmitting={false}
          errorMessage={null}
          onSubmit={onSubmit}
        />
      </I18nextProvider>,
    );
    expect(screen.getByTestId("pt-html-input")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pt-mode-visual"));
    expect(screen.getByTestId("pt-visual-empty-legacy")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("pd-legacy-preset-order_document"));
    expect(screen.getByTestId("visual-print-designer")).toBeInTheDocument();
  });

  it("V342: edits line_items_table O2M columns, totals_box rows, and code_block (qr/barcode/zatcaQr) and compiles sample O2M preview", () => {
    const sampleCtx = buildSamplePrintContext("Invoice", SAMPLE_FIELDS, "en");
    const sampleRecord = sampleCtx["record"] as Record<string, unknown>;
    expect(Array.isArray(sampleRecord["lines"])).toBe(true);
    expect((sampleRecord["lines"] as unknown[]).length).toBe(2);

    const initial: PrintDesignDocument = {
      version: 1,
      theme: { accentColor: "#1e40af", fontScale: "md", tableHeaderStyle: "tinted" },
      blocks: [
        {
          id: "blk_lines",
          type: "line_items_table",
          title: "Items",
          relationField: "lines",
          showRowIndex: true,
          columns: [
            { label: "Item", fieldApiName: "description", align: "start", format: "plain" },
          ],
        },
        {
          id: "blk_totals",
          type: "totals_box",
          rows: [{ label: "Total", fieldApiName: "total", format: "money", currency: "SAR" }],
        },
        {
          id: "blk_code",
          type: "code_block",
          kind: "qr",
          label: "Verify",
          valueField: "invoice_number",
          align: "start",
        },
      ],
    };

    render(
      <StatefulDesigner
        initial={initial}
        childFieldsByRelation={{
          lines: [
            { apiName: "description", label: "Description", type: "text" },
            { apiName: "qty", label: "Quantity", type: "integer" },
            { apiName: "subtotal", label: "Subtotal", type: "currency" },
          ],
        }}
      />,
    );

    // Edit line_items_table column & add a second column
    fireEvent.click(screen.getByTestId("pd-line-items-add-col"));
    fireEvent.change(screen.getByTestId("pd-line-col-label-1"), {
      target: { value: "Qty" },
    });
    fireEvent.change(screen.getByTestId("pd-line-col-field-1"), {
      target: { value: "qty" },
    });

    // Live preview renders sample O2M rows
    let srcDoc = screen.getByTestId("pt-live-preview-iframe").getAttribute("srcdoc") ?? "";
    expect(srcDoc).toContain("Consulting Service");
    expect(srcDoc).toContain("Support Package");

    // Edit totals_box
    fireEvent.click(screen.getByTestId("pd-select-1"));
    fireEvent.click(screen.getByTestId("pd-totals-add-row"));
    fireEvent.change(screen.getByTestId("pd-total-row-label-1"), {
      target: { value: "VAT" },
    });
    fireEvent.change(screen.getByTestId("pd-total-row-field-1"), {
      target: { value: "tax_amount" },
    });
    srcDoc = screen.getByTestId("pt-live-preview-iframe").getAttribute("srcdoc") ?? "";
    expect(srcDoc).toContain("VAT");

    // Edit code_block to zatcaQr
    fireEvent.click(screen.getByTestId("pd-select-2"));
    fireEvent.change(screen.getByTestId("pd-code-kind-select"), {
      target: { value: "zatcaQr" },
    });
    fireEvent.change(screen.getByTestId("pd-code-vat-number"), {
      target: { value: "300000000000003" },
    });
    const parsed = JSON.parse(
      screen.getByTestId("debug-design-json").textContent ?? "{}",
    ) as PrintDesignDocument;
    const codeBlk = parsed.blocks[2];
    expect(codeBlk?.type).toBe("code_block");
    if (codeBlk?.type === "code_block") {
      expect(codeBlk.kind).toBe("zatcaQr");
      expect(codeBlk.vatNumber).toBe("300000000000003");
    }
  });

  it("V343: real-record preview picker invokes POST /meta/print-templates/preview and falls back cleanly on error", async () => {
    const listSpy = vi.spyOn(dataApi, "fetchRecordList").mockResolvedValue({
      data: [{ id: "rec-real-1", name: "INV-2026-001", total: "999.00" }],
      page: { limit: 20, offset: 0, hasMore: false },
    });
    const previewSpy = vi
      .spyOn(printApi, "previewPrintTemplate")
      .mockResolvedValueOnce({
        html: "<!doctype html><html><body><h1>REAL-INV-2026-001</h1></body></html>",
      })
      .mockRejectedValueOnce(new Error("Preview endpoint unavailable"));

    const initial = buildPrintDesignPreset("blank", "Invoice", []);
    render(
      <StatefulDesigner
        initial={initial}
        modelId="m1"
        appApiName="billing"
        modelApiName="invoice"
      />,
    );

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalled();
      expect(screen.getByTestId("pd-preview-source-select").textContent).toContain("INV-2026-001");
    });

    // Pick real record -> invokes POST /meta/print-templates/preview
    fireEvent.change(screen.getByTestId("pd-preview-source-select"), {
      target: { value: "rec-real-1" },
    });
    await waitFor(() => {
      expect(previewSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          modelId: "m1",
          recordId: "rec-real-1",
          lang: "en",
        }),
        "comp-1",
        expect.any(AbortSignal),
      );
      expect(screen.getByTestId("pt-live-preview-iframe").getAttribute("srcdoc")).toContain(
        "REAL-INV-2026-001",
      );
    });

    // Switch preview lang to trigger re-fetch that rejects -> falls back cleanly to sample data
    fireEvent.click(screen.getByTestId("pt-preview-lang-ar"));
    await waitFor(() => {
      expect(screen.getByTestId("pd-preview-fallback-notice")).toBeInTheDocument();
      expect(screen.getByTestId("pt-live-preview-iframe").getAttribute("srcdoc")).toContain(
        "شركة النيل للتجارة",
      );
    });
  });
});
