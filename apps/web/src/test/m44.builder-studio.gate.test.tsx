import { fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BUILDER_SPLIT_MAX,
  BUILDER_SPLIT_MIN,
  BUILDER_SPLIT_STORAGE_KEY,
  BuilderSplitStudio,
  clampSplitRatio,
} from "@/features/builder/BuilderSplitStudio";
import { createEmptyDraftField } from "@/features/builder/draft";
import {
  duplicateDraftField,
  FIELD_PRESETS,
  instantiateFieldPreset,
} from "@/features/builder/field-presets";
import { FieldPresetsDialog } from "@/features/builder/FieldPresetsDialog";
import {
  type LivePreviewField,
  ModelLivePreviewPane,
} from "@/features/builder/ModelLivePreviewPane";
import { i18n } from "@/lib/i18n";
import arJson from "@/lib/i18n/ar.json";
import enJson from "@/lib/i18n/en.json";

function renderWithI18n(ui: React.ReactElement): ReturnType<typeof render> {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
}

function collectLeafKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return [prefix];
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    keys.push(...collectLeafKeys(v, next));
  }
  return keys;
}

describe("M44 Split-Screen Builder Studio, Field Presets & Quick-Duplicate (V233–V236)", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await i18n.changeLanguage("en");
  });

  it("V233: BuilderSplitStudio renders 2 panes, toggles preview, clamps & persists split ratio", () => {
    expect(clampSplitRatio(20)).toBe(BUILDER_SPLIT_MIN);
    expect(clampSplitRatio(90)).toBe(BUILDER_SPLIT_MAX);
    expect(clampSplitRatio(0.65)).toBe(65);
    expect(clampSplitRatio(62.4)).toBe(62.4);

    window.localStorage.setItem(BUILDER_SPLIT_STORAGE_KEY, "64");

    renderWithI18n(
      <BuilderSplitStudio
        editor={<div data-testid="mock-editor">Editor Body</div>}
        preview={<div data-testid="mock-preview">Preview Body</div>}
      />,
    );

    const editorPane = screen.getByTestId("split-studio-editor-pane");
    const previewPane = screen.getByTestId("split-studio-preview-pane");
    const divider = screen.getByTestId("split-studio-divider");

    expect(editorPane).toBeInTheDocument();
    expect(previewPane).toBeInTheDocument();
    expect(divider).toHaveAttribute("aria-valuenow", "64");

    // Keyboard resize persists to localStorage
    fireEvent.keyDown(divider, { key: "ArrowRight" });
    expect(divider).toHaveAttribute("aria-valuenow", "66");
    expect(window.localStorage.getItem(BUILDER_SPLIT_STORAGE_KEY)).toBe("66");

    // Jump to min/max
    fireEvent.keyDown(divider, { key: "Home" });
    expect(window.localStorage.getItem(BUILDER_SPLIT_STORAGE_KEY)).toBe(String(BUILDER_SPLIT_MIN));
    fireEvent.keyDown(divider, { key: "End" });
    expect(window.localStorage.getItem(BUILDER_SPLIT_STORAGE_KEY)).toBe(String(BUILDER_SPLIT_MAX));

    // Toggle preview pane off and back on
    const toggleBtn = screen.getByTestId("toggle-preview-pane-btn");
    fireEvent.click(toggleBtn);
    expect(screen.queryByTestId("split-studio-preview-pane")).not.toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("split-studio-preview-pane")).toBeInTheDocument();
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("V234: ModelLivePreviewPane switches Form/List/Sandbox modes, renders fieldSpans, sequence badges & live displayTemplate", () => {
    const seqField = {
      ...createEmptyDraftField("f_seq", "text"),
      label: "Invoice No",
      apiName: "invoice_no",
      sequenceId: "seq-123",
      sequenceReadonly: true,
    };
    const totalField = {
      ...createEmptyDraftField("f_total", "decimal"),
      label: "Grand Total",
      apiName: "grand_total",
      widget: "currency" as const,
      currencyCode: "USD",
    };
    const statusField = {
      ...createEmptyDraftField("f_status", "select"),
      label: "Status",
      apiName: "status",
      widget: "pills" as const,
      selectOptions: [
        { value: "draft", label: "Draft", color: "secondary" as const },
        { value: "paid", label: "Paid", color: "success" as const },
      ],
    };

    const previewFields: LivePreviewField[] = [
      { id: "f_seq", field: seqField },
      { id: "f_total", field: totalField },
      { id: "f_status", field: statusField },
    ];

    renderWithI18n(
      <ModelLivePreviewPane
        modelLabel="Invoices"
        modelApiName="invoices"
        fields={previewFields}
        formLayout={{
          headerFieldIds: ["f_seq"],
          sections: [
            {
              id: "sec_1",
              title: "Summary",
              fieldIds: ["f_total", "f_status"],
            },
          ],
          tabs: [],
          fieldSpans: {
            f_total: 2,
            f_status: 1,
          },
        }}
        displayTemplate="{invoice_no} — {status}"
      />,
    );

    // Form mode default: sequence readonly badge, fieldSpans, displayTemplate
    expect(screen.getByTestId("preview-seq-readonly-invoice_no")).toBeInTheDocument();
    expect(screen.getByTestId("preview-field-grand_total")).toHaveAttribute("data-span", "2");
    expect(screen.getByTestId("preview-field-status")).toHaveAttribute("data-span", "1");
    expect(screen.getByTestId("preview-display-title")).toHaveTextContent("SEQ-2026-0001");

    // Switch to List Table mode
    fireEvent.click(screen.getByTestId("preview-mode-list"));
    expect(screen.getByText("Sample records preview")).toBeInTheDocument();
    expect(screen.getByText("$ 1250.00")).toBeInTheDocument();
    expect(screen.getAllByText("Draft").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Paid")).toBeInTheDocument();

    // Switch to Sandbox mode and edit local-only mock value
    fireEvent.click(screen.getByTestId("preview-mode-sandbox"));
    const paidPill = screen.getByRole("button", { name: "Paid" });
    fireEvent.click(paidPill);
    expect(screen.getByTestId("sandbox-display-title")).toHaveTextContent("paid");
  });

  it("V235: All 4 Field Preset blocks generate unique conflict-safe fields + duplicateDraftField clones cleanly", () => {
    expect(FIELD_PRESETS.map((p) => p.id)).toEqual([
      "address_block",
      "money_tax_total",
      "status_owner_due",
      "notes_attachment",
    ]);

    const address = instantiateFieldPreset("address_block", ["street", "street_2", "city"]);
    expect(address.map((f) => f.apiName)).toEqual([
      "street_3",
      "city_2",
      "state",
      "postal_code",
      "country",
    ]);

    const money = instantiateFieldPreset("money_tax_total", []);
    expect(money.map((f) => [f.apiName, f.type, f.widget])).toEqual([
      ["subtotal", "decimal", "currency"],
      ["tax_rate", "decimal", "percentage"],
      ["tax_amount", "decimal", "currency"],
      ["total", "decimal", "currency"],
    ]);

    const statusBlock = instantiateFieldPreset("status_owner_due", []);
    expect(statusBlock.map((f) => f.apiName)).toEqual(["status", "owner_name", "due_date"]);
    expect(statusBlock[0]?.selectOptions.length).toBeGreaterThanOrEqual(3);
    expect(statusBlock[0]?.widget).toBe("pills");

    const notesBlock = instantiateFieldPreset("notes_attachment", []);
    expect(notesBlock.map((f) => [f.apiName, f.type, f.widget])).toEqual([
      ["notes", "text", "textarea"],
      ["attachment", "file", undefined],
    ]);

    // Duplicate helper creates <apiName>_copy and deduplicates collisions
    const orig = {
      ...createEmptyDraftField("orig_1", "select"),
      label: "Priority",
      apiName: "priority",
      unique: true,
      required: true,
      selectOptions: [{ value: "high", label: "High", color: "destructive" as const }],
    };
    const dup1 = duplicateDraftField(orig, ["priority"]);
    expect(dup1.apiName).toBe("priority_copy");
    expect(dup1.label).toBe("Priority (Copy)");
    expect(dup1.required).toBe(true);
    expect(dup1.unique).toBe(false);
    expect(dup1.clientKey).not.toBe(orig.clientKey);
    expect(dup1.selectOptions).not.toBe(orig.selectOptions);

    const dup2 = duplicateDraftField(orig, ["priority", "priority_copy"]);
    expect(dup2.apiName).toBe("priority_copy_2");

    // FieldPresetsDialog preview & insert callback
    let insertedApiNames: string[] = [];
    renderWithI18n(
      <FieldPresetsDialog
        open={true}
        onOpenChange={() => undefined}
        existingApiNames={["street"]}
        onInsertFields={(fields) => {
          insertedApiNames = fields.map((f) => f.apiName);
        }}
      />,
    );
    expect(screen.getByTestId("preset-preview-panel")).toHaveTextContent("street_2");
    fireEvent.click(screen.getByTestId("insert-preset-address_block"));
    expect(insertedApiNames).toEqual(["street_2", "city", "state", "postal_code", "country"]);
  });

  it("V236: 100% EN/AR i18n parity for M44 presets & splitStudio keys", () => {
    const enPresets = collectLeafKeys(enJson.builder.presets, "builder.presets").sort();
    const arPresets = collectLeafKeys(arJson.builder.presets, "builder.presets").sort();
    expect(arPresets).toEqual(enPresets);

    const enStudio = collectLeafKeys(enJson.builder.splitStudio, "builder.splitStudio").sort();
    const arStudio = collectLeafKeys(arJson.builder.splitStudio, "builder.splitStudio").sort();
    expect(arStudio).toEqual(enStudio);
  });
});
