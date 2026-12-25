import type {
  AutomationDto,
  AutomationRunDto,
  DryRunAutomationResponse,
  FieldDto,
} from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelAutomationsCard } from "@/features/builder/automations/ModelAutomationsCard";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const listAutomationsMock = vi.fn();
const createAutomationMock = vi.fn();
const updateAutomationMock = vi.fn();
const deleteAutomationMock = vi.fn();
const dryRunAutomationMock = vi.fn();
const listAutomationRunsMock = vi.fn();

vi.mock("@/lib/api/automations", () => ({
  listAutomations: (...args: unknown[]) => listAutomationsMock(...args),
  createAutomation: (...args: unknown[]) => createAutomationMock(...args),
  updateAutomation: (...args: unknown[]) => updateAutomationMock(...args),
  deleteAutomation: (...args: unknown[]) => deleteAutomationMock(...args),
  dryRunAutomation: (...args: unknown[]) => dryRunAutomationMock(...args),
  listAutomationRuns: (...args: unknown[]) => listAutomationRunsMock(...args),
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

function makeFields(): FieldDto[] {
  return [
    {
      id: "f-status",
      modelId: "m-order",
      apiName: "status",
      label: "Status",
      type: "select",
      required: true,
      unique: false,
      config: { options: ["draft", "confirmed"] },
      position: 1,
      status: "active",
      physicalColumn: "status",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
    {
      id: "f-total",
      modelId: "m-order",
      apiName: "total",
      label: "Total",
      type: "decimal",
      required: false,
      unique: false,
      config: { precision: 18, scale: 2 },
      position: 2,
      status: "active",
      physicalColumn: "total",
      createdAt: "2026-12-25T00:00:00.000Z",
    },
  ];
}

function makeAutomation(): AutomationDto {
  return {
    id: "auto-1",
    appId: "app-sales",
    appApiName: "sales",
    modelId: "m-order",
    modelApiName: "sales_order",
    name: "notify_on_confirm",
    label: "Notify on Confirm",
    trigger: "on_state_change",
    watchFields: [],
    targetState: "confirmed",
    conditionFilter: null,
    actions: [
      { kind: "send_email_template", templateName: "order_confirmed", attachPdf: true },
      { kind: "post_chatter_note", body: "Order confirmed automatically." },
    ],
    packageManaged: false,
    enabled: true,
    revision: 1,
    createdBy: "u-1",
    updatedBy: "u-1",
    createdAt: "2026-12-25T00:00:00.000Z",
    updatedAt: "2026-12-25T00:00:00.000Z",
  };
}

function collectNestedKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectNestedKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

describe("M63 — No-Code Automated Actions Engine UI Gate (V303–V306)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("V303: lists automations and creates a multi-step on_state_change automation", async () => {
    const existing = makeAutomation();
    listAutomationsMock.mockResolvedValue([existing]);
    createAutomationMock.mockResolvedValue({
      ...existing,
      id: "auto-2",
      name: "auto_confirm_flow",
      label: "Auto Confirm Flow",
    });

    const testI18n = await createTestI18n();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <I18nextProvider i18n={testI18n}>
        <QueryClientProvider client={qc}>
          <ModelAutomationsCard modelId="m-order" modelLabel="Sales Order" fields={makeFields()} />
        </QueryClientProvider>
      </I18nextProvider>,
    );

    expect(await screen.findByTestId("automation-row-notify_on_confirm")).toBeTruthy();
    expect(screen.getByText("Notify on Confirm")).toBeTruthy();
    expect(screen.getByText("On state change")).toBeTruthy();
    expect(screen.getByText("Enabled")).toBeTruthy();

    fireEvent.click(screen.getByTestId("add-automation-btn"));
    expect(screen.getByTestId("automation-editor-dialog")).toBeTruthy();

    fireEvent.change(screen.getByTestId("automation-name-input"), {
      target: { value: "auto_confirm_flow" },
    });
    fireEvent.change(screen.getByTestId("automation-label-input"), {
      target: { value: "Auto Confirm Flow" },
    });
    fireEvent.change(screen.getByTestId("automation-trigger-select"), {
      target: { value: "on_state_change" },
    });
    fireEvent.change(screen.getByTestId("automation-target-state-input"), {
      target: { value: "confirmed" },
    });

    // Step 1: send_email_template
    fireEvent.change(screen.getByTestId("automation-step-kind-0"), {
      target: { value: "send_email_template" },
    });
    fireEvent.change(screen.getByTestId("automation-step-0-template"), {
      target: { value: "order_confirmed" },
    });
    fireEvent.click(screen.getByTestId("automation-step-0-attach-pdf"));

    // Step 2: post_chatter_note
    fireEvent.click(screen.getByTestId("add-automation-step-btn"));
    fireEvent.change(screen.getByTestId("automation-step-kind-1"), {
      target: { value: "post_chatter_note" },
    });
    fireEvent.change(screen.getByTestId("automation-step-1-body"), {
      target: { value: "Customer notified." },
    });

    fireEvent.click(screen.getByTestId("save-automation-btn"));

    await waitFor(() => {
      expect(createAutomationMock).toHaveBeenCalledTimes(1);
    });

    expect(createAutomationMock).toHaveBeenCalledWith({
      modelId: "m-order",
      name: "auto_confirm_flow",
      label: "Auto Confirm Flow",
      trigger: "on_state_change",
      watchFields: [],
      targetState: "confirmed",
      conditionFilter: null,
      actions: [
        { kind: "send_email_template", templateName: "order_confirmed", attachPdf: true },
        { kind: "post_chatter_note", body: "Customer notified." },
      ],
      enabled: true,
    });
  });

  it("V304: dry-run dialog calls dryRunAutomation and renders matched status and preview steps", async () => {
    const existing = makeAutomation();
    const recordId = "11111111-1111-4111-8111-111111111111";
    const dryRunResponse: DryRunAutomationResponse = {
      matched: true,
      reason: "Trigger and condition matched.",
      previewSteps: [
        { index: 0, kind: "send_email_template", summary: "Send template order_confirmed" },
        { index: 1, kind: "post_chatter_note", summary: "Post chatter note" },
      ],
    };

    listAutomationsMock.mockResolvedValue([existing]);
    dryRunAutomationMock.mockResolvedValue(dryRunResponse);

    const testI18n = await createTestI18n();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <I18nextProvider i18n={testI18n}>
        <QueryClientProvider client={qc}>
          <ModelAutomationsCard
            modelId="m-order"
            modelLabel="Sales Order"
            fields={makeFields()}
            companyId="c-1"
          />
        </QueryClientProvider>
      </I18nextProvider>,
    );

    await screen.findByTestId("automation-row-notify_on_confirm");
    fireEvent.click(screen.getByTestId("dry-run-automation-notify_on_confirm"));

    expect(screen.getByTestId("automation-dry-run-dialog")).toBeTruthy();

    fireEvent.change(screen.getByTestId("dry-run-record-id-input"), {
      target: { value: recordId },
    });
    fireEvent.click(screen.getByTestId("run-dry-run-btn"));

    await waitFor(() => {
      expect(dryRunAutomationMock).toHaveBeenCalledWith("auto-1", recordId, "c-1");
    });

    expect(await screen.findByTestId("dry-run-result")).toBeTruthy();
    expect(screen.getByTestId("dry-run-match-badge").textContent).toBe("Matched");
    expect(screen.getByText("Trigger and condition matched.")).toBeTruthy();
    expect(screen.getByText("Send template order_confirmed")).toBeTruthy();
    expect(screen.getByText("Post chatter note")).toBeTruthy();
  });

  it("V305: recent runs viewer renders succeeded, failed, and skipped badges with duration", async () => {
    const existing = makeAutomation();
    const runs: AutomationRunDto[] = [
      {
        id: "run-1",
        automationId: "auto-1",
        companyId: "c-1",
        recordId: "rec-1",
        trigger: "on_state_change",
        status: "succeeded",
        stepsExecuted: 2,
        durationMs: 42,
        error: null,
        actorId: "u-1",
        createdAt: "2026-12-25T10:00:00.000Z",
      },
      {
        id: "run-2",
        automationId: "auto-1",
        companyId: "c-1",
        recordId: "rec-2",
        trigger: "on_state_change",
        status: "failed",
        stepsExecuted: 1,
        durationMs: 17,
        error: "Template missing",
        actorId: "u-1",
        createdAt: "2026-12-25T10:05:00.000Z",
      },
      {
        id: "run-3",
        automationId: "auto-1",
        companyId: "c-1",
        recordId: "rec-3",
        trigger: "on_state_change",
        status: "skipped",
        stepsExecuted: 0,
        durationMs: 3,
        error: null,
        actorId: "u-1",
        createdAt: "2026-12-25T10:10:00.000Z",
      },
    ];

    listAutomationsMock.mockResolvedValue([existing]);
    listAutomationRunsMock.mockResolvedValue(runs);

    const testI18n = await createTestI18n();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <I18nextProvider i18n={testI18n}>
        <QueryClientProvider client={qc}>
          <ModelAutomationsCard modelId="m-order" modelLabel="Sales Order" fields={makeFields()} />
        </QueryClientProvider>
      </I18nextProvider>,
    );

    await screen.findByTestId("automation-row-notify_on_confirm");
    fireEvent.click(screen.getByTestId("runs-automation-notify_on_confirm"));

    expect(await screen.findByTestId("automation-runs-panel")).toBeTruthy();
    expect(await screen.findByTestId("automation-run-row-run-1")).toBeTruthy();

    expect(screen.getByText("Succeeded")).toBeTruthy();
    expect(screen.getByText("Failed")).toBeTruthy();
    expect(screen.getByText("Skipped")).toBeTruthy();
    expect(screen.getByText("42 ms")).toBeTruthy();
    expect(screen.getByText("17 ms")).toBeTruthy();
    expect(screen.getByText("3 ms")).toBeTruthy();
    expect(screen.getByText("Template missing")).toBeTruthy();
  });

  it("V306: maintains 100% EN/AR nested i18n parity for builder.automations", () => {
    const enKeys = collectNestedKeys(en.builder.automations as unknown as Record<string, unknown>);
    const arKeys = collectNestedKeys(ar.builder.automations as unknown as Record<string, unknown>);

    expect(enKeys.length).toBeGreaterThan(0);
    expect(arKeys).toEqual(enKeys);
  });
});
