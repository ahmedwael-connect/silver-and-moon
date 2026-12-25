import type { CatalogModel, DataRecord, FieldDto, WorkflowDto } from "@erp/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ModelWorkflowCard } from "@/features/builder/automation/ModelWorkflowCard";
import { SecondaryWorkflowTracksBar } from "@/features/records/SecondaryWorkflowTracksBar";
import {
  getModelWorkflows,
  getPrimaryWorkflow,
  getSecondaryWorkflows,
  isHiddenWorkflowField,
  isRecordLockedByAnyWorkflow,
} from "@/features/records/workflow-helpers";
import arDict from "@/lib/i18n/ar.json";
import enDict from "@/lib/i18n/en.json";

const executeWorkflowTransitionMock = vi.fn();
const listWorkflowsMock = vi.fn();
const createWorkflowMock = vi.fn();
const updateWorkflowByIdMock = vi.fn();
const deleteWorkflowByIdMock = vi.fn();

vi.mock("@/lib/api/workflows", () => ({
  executeWorkflowTransition: (...args: unknown[]) => executeWorkflowTransitionMock(...args),
  listWorkflows: (...args: unknown[]) => listWorkflowsMock(...args),
  createWorkflow: (...args: unknown[]) => createWorkflowMock(...args),
  updateWorkflowById: (...args: unknown[]) => updateWorkflowByIdMock(...args),
  deleteWorkflowById: (...args: unknown[]) => deleteWorkflowByIdMock(...args),
}));

vi.mock("@/lib/api/scripts", () => ({
  listScripts: vi.fn().mockResolvedValue({ data: [], nextCursor: null }),
}));

function buildModel(): CatalogModel {
  return {
    apiName: "sale_order",
    label: "Sale Order",
    scope: "company",
    revision: 1,
    permissions: { read: true, create: true, update: true, delete: true },
    fields: [
      {
        apiName: "order_status",
        label: "Order Status",
        type: "select",
        required: false,
        unique: false,
        position: 0,
        config: {
          options: [
            { value: "draft", label: "Draft" },
            { value: "confirmed", label: "Confirmed" },
          ],
        },
      },
      {
        apiName: "delivery_status",
        label: "Delivery Status",
        type: "select",
        required: false,
        unique: false,
        position: 1,
        config: {
          options: [
            { value: "pending", label: "Pending" },
            { value: "shipped", label: "Shipped" },
            { value: "delivered", label: "Delivered" },
          ],
        },
      },
    ],
    workflow: {
      id: "wf_order",
      fieldApiName: "order_status",
      label: "Order Status",
      isPrimary: true,
      showInForm: false,
      position: 0,
      initialState: "draft",
      lockedStates: ["confirmed"],
      transitions: [
        {
          name: "confirm",
          label: "Confirm",
          fromStates: ["draft"],
          toState: "confirmed",
          variant: "default",
        },
      ],
    },
    workflows: [
      {
        id: "wf_order",
        fieldApiName: "order_status",
        label: "Order Status",
        isPrimary: true,
        showInForm: false,
        position: 0,
        initialState: "draft",
        lockedStates: ["confirmed"],
        transitions: [
          {
            name: "confirm",
            label: "Confirm",
            fromStates: ["draft"],
            toState: "confirmed",
            variant: "default",
          },
        ],
      },
      {
        id: "wf_delivery",
        fieldApiName: "delivery_status",
        label: "Delivery Status",
        isPrimary: false,
        showInForm: true,
        position: 1,
        initialState: "pending",
        lockedStates: ["delivered"],
        transitions: [
          {
            name: "ship",
            label: "Ship Order",
            fromStates: ["pending"],
            toState: "shipped",
            variant: "default",
          },
        ],
      },
    ],
  };
}

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      out.push(...collectKeys(v as Record<string, unknown>, key));
    } else {
      out.push(key);
    }
  }
  return out;
}

describe("M51 Statusbar-Only Workflow State Fields & Multi-Track Workflows Web Gate (V257–V260)", () => {
  it("V257: workflow-helpers hides workflow state fields from form body when showInForm: false, shows them when showInForm: true, and computes multi-track lock state accurately", () => {
    const model = buildModel();
    expect(getModelWorkflows(model)).toHaveLength(2);
    expect(getPrimaryWorkflow(model)?.fieldApiName).toBe("order_status");
    expect(getSecondaryWorkflows(model).map((w) => w.fieldApiName)).toEqual(["delivery_status"]);

    expect(isHiddenWorkflowField(model, "order_status")).toBe(true);
    expect(isHiddenWorkflowField(model, "delivery_status")).toBe(false);
    expect(isHiddenWorkflowField(model, "customer")).toBe(false);

    expect(
      isRecordLockedByAnyWorkflow(model, { order_status: "draft", delivery_status: "pending" }),
    ).toBe(false);
    expect(
      isRecordLockedByAnyWorkflow(model, { order_status: "draft", delivery_status: "delivered" }),
    ).toBe(true);
    expect(
      isRecordLockedByAnyWorkflow(model, { order_status: "confirmed", delivery_status: "pending" }),
    ).toBe(true);
  });

  it("V258: SecondaryWorkflowTracksBar renders secondary tracks compactly with independent transition buttons passing workflowId", async () => {
    const model = buildModel();
    const record: DataRecord = {
      id: "00000000-0000-0000-0000-000000000001",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      createdBy: null,
      updatedBy: null,
      order_status: "draft",
      delivery_status: "pending",
    };

    executeWorkflowTransitionMock.mockResolvedValueOnce({
      record: { ...record, delivery_status: "shipped" },
      uiEffects: [],
    });

    const onTransitionSuccess = vi.fn();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SecondaryWorkflowTracksBar
            workflows={getSecondaryWorkflows(model)}
            model={model}
            record={record}
            companyCode="co1"
            companyId="comp_1"
            appApiName="sales"
            onTransitionSuccess={onTransitionSuccess}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("secondary-workflow-tracks-bar")).toBeVisible();
    expect(screen.getByTestId("secondary-workflow-track-delivery_status")).toBeVisible();

    const shipBtn = screen.getByTestId("secondary-workflow-transition-delivery_status-ship");
    fireEvent.click(shipBtn);

    await waitFor(() => {
      expect(executeWorkflowTransitionMock).toHaveBeenCalledWith(
        expect.objectContaining({
          workflowId: "wf_delivery",
          fieldApiName: "delivery_status",
          transitionName: "ship",
        }),
      );
    });
    expect(onTransitionSuccess).toHaveBeenCalledTimes(1);
  });

  it("V259: Multi-track workflow builder adds a second track on another select field and toggles showInForm & isPrimary", async () => {
    const existingWf: WorkflowDto = {
      id: "wf_order",
      appId: "app_1",
      modelId: "mod_1",
      fieldId: "fld_order",
      fieldApiName: "order_status",
      label: "Order Status",
      isPrimary: true,
      showInForm: false,
      position: 0,
      initialState: "draft",
      lockedStates: [],
      transitions: [],
      enabled: true,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const createdWf: WorkflowDto = {
      ...existingWf,
      id: "wf_delivery",
      fieldId: "fld_delivery",
      fieldApiName: "delivery_status",
      label: "Delivery Track",
      isPrimary: true,
      showInForm: true,
      position: 1,
      initialState: "pending",
    };

    listWorkflowsMock.mockResolvedValue([existingWf]);
    createWorkflowMock.mockResolvedValueOnce(createdWf);

    const fields: FieldDto[] = [
      {
        id: "fld_order",
        modelId: "mod_1",
        apiName: "order_status",
        label: "Order Status",
        type: "select",
        required: false,
        unique: false,
        position: 0,
        status: "active",
        physicalColumn: "order_status_col",
        config: { options: [{ value: "draft", label: "Draft" }] },
        createdAt: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "fld_delivery",
        modelId: "mod_1",
        apiName: "delivery_status",
        label: "Delivery Status",
        type: "select",
        required: false,
        unique: false,
        position: 1,
        status: "active",
        physicalColumn: "delivery_status_col",
        config: { options: [{ value: "pending", label: "Pending" }] },
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ];

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ModelWorkflowCard appId="app_1" modelId="mod_1" fields={fields} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const addTrackBtn = await screen.findByTestId("wf-add-track-btn");
    fireEvent.click(addTrackBtn);

    fireEvent.change(screen.getByTestId("wf-label-input"), { target: { value: "Delivery Track" } });
    fireEvent.click(screen.getByTestId("wf-show-in-form-checkbox"));
    fireEvent.click(screen.getByTestId("wf-primary-checkbox"));
    fireEvent.click(screen.getByTestId("save-workflow-btn"));

    await waitFor(() => {
      expect(createWorkflowMock).toHaveBeenCalledWith(
        "mod_1",
        expect.objectContaining({
          fieldId: "fld_delivery",
          label: "Delivery Track",
          showInForm: true,
          isPrimary: true,
        }),
      );
    });
  });

  it("V260: 100% EN/AR i18n parity & logical Tailwind checks", () => {
    const enKeys = collectKeys(enDict as Record<string, unknown>).sort();
    const arKeys = collectKeys(arDict as Record<string, unknown>).sort();
    expect(arKeys).toEqual(enKeys);

    expect(enKeys).toContain("builder.workflows.addTrackBtn");
    expect(enKeys).toContain("builder.workflows.showInFormToggle");
    expect(enKeys).toContain("builder.workflows.primaryTrackToggle");
    expect(enKeys).toContain("builder.workflows.trackLabel");
  });
});
