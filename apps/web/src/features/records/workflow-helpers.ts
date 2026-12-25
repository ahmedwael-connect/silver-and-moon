import {
  ApiNameSchema,
  type CatalogModel,
  type CatalogWorkflow,
  type CatalogWorkflowTransition,
  ExpressionSyntaxError,
  evaluateExpression,
  parseExpression,
} from "@erp/shared";

/**
 * M51: Returns all active workflow tracks for a model ordered with primary first,
 * falling back to the legacy single `model.workflow` field when `model.workflows`
 * is not populated.
 */
export function getModelWorkflows(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
): CatalogWorkflow[] {
  if (!model) {
    return [];
  }
  if (Array.isArray(model.workflows) && model.workflows.length > 0) {
    return [...model.workflows].sort((a, b) => {
      const aPrimary = a.isPrimary ? 1 : 0;
      const bPrimary = b.isPrimary ? 1 : 0;
      if (aPrimary !== bPrimary) return bPrimary - aPrimary;
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }
  return model.workflow ? [model.workflow] : [];
}

export function getPrimaryWorkflow(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
): CatalogWorkflow | null {
  const all = getModelWorkflows(model);
  return all.find((wf) => wf.isPrimary) ?? all[0] ?? null;
}

export function getSecondaryWorkflows(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
): CatalogWorkflow[] {
  const all = getModelWorkflows(model);
  const primary = getPrimaryWorkflow(model);
  if (!primary) return [];
  return all.filter((wf) => wf !== primary);
}

/**
 * M51: Workflow state fields render statusbar-only by default (`showInForm !== true`).
 * Returns `true` when the given field should be hidden from the form body.
 */
export function isHiddenWorkflowField(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
  fieldApiName: string,
): boolean {
  const workflows = getModelWorkflows(model);
  return workflows.some((wf) => wf.fieldApiName === fieldApiName && wf.showInForm !== true);
}

/**
 * M51: Returns `true` if ANY active workflow track on the model is currently in a locked state.
 */
export function isRecordLockedByAnyWorkflow(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
  recordValues: Record<string, unknown> | null | undefined,
): boolean {
  if (!model || !recordValues) {
    return false;
  }
  return getModelWorkflows(model).some((wf) => isRecordStateLocked(wf, recordValues));
}

export function isFieldControlledByAnyWorkflow(
  model: Pick<CatalogModel, "workflow" | "workflows"> | null | undefined,
  fieldApiName: string,
): boolean {
  return getModelWorkflows(model).some((wf) => wf.fieldApiName === fieldApiName);
}

export function getAvailableTransitions(
  workflow: CatalogWorkflow | null | undefined,
  recordValues: Record<string, unknown>,
): CatalogWorkflowTransition[] {
  if (!workflow) {
    return [];
  }
  const currentState = String(recordValues[workflow.fieldApiName] ?? "");
  if (!currentState) {
    return [];
  }
  return workflow.transitions.filter((tr) => {
    if (!tr.fromStates.includes(currentState)) {
      return false;
    }
    if (!tr.guardExpr) {
      return true;
    }
    try {
      const ast = parseExpression(tr.guardExpr);
      return evaluateExpression(ast, recordValues) === true;
    } catch {
      return false;
    }
  });
}

export function isRecordStateLocked(
  workflow: CatalogWorkflow | null | undefined,
  recordValues: Record<string, unknown> | null | undefined,
): boolean {
  if (!workflow || !recordValues) {
    return false;
  }
  const currentState = String(recordValues[workflow.fieldApiName] ?? "");
  if (!currentState) {
    return false;
  }
  return workflow.lockedStates.includes(currentState);
}

export function isProtectedWorkflowField(
  workflow: CatalogWorkflow | null | undefined,
  fieldApiName: string,
  isCreate: boolean,
): boolean {
  if (!workflow || workflow.fieldApiName !== fieldApiName) {
    return false;
  }
  return isCreate || true;
}

export interface WorkflowTransitionFormInput {
  name: string;
  label: string;
  fromStates: string[];
  toState: string;
  guardExpr: string;
}

export interface WorkflowTransitionFormErrors {
  name?: string;
  label?: string;
  fromStates?: string;
  toState?: string;
  guardExpr?: string;
}

export function validateWorkflowTransitionForm(
  input: WorkflowTransitionFormInput,
  existingNames: readonly string[],
  editingOriginalName: string | null,
): WorkflowTransitionFormErrors {
  const errors: WorkflowTransitionFormErrors = {};
  const trimmedName = input.name.trim();
  const nameRes = ApiNameSchema.safeParse(trimmedName);
  if (!nameRes.success) {
    errors.name = "invalidName";
  } else if (trimmedName !== editingOriginalName && existingNames.includes(trimmedName)) {
    errors.name = "duplicateName";
  }

  if (input.label.trim().length === 0) {
    errors.label = "required";
  }

  if (input.fromStates.length === 0) {
    errors.fromStates = "required";
  }

  if (input.toState.trim().length === 0) {
    errors.toState = "required";
  }

  const trimmedGuard = input.guardExpr.trim();
  if (trimmedGuard.length > 0) {
    try {
      parseExpression(trimmedGuard);
    } catch (err) {
      errors.guardExpr = err instanceof ExpressionSyntaxError ? err.message : "invalidExpression";
    }
  }

  return errors;
}
