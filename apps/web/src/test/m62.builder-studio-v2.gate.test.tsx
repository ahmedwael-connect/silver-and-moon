import {
  type FieldDto,
  type MetaOverviewResponseDto,
  type ModelWithFieldsDto,
  parseFieldAutoFillConfig,
  parseFieldRelatedConfig,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDraftField, draftFieldToConfig } from "@/features/builder/draft";
import { fieldDtoToDraftField } from "@/features/builder/edit-operations";
import { MODEL_BLUEPRINTS } from "@/features/builder/model-blueprints";
import { UnsavedChangesProvider } from "@/features/records/UnsavedChangesContext";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";
import { BuilderModelDetailPage } from "@/routes/builder-model-detail";
import { CreateModelWizardPage } from "@/routes/builder-new-model";

const fetchMetaOverviewMock = vi.fn();
const fetchModelDetailMock = vi.fn();
const fetchModelChangesMock = vi.fn();
const createModelMock = vi.fn();

vi.mock("@/lib/api/meta", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api/meta")>();
  return {
    ...actual,
    fetchMetaOverview: (...args: unknown[]) => fetchMetaOverviewMock(...args),
    fetchModelDetail: (...args: unknown[]) => fetchModelDetailMock(...args),
    fetchModelChanges: (...args: unknown[]) => fetchModelChangesMock(...args),
    createModel: (...args: unknown[]) => createModelMock(...args),
  };
});

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "u-1",
      email: "admin@example.com",
      fullName: "Admin",
      isSystemAdmin: true,
      companies: [{ id: "c-1", code: "ACME", name: "Acme", isDefault: true, roles: ["admin"] }],
    },
  }),
}));

// Stub heavy tab sub-cards so V300 focuses cleanly on workbench tab switching and URL sync
vi.mock("@/features/builder/ModelSettingsPanel", () => ({
  ModelSettingsPanel: () => <div data-testid="stub-settings-panel">Settings Panel</div>,
}));
vi.mock("@/features/builder/ModelStatButtonsCard", () => ({
  ModelStatButtonsCard: () => <div data-testid="stub-stat-buttons-card">Stat Buttons</div>,
}));
vi.mock("@/features/builder/FormLayoutBuilderCard", () => ({
  FormLayoutBuilderCard: () => <div data-testid="stub-form-layout-card">Form Layout</div>,
}));
vi.mock("@/features/builder/automation/ModelWorkflowCard", () => ({
  ModelWorkflowCard: () => <div data-testid="stub-workflow-card">Workflow Card</div>,
}));
vi.mock("@/features/builder/doc-conversions/ModelDocConversionsCard", () => ({
  ModelDocConversionsCard: () => <div data-testid="stub-doc-conversions-card">Doc Conversions</div>,
}));
vi.mock("@/features/builder/automation/ModelRulesCard", () => ({
  ModelRulesCard: () => <div data-testid="stub-rules-card">Rules Card</div>,
}));
vi.mock("@/features/builder/automation/ModelActionsCard", () => ({
  ModelActionsCard: () => <div data-testid="stub-actions-card">Actions Card</div>,
}));
vi.mock("@/features/builder/scripts/ModelScriptsCard", () => ({
  ModelScriptsCard: () => <div data-testid="stub-scripts-card">Scripts Card</div>,
}));
vi.mock("@/features/builder/automation/ModelActivityTypesCard", () => ({
  ModelActivityTypesCard: () => <div data-testid="stub-activity-types-card">Activity Types</div>,
}));
vi.mock("@/features/builder/print/ModelPrintTemplatesCard", () => ({
  ModelPrintTemplatesCard: () => <div data-testid="stub-print-card">Print Templates</div>,
}));
vi.mock("@/features/builder/email/ModelEmailTemplatesCard", () => ({
  ModelEmailTemplatesCard: () => <div data-testid="stub-email-card">Email Templates</div>,
}));
vi.mock("@/features/builder/ModelRecordRulesCard", () => ({
  ModelRecordRulesCard: () => <div data-testid="stub-record-rules-card">Record Rules</div>,
}));
vi.mock("@/features/builder/ModelLedgerCard", () => ({
  ModelLedgerCard: () => <div data-testid="stub-ledger-card">Ledger Card</div>,
}));
vi.mock("@/features/builder/ModelIndexesCard", () => ({
  ModelIndexesCard: () => <div data-testid="stub-indexes-card">Indexes Card</div>,
}));
vi.mock("@/features/builder/SettingsSchemaCard", () => ({
  SettingsSchemaCard: () => <div data-testid="stub-settings-schema-card">Settings Schema</div>,
}));

async function createTestI18n(): Promise<typeof i18n> {
  const instance = i18n.createInstance();
  await instance.use(initReactI18next).init({
    lng: "en",
    fallbackLng: "en",
    resources: {
      en: { translation: en },
      ar: { translation: ar },
    },
    interpolation: { escapeValue: false },
  });
  return instance;
}

function makeOverview(): MetaOverviewResponseDto {
  return {
    apps: [
      {
        id: "app-1",
        apiName: "sales",
        label: "Sales",
        models: [
          {
            id: "m-1",
            apiName: "invoice",
            label: "Invoice",
            scope: "company",
            revision: 1,
            fieldCount: 1,
            packageManaged: false,
          },
        ],
      },
    ],
  };
}

function makeModelDetail(): ModelWithFieldsDto {
  return {
    id: "m-1",
    appId: "app-1",
    apiName: "invoice",
    label: "Invoice",
    scope: "company",
    physicalSchema: "app_sales",
    physicalTable: "m_invoice",
    revision: 1,
    status: "active",
    packageManaged: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    fields: [
      {
        id: "f-1",
        modelId: "m-1",
        apiName: "number",
        label: "Number",
        type: "text",
        physicalColumn: "c_number",
        required: true,
        unique: true,
        position: 0,
        status: "active",
        packageManaged: false,
        config: {},
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  };
}

describe("M62 — Model Builder Studio v2, Blueprints & Related/Auto-Fill (V299–V302)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMetaOverviewMock.mockResolvedValue(makeOverview());
    fetchModelDetailMock.mockResolvedValue(makeModelDetail());
    fetchModelChangesMock.mockResolvedValue([]);
  });

  it("V299: MODEL_BLUEPRINTS builds valid fields for all 5 blueprints and CreateModelWizard applies blueprint + quick-add bar", async () => {
    expect(MODEL_BLUEPRINTS.map((b) => b.id)).toEqual([
      "blank",
      "master_data",
      "document",
      "ledger_entry",
      "pipeline_task",
    ]);

    for (const bp of MODEL_BLUEPRINTS) {
      const fields = bp.buildFields();
      if (bp.id === "blank") {
        expect(fields).toHaveLength(0);
      } else {
        expect(fields.length).toBeGreaterThanOrEqual(5);
        for (const f of fields) {
          expect(f.apiName).toMatch(/^[a-z][a-z0-9_]*$/);
          expect(f.label.length).toBeGreaterThan(0);
        }
      }
    }

    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [{ path: "/builder/apps/:app/models/new", element: <CreateModelWizardPage /> }],
      { initialEntries: ["/builder/apps/sales/models/new"] },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <UnsavedChangesProvider>
            <RouterProvider router={router} />
          </UnsavedChangesProvider>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("model-blueprint-master_data")).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(en.builder.names.label), {
      target: { value: "Customer" },
    });
    fireEvent.click(screen.getByTestId("model-blueprint-master_data"));
    fireEvent.click(screen.getByTestId("wizard-next-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("quick-add-field-bar")).toBeInTheDocument();
    });

    expect(screen.getByTestId("draft-field-row-name")).toBeInTheDocument();
    expect(screen.getByTestId("draft-field-row-email")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("quick-add-field-label"), {
      target: { value: "Tax ID" },
    });
    fireEvent.click(screen.getByTestId("quick-add-field-btn"));

    expect(screen.getByTestId("draft-field-row-tax_id")).toBeInTheDocument();
  });

  it("V300: Model Detail 5-tab workbench switches tabs and syncs ?tab= query param", async () => {
    const testI18n = await createTestI18n();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const router = createMemoryRouter(
      [{ path: "/builder/apps/:app/models/:model", element: <BuilderModelDetailPage /> }],
      { initialEntries: ["/builder/apps/sales/models/invoice"] },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={testI18n}>
          <UnsavedChangesProvider>
            <RouterProvider router={router} />
          </UnsavedChangesProvider>
        </I18nextProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("model-workbench-tab-fields")).toBeInTheDocument();
    });

    expect(screen.getByTestId("change-log-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("model-workbench-panel-views")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("model-workbench-tab-views"));
    expect(router.state.location.search).toBe("?tab=views");
    expect(screen.getByTestId("model-workbench-panel-views")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("model-workbench-tab-automation"));
    expect(router.state.location.search).toBe("?tab=automation");
    expect(screen.getByTestId("model-workbench-panel-automation")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("model-workbench-tab-documents"));
    expect(router.state.location.search).toBe("?tab=documents");
    expect(screen.getByTestId("model-workbench-panel-documents")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("model-workbench-tab-security"));
    expect(router.state.location.search).toBe("?tab=security");
    expect(screen.getByTestId("model-workbench-panel-security")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("model-workbench-tab-all"));
    expect(router.state.location.search).toBe("?tab=all");
    expect(screen.getByTestId("change-log-panel")).toBeInTheDocument();
    expect(screen.getByTestId("model-workbench-panel-views")).toBeInTheDocument();
    expect(screen.getByTestId("model-workbench-panel-automation")).toBeInTheDocument();
    expect(screen.getByTestId("model-workbench-panel-documents")).toBeInTheDocument();
    expect(screen.getByTestId("model-workbench-panel-security")).toBeInTheDocument();
  });

  it("V301: draftFieldToConfig and fieldDtoToDraftField round-trip related and autoFill configs", () => {
    const relatedDraft = createEmptyDraftField("k1", "text");
    relatedDraft.apiName = "customer_email";
    relatedDraft.label = "Customer Email";
    relatedDraft.related = { viaField: "customer", targetField: "email" };

    const relatedConfig = draftFieldToConfig(relatedDraft);
    expect(parseFieldRelatedConfig(relatedConfig)).toEqual({
      viaField: "customer",
      targetField: "email",
    });

    const relatedDto: FieldDto = {
      id: "f-rel",
      modelId: "m-1",
      apiName: "customer_email",
      label: "Customer Email",
      type: "text",
      physicalColumn: "c_customer_email",
      required: false,
      unique: false,
      position: 1,
      status: "active",
      packageManaged: false,
      config: relatedConfig,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(fieldDtoToDraftField(relatedDto).related).toEqual({
      viaField: "customer",
      targetField: "email",
    });

    const autoFillDraft = createEmptyDraftField("k2", "decimal");
    autoFillDraft.apiName = "unit_price";
    autoFillDraft.label = "Unit Price";
    autoFillDraft.autoFill = {
      viaField: "product",
      targetField: "list_price",
      overwrite: "always",
    };

    const autoFillConfig = draftFieldToConfig(autoFillDraft);
    expect(parseFieldAutoFillConfig(autoFillConfig)).toEqual({
      viaField: "product",
      targetField: "list_price",
      overwrite: "always",
    });

    const autoFillDto: FieldDto = {
      id: "f-af",
      modelId: "m-1",
      apiName: "unit_price",
      label: "Unit Price",
      type: "decimal",
      physicalColumn: "c_unit_price",
      required: false,
      unique: false,
      position: 2,
      status: "active",
      packageManaged: false,
      config: autoFillConfig,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    expect(fieldDtoToDraftField(autoFillDto).autoFill).toEqual({
      viaField: "product",
      targetField: "list_price",
      overwrite: "always",
    });
  });

  it("V302: EN/AR i18n parity for all M62 keys", () => {
    const collectKeys = (obj: unknown, prefix = ""): string[] => {
      if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
        return [prefix];
      }
      return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
        collectKeys(v, prefix ? `${prefix}.${k}` : k),
      );
    };

    for (const section of ["blueprints", "quickAdd", "workbenchTabs", "relatedFields"] as const) {
      const enKeys = collectKeys(en.builder[section]).sort();
      const arKeys = collectKeys(ar.builder[section]).sort();
      expect(arKeys).toEqual(enKeys);
    }
  });
});
