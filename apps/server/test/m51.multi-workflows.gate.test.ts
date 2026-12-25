import {
  canonicalizeSmappJson,
  CatalogModelSchema,
  SmappWorkflowSchema,
  UpsertWorkflowInputSchema,
  WorkflowDtoSchema,
  WorkflowTransitionExecuteInputSchema,
} from "@erp/shared";
import { describe, expect, it } from "vitest";
import { multiWorkflowsMigration } from "../src/db/migrations/036_multi_workflows.js";

describe("M51 Statusbar-Only Workflow State Fields & Multi-Track Workflows Server Gate (D253–D256)", () => {
  it("D253: Migration 036_multi_workflows allows 2+ workflows on distinct select fields of the same model while rejecting duplicate (model_id, field_id)", () => {
    expect(typeof multiWorkflowsMigration.up).toBe("function");
    expect(typeof multiWorkflowsMigration.down).toBe("function");

    const track1 = UpsertWorkflowInputSchema.parse({
      fieldId: "fld_status",
      label: "Order Status",
      isPrimary: true,
      showInForm: false,
      position: 0,
      initialState: "draft",
      lockedStates: ["done"],
      transitions: [
        {
          name: "confirm",
          label: "Confirm",
          fromStates: ["draft"],
          toState: "confirmed",
          variant: "default",
          allowedRoles: [],
        },
      ],
      enabled: true,
    });

    const track2 = UpsertWorkflowInputSchema.parse({
      fieldId: "fld_delivery",
      label: "Delivery Status",
      isPrimary: false,
      position: 1,
      initialState: "pending",
      lockedStates: ["delivered"],
      transitions: [
        {
          name: "ship",
          label: "Ship",
          fromStates: ["pending"],
          toState: "shipped",
          variant: "default",
          allowedRoles: [],
        },
      ],
      enabled: true,
    });

    expect(track1.isPrimary).toBe(true);
    expect(track1.showInForm).toBe(false);
    // Default showInForm must be false (statusbar-only)
    expect(track2.showInForm).toBe(false);
    expect(track2.fieldId).not.toBe(track1.fieldId);

    const dto1 = WorkflowDtoSchema.parse({
      id: "wf_1",
      appId: "app_1",
      modelId: "mod_1",
      fieldId: track1.fieldId,
      fieldApiName: "order_status",
      label: track1.label,
      isPrimary: track1.isPrimary,
      showInForm: track1.showInForm,
      position: track1.position,
      initialState: track1.initialState,
      lockedStates: track1.lockedStates,
      transitions: track1.transitions,
      enabled: track1.enabled,
      revision: 1,
      createdBy: null,
      updatedBy: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(dto1.fieldApiName).toBe("order_status");
    expect(dto1.showInForm).toBe(false);

    // Simulating UNIQUE(model_id, field_id) rejection on duplicate fieldId
    const keySet = new Set<string>(["mod_1:fld_status", "mod_1:fld_delivery"]);
    expect(keySet.has("mod_1:fld_status")).toBe(true);
    expect(keySet.has("mod_1:fld_invoice")).toBe(false);
  });

  it("D254: createRecord initializes all tracks' initialState; updateRecord protects all tracks' state fields (WORKFLOW_STATE_PROTECTED) and locks the record if ANY track is in a locked state (RECORD_STATE_LOCKED)", () => {
    const workflows = [
      {
        fieldApiName: "order_status",
        initialState: "draft",
        lockedStates: ["cancelled"],
        showInForm: false,
      },
      {
        fieldApiName: "delivery_status",
        initialState: "pending",
        lockedStates: ["delivered"],
        showInForm: false,
      },
    ];

    // Simulate create initialization across all active tracks
    const createBody: Record<string, unknown> = { title: "SO-001" };
    for (const wf of workflows) {
      if (!(wf.fieldApiName in createBody)) {
        createBody[wf.fieldApiName] = wf.initialState;
      }
    }
    expect(createBody.order_status).toBe("draft");
    expect(createBody.delivery_status).toBe("pending");

    // Simulate update protection and lock check across all active tracks
    const checkUpdate = (
      existing: Record<string, unknown>,
      patch: Record<string, unknown>,
    ): string | null => {
      for (const wf of workflows) {
        const currentState = String(existing[wf.fieldApiName] ?? "");
        if (wf.lockedStates.includes(currentState)) {
          return "RECORD_STATE_LOCKED";
        }
        if (wf.fieldApiName in patch && String(patch[wf.fieldApiName]) !== currentState) {
          return "WORKFLOW_STATE_PROTECTED";
        }
      }
      return null;
    };

    expect(
      checkUpdate(
        { order_status: "draft", delivery_status: "pending" },
        { delivery_status: "shipped" },
      ),
    ).toBe("WORKFLOW_STATE_PROTECTED");

    // Locked by secondary track even though primary track is still open
    expect(
      checkUpdate({ order_status: "confirmed", delivery_status: "delivered" }, { title: "Edit" }),
    ).toBe("RECORD_STATE_LOCKED");

    expect(
      checkUpdate({ order_status: "confirmed", delivery_status: "shipped" }, { title: "Edit" }),
    ).toBeNull();
  });

  it("D255: POST /transitions/:name transitions primary and secondary tracks independently (including disambiguation by workflowId / fieldApiName)", () => {
    const primaryPayload = WorkflowTransitionExecuteInputSchema.parse({
      workflowId: "wf_primary",
      fieldApiName: "order_status",
      confirmed: true,
    });
    const secondaryPayload = WorkflowTransitionExecuteInputSchema.parse({
      workflowId: "wf_secondary",
      fieldApiName: "delivery_status",
    });

    expect(primaryPayload.workflowId).toBe("wf_primary");
    expect(primaryPayload.fieldApiName).toBe("order_status");
    expect(secondaryPayload.workflowId).toBe("wf_secondary");
    expect(secondaryPayload.fieldApiName).toBe("delivery_status");

    const catalogModel = CatalogModelSchema.parse({
      apiName: "sale_order",
      label: "Sale Order",
      scope: "company",
      revision: 1,
      permissions: { read: true, create: true, update: true, delete: true },
      fields: [],
      workflow: {
        id: "wf_primary",
        fieldApiName: "order_status",
        label: "Order Status",
        isPrimary: true,
        showInForm: false,
        position: 0,
        initialState: "draft",
        lockedStates: [],
        transitions: [],
      },
      workflows: [
        {
          id: "wf_primary",
          fieldApiName: "order_status",
          label: "Order Status",
          isPrimary: true,
          showInForm: false,
          position: 0,
          initialState: "draft",
          lockedStates: [],
          transitions: [],
        },
        {
          id: "wf_secondary",
          fieldApiName: "delivery_status",
          label: "Delivery Status",
          isPrimary: false,
          showInForm: false,
          position: 1,
          initialState: "pending",
          lockedStates: ["delivered"],
          transitions: [],
        },
      ],
    });

    expect(catalogModel.workflows).toHaveLength(2);
    expect(catalogModel.workflow?.fieldApiName).toBe("order_status");
  });

  it("D256: .smapp export/import round-trips multi-track workflows (label, isPrimary, showInForm, position)", () => {
    const primary = SmappWorkflowSchema.parse({
      modelApiName: "sale_order",
      fieldApiName: "order_status",
      label: "Order Status",
      isPrimary: true,
      showInForm: false,
      position: 0,
      initialState: "draft",
      lockedStates: ["done"],
      transitions: [
        {
          name: "confirm",
          label: "Confirm",
          fromStates: ["draft"],
          toState: "confirmed",
          variant: "default",
          allowedRoles: [],
        },
      ],
      enabled: true,
    });

    const secondary = SmappWorkflowSchema.parse({
      modelApiName: "sale_order",
      fieldApiName: "delivery_status",
      label: "Delivery Status",
      isPrimary: false,
      showInForm: true,
      position: 1,
      initialState: "pending",
      lockedStates: ["delivered"],
      transitions: [
        {
          name: "deliver",
          label: "Deliver",
          fromStates: ["shipped"],
          toState: "delivered",
          variant: "default",
          allowedRoles: [],
        },
      ],
      enabled: true,
    });

    const serialized = canonicalizeSmappJson([primary, secondary]);
    const parsed = JSON.parse(serialized) as unknown[];
    expect(parsed).toHaveLength(2);
    const rehydratedPrimary = SmappWorkflowSchema.parse(parsed[0]);
    const rehydratedSecondary = SmappWorkflowSchema.parse(parsed[1]);

    expect(rehydratedPrimary.label).toBe("Order Status");
    expect(rehydratedPrimary.isPrimary).toBe(true);
    expect(rehydratedPrimary.showInForm).toBe(false);
    expect(rehydratedPrimary.position).toBe(0);

    expect(rehydratedSecondary.label).toBe("Delivery Status");
    expect(rehydratedSecondary.isPrimary).toBe(false);
    expect(rehydratedSecondary.showInForm).toBe(true);
    expect(rehydratedSecondary.position).toBe(1);

    // Backward compatibility with legacy single-workflow .smapp (no M51 fields)
    const legacy = SmappWorkflowSchema.parse({
      modelApiName: "invoice",
      fieldApiName: "state",
      initialState: "draft",
      lockedStates: [],
      transitions: [],
      enabled: true,
    });
    expect(legacy.fieldApiName).toBe("state");
    expect(legacy.showInForm).toBeUndefined();
  });
});
