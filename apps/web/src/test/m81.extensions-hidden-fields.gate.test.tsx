import type { CatalogField, CatalogModel, FieldDto, ModelExtensionDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppModelExtensionsCard } from "@/features/builder/AppModelExtensionsCard";
import { CreateWizardDialog } from "@/features/builder/automation/CreateWizardDialog";
import { ScriptTestPanel } from "@/features/builder/scripts/ScriptTestPanel";
import { VisualFormStudio } from "@/features/builder/VisualFormStudio";
import { resolveFormLayout } from "@/features/records/form-layout-helpers";
import { ApiError } from "@/lib/errors";
import { i18n } from "@/lib/i18n";

const listAppExtensionsMock = vi.fn();
const createAppExtensionMock = vi.fn();
const updateAppExtensionMock = vi.fn();
const deleteAppExtensionMock = vi.fn();
const createWizardMock = vi.fn();
const listScriptsMock = vi.fn();
const dryRunScriptMock = vi.fn();

vi.mock("@/lib/api/model-extensions", () => ({
  listAppExtensions: (...args: unknown[]) => listAppExtensionsMock(...args),
  createAppExtension: (...args: unknown[]) => createAppExtensionMock(...args),
  updateAppExtension: (...args: unknown[]) => updateAppExtensionMock(...args),
  deleteAppExtension: (...args: unknown[]) => deleteAppExtensionMock(...args),
}));

vi.mock("@/lib/api/catalog", () => ({
  clearCatalogEtagCache: vi.fn(),
}));

vi.mock("@/lib/api/wizards", () => ({
  createWizard: (...args: unknown[]) => createWizardMock(...args),
}));

vi.mock("@/lib/api/scripts", () => ({
  listScripts: (...args: unknown[]) => listScriptsMock(...args),
  dryRunScript: (...args: unknown[]) => dryRunScriptMock(...args),
}));

vi.mock("@/lib/api/data", () => ({
  fetchRecordList: vi.fn().mockResolvedValue({ data: [], nextOffset: null }),
}));

function makeCatalogField(overrides: Partial<CatalogField> & { apiName: string }): CatalogField {
  return {
    label: overrides.apiName,
    type: "text",
    required: false,
    unique: false,
    config: {},
    position: 0,
    ...overrides,
  };
}

function makeCatalogModel(overrides: Partial<CatalogModel> = {}): CatalogModel {
  return {
    apiName: "product",
    label: "Product",
    scope: "company",
    revision: 1,
    permissions: { read: true, create: true, update: true, delete: true },
    fields: [
      makeCatalogField({ apiName: "name", label: "Name", position: 0 }),
      makeCatalogField({ apiName: "sku", label: "SKU", position: 1 }),
      makeCatalogField({ apiName: "purchase_ok", label: "Can Purchase", position: 2 }),
      makeCatalogField({ apiName: "notes", label: "Notes", position: 3 }),
    ],
    ...overrides,
  };
}

function makeFieldDto(overrides: Partial<FieldDto> & { id: string; apiName: string }): FieldDto {
  return {
    modelId: "model-1",
    label: overrides.label ?? overrides.apiName,
    type: overrides.type ?? "text",
    required: overrides.required ?? false,
    unique: false,
    config: overrides.config ?? {},
    position: overrides.position ?? 0,
    status: "active",
    physicalColumn: `c_${overrides.apiName}`,
    createdAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe("M81 — Cross-app _inherit Studio, hiddenFieldIds & error-gating polish", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
  });

  it("V336: resolveFormLayout excludes hiddenFields from otherFields with and without custom sections/tabs", () => {
    const noCustom = resolveFormLayout(
      makeCatalogModel({
        formLayout: {
          hiddenFields: ["purchase_ok"],
        },
      }),
    );
    expect(noCustom.hasCustomLayout).toBe(false);
    expect(noCustom.otherFields.map((f) => f.apiName)).toEqual(["name", "sku", "notes"]);
    expect(noCustom.hiddenFields.map((f) => f.apiName)).toEqual(["purchase_ok"]);

    const withCustom = resolveFormLayout(
      makeCatalogModel({
        formLayout: {
          headerFields: ["name"],
          sections: [{ id: "sec_1", title: "Details", collapsed: false, fields: ["sku"] }],
          hiddenFields: ["purchase_ok"],
        },
      }),
    );
    expect(withCustom.hasCustomLayout).toBe(true);
    expect(withCustom.headerFields.map((f) => f.apiName)).toEqual(["name"]);
    expect(withCustom.sections[0]?.fields.map((f) => f.apiName)).toEqual(["sku"]);
    expect(withCustom.otherFields.map((f) => f.apiName)).toEqual(["notes"]);
    expect(withCustom.hiddenFields.map((f) => f.apiName)).toEqual(["purchase_ok"]);
  });

  it("V337: VisualFormStudio hides/unhides fields into hiddenFieldIds and warns when hiding a required field without default/sequence", () => {
    const fields: FieldDto[] = [
      makeFieldDto({ id: "f-name", apiName: "name", label: "Name", required: true }),
      makeFieldDto({
        id: "f-code",
        apiName: "code",
        label: "Code",
        required: true,
        config: { sequenceId: "seq-1" },
      }),
      makeFieldDto({ id: "f-note", apiName: "note", label: "Note", required: false }),
    ];
    const fieldsById = new Map(fields.map((f) => [f.id, f]));
    const onChangeHiddenFieldIds = vi.fn();

    const { rerender } = render(
      <VisualFormStudio
        activeFields={fields}
        fieldsById={fieldsById}
        unplacedFields={fields}
        headerFieldIds={[]}
        sections={[]}
        tabs={[]}
        fieldSpans={{}}
        hiddenFieldIds={[]}
        disabled={false}
        onChangeHeader={vi.fn()}
        onChangeSections={vi.fn()}
        onChangeTabs={vi.fn()}
        onChangeFieldSpans={vi.fn()}
        onChangeHiddenFieldIds={onChangeHiddenFieldIds}
      />,
    );

    fireEvent.click(screen.getByTestId("studio-palette-hide-name"));
    expect(onChangeHiddenFieldIds).toHaveBeenCalledWith(["f-name"]);

    onChangeHiddenFieldIds.mockClear();
    const noteField = fields.slice(2, 3);
    rerender(
      <VisualFormStudio
        activeFields={fields}
        fieldsById={fieldsById}
        unplacedFields={noteField}
        headerFieldIds={[]}
        sections={[]}
        tabs={[]}
        fieldSpans={{}}
        hiddenFieldIds={["f-name", "f-code"]}
        disabled={false}
        onChangeHeader={vi.fn()}
        onChangeSections={vi.fn()}
        onChangeTabs={vi.fn()}
        onChangeFieldSpans={vi.fn()}
        onChangeHiddenFieldIds={onChangeHiddenFieldIds}
      />,
    );

    expect(screen.getByTestId("studio-hidden-required-warning-name")).toBeVisible();
    expect(screen.queryByTestId("studio-hidden-required-warning-code")).toBeNull();

    fireEvent.click(screen.getByTestId("studio-hidden-unhide-name"));
    expect(onChangeHiddenFieldIds).toHaveBeenCalledWith(["f-code"]);
  });

  it("V338: AppModelExtensionsCard & ModelExtensionEditorDialog list, create, edit, and archive-confirm delete cross-app _inherit extensions", async () => {
    const existingExt: ModelExtensionDto = {
      id: "ext-1",
      extendingAppId: "app-crm",
      extendingAppApiName: "crm",
      targetModelId: "model-partner",
      targetAppApiName: "contacts",
      targetModelApiName: "partner",
      targetModelLabel: "Partner",
      targetAppLocked: true,
      ownedFieldIds: ["f-ext-1"],
      fields: [
        {
          apiName: "crm_tier",
          label: "CRM Tier",
          type: "text",
          required: false,
          unique: false,
          config: {},
        },
      ],
      formLayoutPatches: [
        {
          op: "add_tab",
          tab: { id: "tab_crm", title: "CRM", fields: ["crm_tier"] },
        },
      ],
      statButtons: [],
      scripts: [],
      actions: [],
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    };

    listAppExtensionsMock.mockResolvedValue([existingExt]);
    createAppExtensionMock.mockResolvedValue(existingExt);
    updateAppExtensionMock.mockResolvedValue(existingExt);
    deleteAppExtensionMock.mockResolvedValue({
      deleted: true,
      archivedFieldIds: ["f-ext-1"],
      targetModelId: "model-partner",
    });

    const overviewApps = [
      {
        id: "app-crm",
        apiName: "crm",
        label: "CRM",
        isLocked: false,
        models: [
          {
            id: "model-deal",
            apiName: "deal",
            label: "Deal",
            scope: "company" as const,
            revision: 1,
            fieldCount: 2,
          },
        ],
      },
      {
        id: "app-contacts",
        apiName: "contacts",
        label: "Contacts",
        isLocked: true,
        models: [
          {
            id: "model-partner",
            apiName: "partner",
            label: "Partner",
            scope: "company" as const,
            revision: 1,
            fieldCount: 5,
          },
        ],
      },
    ];

    const qc = createQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <AppModelExtensionsCard
          appId="app-crm"
          appApiName="crm"
          isLocked={false}
          overviewApps={overviewApps}
        />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("contacts / partner")).toBeVisible();

    // Open New Extension dialog -> target dropdown excludes current app ("crm")
    fireEvent.click(screen.getByTestId("new-extension-btn"));
    expect(await screen.findByTestId("model-extension-editor-dialog")).toBeVisible();
    const select = screen.getByTestId("ext-target-model-select") as HTMLSelectElement;
    expect(select.textContent).toContain("contacts / Partner");
    expect(select.textContent).not.toContain("crm / Deal");
    expect(screen.getByTestId("ext-target-locked-note")).toBeVisible();

    // Create extension
    fireEvent.click(screen.getByTestId("ext-editor-tab-fields"));
    fireEvent.click(screen.getByTestId("ext-add-field-btn"));
    fireEvent.change(screen.getByTestId("ext-field-apiname-0"), {
      target: { value: "loyalty_score" },
    });
    fireEvent.change(screen.getByTestId("ext-field-label-0"), {
      target: { value: "Loyalty Score" },
    });
    fireEvent.click(screen.getByTestId("ext-editor-save-btn"));

    await waitFor(() => {
      expect(createAppExtensionMock).toHaveBeenCalledWith(
        "app-crm",
        expect.objectContaining({
          targetModelId: "model-partner",
          fields: [expect.objectContaining({ apiName: "loyalty_score", label: "Loyalty Score" })],
        }),
      );
    });

    // Edit existing extension -> target selector is disabled
    fireEvent.click(screen.getByTestId("edit-extension-btn-ext-1"));
    fireEvent.click(screen.getByTestId("ext-editor-tab-target"));
    expect(screen.getByTestId("ext-target-model-select")).toBeDisabled();
    fireEvent.click(screen.getByTestId("ext-editor-save-btn"));
    await waitFor(() => {
      expect(updateAppExtensionMock).toHaveBeenCalledWith("app-crm", "ext-1", expect.any(Object));
    });

    // Delete confirmation dialog explains archive-only behavior
    fireEvent.click(screen.getByTestId("delete-extension-btn-ext-1"));
    const deleteDialog = await screen.findByTestId("delete-extension-dialog");
    expect(deleteDialog.textContent).toMatch(/archives/i);
    fireEvent.click(screen.getByTestId("confirm-delete-extension-btn"));
    await waitFor(() => {
      expect(deleteAppExtensionMock).toHaveBeenCalledWith("app-crm", "ext-1");
    });
  });

  it("V339: CreateWizardDialog & ScriptTestPanel mask 5xx errors while surfacing 4xx messages via getErrorMessage", async () => {
    listScriptsMock.mockResolvedValue({
      data: [{ id: "scr-1", name: "run_wiz", label: "Run Wiz", trigger: "action" }],
      total: 1,
    });

    // Test CreateWizardDialog 5xx masking vs 4xx verbatim
    const qc = createQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CreateWizardDialog
          open={true}
          onOpenChange={vi.fn()}
          defaultAppId="app-1"
          apps={[
            {
              id: "app-1",
              apiName: "sales",
              label: "Sales",
              isLocked: false,
              models: [],
            },
          ]}
          onCreated={vi.fn()}
        />
      </QueryClientProvider>,
    );

    fireEvent.change(screen.getByTestId("create-wizard-title-input"), {
      target: { value: "Bulk Update" },
    });
    await waitFor(() => {
      expect((screen.getByTestId("create-wizard-script-select") as HTMLSelectElement).value).toBe(
        "scr-1",
      );
    });

    createWizardMock.mockRejectedValueOnce(
      new ApiError(500, "DB_EXPLODED", "SELECT * FROM secret_table failed"),
    );
    fireEvent.click(screen.getByTestId("create-wizard-save-btn"));
    const alert500 = await screen.findByRole("alert");
    expect(alert500.textContent).not.toContain("secret_table");

    createWizardMock.mockRejectedValueOnce(
      new ApiError(409, "CUSTOM_WIZARD_CONFLICT", "Script open_bulk_update already exists"),
    );
    fireEvent.click(screen.getByTestId("create-wizard-save-btn"));
    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain(
        "Script open_bulk_update already exists",
      );
    });

    // Test ScriptTestPanel 5xx masking vs 4xx verbatim
    render(<ScriptTestPanel scriptId="scr-1" sourceTs="return record;" />);

    dryRunScriptMock.mockRejectedValueOnce(
      new ApiError(500, "INTERNAL_CRASH", "stack trace secret"),
    );
    fireEvent.click(screen.getByRole("button", { name: /run/i }));
    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      const last = alerts[alerts.length - 1];
      expect(last?.textContent).not.toContain("stack trace secret");
    });

    dryRunScriptMock.mockRejectedValueOnce(
      new ApiError(400, "CUSTOM_DRY_RUN_ERROR", "Missing required sample input"),
    );
    fireEvent.click(screen.getByRole("button", { name: /run/i }));
    await waitFor(() => {
      const alerts = screen.getAllByRole("alert");
      const last = alerts[alerts.length - 1];
      expect(last?.textContent).toContain("Missing required sample input");
    });
  });
});
