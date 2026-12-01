import {
  ApiNameSchema,
  type CatalogWorkflow,
  type CatalogWorkflowTransition,
  ExpressionSyntaxError,
  evaluateExpression,
  parseExpression,
} from "@erp/shared";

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
