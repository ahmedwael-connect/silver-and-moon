import type { AcknowledgeLevel, Plan, PlanStep, StepClass } from "@erp/shared";

export type PlanAckRequirement = "none" | "checkbox" | "type_model_name" | "blocked";

export interface PlanViewModel {
  highestClass: StepClass;
  ackRequirement: PlanAckRequirement;
  steps: PlanStep[];
  warnings: string[];
  allSql: string[];
  isNoop: boolean;
}

export function getAckRequirement(highestClass: StepClass): PlanAckRequirement {
  switch (highestClass) {
    case "metadata_only":
    case "safe":
      return "none";
    case "needs_confirmation":
      return "checkbox";
    case "destructive":
      return "type_model_name";
    case "blocked":
      return "blocked";
  }
}

export function buildPlanViewModel(plan: Plan): PlanViewModel {
  const allSql: string[] = [];
  for (const step of plan.steps) {
    for (const stmt of step.sql) {
      allSql.push(stmt);
    }
  }
  return {
    highestClass: plan.highestClass,
    ackRequirement: getAckRequirement(plan.highestClass),
    steps: plan.steps,
    warnings: plan.warnings,
    allSql,
    isNoop: plan.isNoop,
  };
}

export function canApplyPlan(
  plan: Plan,
  input: {
    confirmedCheckbox: boolean;
    typedModelName: string;
    expectedModelApiName: string;
  },
): boolean {
  if (plan.isNoop) {
    return false;
  }
  const req = getAckRequirement(plan.highestClass);
  if (req === "none") {
    return true;
  }
  if (req === "checkbox") {
    return input.confirmedCheckbox;
  }
  if (req === "type_model_name") {
    return input.typedModelName === input.expectedModelApiName;
  }
  return false;
}

export function resolveAcknowledgeLevel(plan: Plan): AcknowledgeLevel | undefined {
  if (plan.highestClass === "needs_confirmation") {
    return "needs_confirmation";
  }
  if (plan.highestClass === "destructive") {
    return "destructive";
  }
  return undefined;
}
