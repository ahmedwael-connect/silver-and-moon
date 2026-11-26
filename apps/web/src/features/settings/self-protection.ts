export type SelfActionKind = "none" | "self_deactivate" | "self_remove_admin";

export interface EvaluateSelfActionParams {
  currentUserId: string;
  targetUserId: string;
  currentRoles: readonly string[];
  nextRoles?: readonly string[];
  currentIsActive: boolean;
  nextIsActive?: boolean;
}

/**
 * Pure UX guard that detects when an admin is about to deactivate themselves
 * or remove their own admin role so the UI can show a confirmation dialog.
 * The server remains the sole authority for LAST_ADMIN enforcement.
 */
export function evaluateSelfAction(params: EvaluateSelfActionParams): SelfActionKind {
  if (params.currentUserId !== params.targetUserId) {
    return "none";
  }

  if (params.nextIsActive === false && params.currentIsActive) {
    return "self_deactivate";
  }

  if (
    params.nextRoles !== undefined &&
    params.currentRoles.includes("admin") &&
    !params.nextRoles.includes("admin")
  ) {
    return "self_remove_admin";
  }

  return "none";
}

export function getSelfActionRedirect(kind: SelfActionKind): "/login" | "/403" | null {
  if (kind === "self_deactivate") return "/login";
  if (kind === "self_remove_admin") return "/403";
  return null;
}
