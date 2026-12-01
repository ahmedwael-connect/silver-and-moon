import type { CatalogWorkflow } from "@erp/shared";
import { describe, expect, it } from "vitest";
import {
  getAvailableTransitions,
  isProtectedWorkflowField,
  isRecordStateLocked,
  validateWorkflowTransitionForm,
} from "@/features/records/workflow-helpers";
import ar from "@/lib/i18n/ar.json";
import en from "@/lib/i18n/en.json";

const SAMPLE_WORKFLOW: CatalogWorkflow = {
  fieldApiName: "status",
  initialState: "draft",
  lockedStates: ["approved", "cancelled"],
  transitions: [
    {
      name: "submit",
      label: "Submit",
      fromStates: ["draft"],
      toState: "submitted",
      variant: "default",
      guardExpr: "amount > 0",
      confirmTitle: null,
      confirmMessage: null,
    },
    {
      name: "approve",
      label: "Approve",
      fromStates: ["submitted"],
      toState: "approved",
      variant: "default",
      guardExpr: null,
      confirmTitle: "Confirm",
      confirmMessage: "Approve?",
    },
    {
      name: "cancel",
      label: "Cancel",
      fromStates: ["draft", "submitted"],
      toState: "cancelled",
      variant: "destructive",
      guardExpr: null,
      confirmTitle: null,
      confirmMessage: null,
    },
  ],
};

describe("M7.5c Web Unit Gate (V69-V72)", () => {
  it("V69: getAvailableTransitions filters by fromStates and live-evaluates guardExpr via @erp/shared", () => {
    // Draft with amount = 0: guard amount > 0 blocks "submit", only "cancel" available
    const draftZero = getAvailableTransitions(SAMPLE_WORKFLOW, { status: "draft", amount: 0 });
    expect(draftZero.map((t) => t.name)).toEqual(["cancel"]);

    // Draft with amount = 50: both "submit" and "cancel" available
    const draftPositive = getAvailableTransitions(SAMPLE_WORKFLOW, { status: "draft", amount: 50 });
    expect(draftPositive.map((t) => t.name)).toEqual(["submit", "cancel"]);

    // Submitted: "approve" and "cancel" available
    const submitted = getAvailableTransitions(SAMPLE_WORKFLOW, { status: "submitted", amount: 50 });
    expect(submitted.map((t) => t.name)).toEqual(["approve", "cancel"]);

    // Approved: no transitions available
    expect(getAvailableTransitions(SAMPLE_WORKFLOW, { status: "approved", amount: 50 })).toEqual(
      [],
    );
  });

  it("V70: isRecordStateLocked and isProtectedWorkflowField handle create/edit and locked states", () => {
    expect(isRecordStateLocked(SAMPLE_WORKFLOW, { status: "draft" })).toBe(false);
    expect(isRecordStateLocked(SAMPLE_WORKFLOW, { status: "submitted" })).toBe(false);
    expect(isRecordStateLocked(SAMPLE_WORKFLOW, { status: "approved" })).toBe(true);
    expect(isRecordStateLocked(SAMPLE_WORKFLOW, { status: "cancelled" })).toBe(true);
    expect(isRecordStateLocked(null, { status: "approved" })).toBe(false);

    expect(isProtectedWorkflowField(SAMPLE_WORKFLOW, "status", true)).toBe(true);
    expect(isProtectedWorkflowField(SAMPLE_WORKFLOW, "status", false)).toBe(true);
    expect(isProtectedWorkflowField(SAMPLE_WORKFLOW, "title", false)).toBe(false);
    expect(isProtectedWorkflowField(null, "status", false)).toBe(false);
  });

  it("V71: validateWorkflowTransitionForm validates transition name, label, fromStates, toState, and guardExpr", () => {
    const bad = validateWorkflowTransitionForm(
      {
        name: "Invalid Name!",
        label: "",
        fromStates: [],
        toState: "",
        guardExpr: "amount >>>",
      },
      ["submit"],
      null,
    );
    expect(bad.name).toBe("invalidName");
    expect(bad.label).toBe("required");
    expect(bad.fromStates).toBe("required");
    expect(bad.toState).toBe("required");
    expect(bad.guardExpr).toBeTruthy();

    const dup = validateWorkflowTransitionForm(
      {
        name: "submit",
        label: "Submit",
        fromStates: ["draft"],
        toState: "submitted",
        guardExpr: "",
      },
      ["submit"],
      null,
    );
    expect(dup.name).toBe("duplicateName");

    const ok = validateWorkflowTransitionForm(
      {
        name: "submit",
        label: "Submit",
        fromStates: ["draft"],
        toState: "submitted",
        guardExpr: "amount > 0",
      },
      ["submit"],
      "submit",
    );
    expect(ok).toEqual({});
  });

  it("V72: en.json and ar.json parity for all M7.5c workflow keys and placeholders", () => {
    const enBuilderWf = en.builder.workflows;
    const arBuilderWf = ar.builder.workflows;
    expect(Object.keys(arBuilderWf).sort()).toEqual(Object.keys(enBuilderWf).sort());
    expect(Object.keys(arBuilderWf.errors).sort()).toEqual(Object.keys(enBuilderWf.errors).sort());

    const enWf = en.workflows;
    const arWf = ar.workflows;
    expect(Object.keys(arWf).sort()).toEqual(Object.keys(enWf).sort());

    // Placeholder parity checks
    expect(arWf.transitionSuccess).toContain("{{label}}");
    expect(arBuilderWf.editTransitionAria).toContain("{{label}}");
    expect(arBuilderWf.deleteTransitionAria).toContain("{{label}}");
  });
});
